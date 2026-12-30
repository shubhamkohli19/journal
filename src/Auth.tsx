import { useEffect, useState } from 'react';
import { call } from './api';
import { fromPassword, fromRecovery, importKey, newRecoveryKey, random, toB64, unwrapKey, wrapKey } from './crypto';

type Mode = 'loading' | 'setup' | 'login' | 'recover';

export function Auth({ onUnlock, themeButton }: { onUnlock: (k: CryptoKey) => void; themeButton: React.ReactNode }) {
  const [mode, setMode] = useState<Mode>('loading');
  const [salt, setSalt] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<{ text: string; key: CryptoKey } | null>(null);

  const refresh = () =>
    call<{ ready: boolean; salt: string | null }>('status').then(
      (s) => { setSalt(s.salt ?? ''); setMode(s.ready ? 'login' : 'setup'); },
      (e: Error) => setError(e.message),
    );
  useEffect(() => { refresh(); }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (n: string) => String(form.get(n) ?? '');
    const username = get('username').trim();
    const password = get('password');
    setError('');
    if (mode !== 'login') {
      if (password.length < 10) return setError('Use at least 10 characters for the password.');
      if (password !== get('again')) return setError('The two passwords do not match.');
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        const d = await fromPassword(password, salt);
        const r = await call<{ wrappedKey: string }>('login', 'POST', { username, auth: d.auth });
        onUnlock(await importKey(await unwrapKey(d.wrap, r.wrappedKey)));
      } else if (mode === 'setup') {
        const raw = random(32);
        const newSalt = toB64(random(16));
        const text = newRecoveryKey();
        const d = await fromPassword(password, newSalt);
        const rec = await fromRecovery(text);
        await call('setup', 'POST', {
          setupCode: get('setupCode'), username, salt: newSalt, auth: d.auth,
          wrappedKey: await wrapKey(d.wrap, raw),
          recoveryAuth: rec.auth, recoveryWrappedKey: await wrapKey(rec.wrap, raw),
        });
        setRecovery({ text, key: await importKey(raw) });
      } else {
        const rec = await fromRecovery(get('recoveryKey'));
        const r = await call<{ recoveryWrappedKey: string }>('recover-key', 'POST', { username, recoveryAuth: rec.auth });
        const raw = await unwrapKey(rec.wrap, r.recoveryWrappedKey);
        const newSalt = toB64(random(16));
        const d = await fromPassword(password, newSalt);
        await call('recover', 'POST', {
          username, recoveryAuth: rec.auth, salt: newSalt, auth: d.auth, wrappedKey: await wrapKey(d.wrap, raw),
        });
        onUnlock(await importKey(raw));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (recovery) {
    return (
      <main className="auth"><div className="card">
        <h1>Write this down</h1>
        <p>This recovery key is shown only once. It is the only way back in if you forget your password.</p>
        <code className="recovery">{recovery.text}</code>
        <p>Keep it on paper or in a password manager, not inside this journal.</p>
        <button type="button" className="primary" onClick={() => onUnlock(recovery.key)}>I have saved it</button>
      </div></main>
    );
  }

  return (
    <main className="auth"><div className="card">
      <h1>{mode === 'setup' ? 'Create your journal' : mode === 'recover' ? 'Reset password' : 'My journal'}</h1>
      {mode !== 'loading' && (
        <form onSubmit={submit} key={mode}>
          {mode === 'setup' && <label>Setup code<input name="setupCode" type="password" required autoComplete="off" /></label>}
          <label>Username<input name="username" required autoComplete="username" /></label>
          {mode === 'recover' && <label>Recovery key<input name="recoveryKey" required autoComplete="off" /></label>}
          <label>{mode === 'recover' ? 'New password' : 'Password'}
            <input name="password" type="password" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {mode !== 'login' && <label>Password again<input name="again" type="password" required autoComplete="new-password" /></label>}
          <button className="primary" disabled={busy}>
            {busy ? 'Working…' : mode === 'setup' ? 'Create' : mode === 'recover' ? 'Reset and open' : 'Open'}
          </button>
        </form>
      )}
      <p className="error" role="alert">{error}</p>
      <div className="row">
        {(mode === 'login' || mode === 'recover') && (
          <button type="button" className="quiet" onClick={() => { setError(''); setMode(mode === 'login' ? 'recover' : 'login'); }}>
            {mode === 'login' ? 'Forgot password' : 'Back'}
          </button>
        )}
        {themeButton}
      </div>
    </div></main>
  );
}
