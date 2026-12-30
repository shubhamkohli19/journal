import { useCallback, useEffect, useState } from 'react';
import { Auth } from './Auth';
import { Journal } from './Journal';
import { call } from './api';

export function App() {
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('theme');
      if (saved) return saved;
    } catch { /* storage blocked */ }
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch { /* storage blocked */ }
  }, [theme]);

  const lock = useCallback(() => {
    call('logout', 'POST').catch(() => {});
    setKey(null);
  }, []);
  const themeButton = (
    <button type="button" className="quiet" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      {theme === 'dark' ? 'Light mode' : 'Dark mode'}
    </button>
  );
  return key
    ? <Journal journalKey={key} lock={lock} themeButton={themeButton} />
    : <Auth onUnlock={setKey} themeButton={themeButton} />;
}
