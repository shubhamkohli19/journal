export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  SETUP_CODE?: string;
}

const MAX_PHOTO = 6 * 1024 * 1024;
const STORAGE_CAP = 9 * 1024 * 1024 * 1024; // stay inside R2's 10 GB free allowance
const SESSION_MS = 12 * 60 * 60 * 1000;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
const fail = (status: number, error: string) => json({ error }, status);

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isStr = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isId = (v: string) => /^[0-9a-f-]{36}$/.test(v);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

async function throttled(env: Env, ip: string) {
  const since = Date.now() - 15 * 60 * 1000;
  await env.DB.prepare('DELETE FROM failures WHERE at < ?').bind(since).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM failures WHERE ip = ?').bind(ip).first<{ n: number }>();
  return (row?.n ?? 0) >= 8;
}
const noteFailure = (env: Env, ip: string) =>
  env.DB.prepare('INSERT INTO failures (ip, at) VALUES (?, ?)').bind(ip, Date.now()).run();

async function startSession(env: Env, url: URL) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, expires) VALUES (?, ?)')
    .bind(await sha256(token), Date.now() + SESSION_MS)
    .run();
  const secure = url.protocol === 'https:' ? ' Secure;' : '';
  return `session=${token}; HttpOnly;${secure} SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`;
}

const sessionToken = (req: Request) => /(?:^|;\s*)session=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1];

async function signedIn(req: Request, env: Env) {
  const token = sessionToken(req);
  if (!token) return false;
  const row = await env.DB.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires > ?')
    .bind(await sha256(token), Date.now())
    .first();
  return !!row;
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.slice(5);
  const method = req.method;
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';

  // A custom header cannot be sent cross-site without permission, which we never give.
  if (method !== 'GET' && req.headers.get('x-journal') !== '1') return fail(403, 'Forbidden');

  const account = await env.DB.prepare('SELECT * FROM account WHERE id = 1').first<Record<string, string>>();

  if (path === 'status' && method === 'GET') {
    return json({ ready: !!account, salt: account?.salt ?? null });
  }

  if (path === 'setup' && method === 'POST') {
    if (account) return fail(403, 'Sign-up is closed');
    if (await throttled(env, ip)) return fail(429, 'Too many tries. Wait 15 minutes.');
    const b = (await req.json()) as Record<string, unknown>;
    if (!env.SETUP_CODE || b.setupCode !== env.SETUP_CODE) {
      await noteFailure(env, ip);
      return fail(403, 'Wrong setup code');
    }
    const { username, salt, auth, wrappedKey, recoveryAuth, recoveryWrappedKey } = b;
    if (![username, salt, auth, wrappedKey, recoveryAuth, recoveryWrappedKey].every((v) => isStr(v))) {
      return fail(400, 'Missing details');
    }
    await env.DB.prepare('INSERT INTO account VALUES (1, ?, ?, ?, ?, ?, ?)')
      .bind(username, salt, await sha256(auth as string), wrappedKey, await sha256(recoveryAuth as string), recoveryWrappedKey)
      .run();
    return json({ ok: true }, 200, { 'set-cookie': await startSession(env, url) });
  }

  if ((path === 'login' || path === 'recover-key' || path === 'recover') && method === 'POST') {
    if (await throttled(env, ip)) return fail(429, 'Too many tries. Wait 15 minutes.');
    const b = (await req.json()) as Record<string, string>;
    const nameOk = !!account && b.username === account.username;
    if (path === 'login') {
      if (!nameOk || !isStr(b.auth) || (await sha256(b.auth)) !== account!.auth_hash) {
        await noteFailure(env, ip);
        return fail(401, 'Wrong username or password');
      }
      return json({ wrappedKey: account!.wrapped_key }, 200, { 'set-cookie': await startSession(env, url) });
    }
    if (!nameOk || !isStr(b.recoveryAuth) || (await sha256(b.recoveryAuth)) !== account!.recovery_hash) {
      await noteFailure(env, ip);
      return fail(401, 'Wrong username or recovery key');
    }
    if (path === 'recover-key') return json({ recoveryWrappedKey: account!.recovery_wrapped_key });
    if (![b.salt, b.auth, b.wrappedKey].every((v) => isStr(v))) return fail(400, 'Missing details');
    await env.DB.batch([
      env.DB.prepare('UPDATE account SET salt = ?, auth_hash = ?, wrapped_key = ? WHERE id = 1')
        .bind(b.salt, await sha256(b.auth), b.wrappedKey),
      env.DB.prepare('DELETE FROM sessions'),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': await startSession(env, url) });
  }

  if (!(await signedIn(req, env))) return fail(401, 'Please sign in again');

  if (path === 'logout' && method === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(sessionToken(req)!)).run();
    return json({ ok: true }, 200, { 'set-cookie': 'session=; Path=/; Max-Age=0' });
  }

  if (path === 'dates' && method === 'GET') {
    const r = await env.DB.prepare('SELECT DISTINCT date FROM pages ORDER BY date').all<{ date: string }>();
    return json(r.results.map((x) => x.date));
  }

  if (path === 'pages' && method === 'GET') {
    const date = url.searchParams.get('date');
    const q = date
      ? env.DB.prepare('SELECT * FROM pages WHERE date = ? ORDER BY created, id').bind(date)
      : env.DB.prepare('SELECT * FROM pages ORDER BY date, created, id');
    return json((await q.all()).results);
  }

  const page = /^pages\/([^/]+)$/.exec(path)?.[1];
  if (page && isId(page)) {
    if (method === 'PUT') {
      const b = (await req.json()) as { date?: unknown; body?: unknown; version?: unknown };
      if (!isDate(b.date) || !isStr(b.body, 900_000) || typeof b.version !== 'number') return fail(400, 'Bad page');
      const r =
        b.version === 0
          ? await env.DB.prepare('INSERT OR IGNORE INTO pages VALUES (?, ?, ?, 1, ?)')
              .bind(page, b.date, Date.now(), b.body)
              .run()
          : await env.DB.prepare('UPDATE pages SET body = ?, version = version + 1 WHERE id = ? AND version = ?')
              .bind(b.body, page, b.version)
              .run();
      if (!r.meta.changes) return fail(409, 'This page was changed somewhere else. Reload before editing.');
      return json({ version: b.version + 1 });
    }
    if (method === 'DELETE') {
      const r = await env.DB.prepare('SELECT id FROM photos WHERE page_id = ?').bind(page).all<{ id: string }>();
      if (r.results.length) await env.PHOTOS.delete(r.results.map((x) => x.id));
      await env.DB.batch([
        env.DB.prepare('DELETE FROM photos WHERE page_id = ?').bind(page),
        env.DB.prepare('DELETE FROM pages WHERE id = ?').bind(page),
      ]);
      return json({ ok: true });
    }
  }

  const photo = /^photos\/([^/]+)$/.exec(path)?.[1];
  if (photo && isId(photo)) {
    if (method === 'PUT') {
      const pageId = url.searchParams.get('page') ?? '';
      if (!isId(pageId)) return fail(400, 'Bad page');
      const data = await req.arrayBuffer();
      if (!data.byteLength || data.byteLength > MAX_PHOTO) return fail(413, 'Photo is too large');
      const used = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM photos').first<{ n: number }>();
      if ((used?.n ?? 0) + data.byteLength > STORAGE_CAP) return fail(507, 'Photo storage is full');
      await env.DB.prepare('INSERT INTO photos VALUES (?, ?, ?)').bind(photo, pageId, data.byteLength).run();
      await env.PHOTOS.put(photo, data);
      return json({ ok: true });
    }
    if (method === 'GET') {
      const obj = await env.PHOTOS.get(photo);
      if (!obj) return fail(404, 'Photo not found');
      return new Response(obj.body, {
        headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store' },
      });
    }
    if (method === 'DELETE') {
      await env.PHOTOS.delete(photo);
      await env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(photo).run();
      return json({ ok: true });
    }
  }

  return fail(404, 'Not found');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    try {
      return await api(req, env, url);
    } catch (e) {
      console.error(e);
      return fail(500, 'Something went wrong');
    }
  },
};
