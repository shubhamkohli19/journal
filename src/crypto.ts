// Everything here runs in the browser. The password and the journal key never leave the device.
const enc = new TextEncoder();
const dec = new TextDecoder();
type Bytes = Uint8Array<ArrayBuffer>;

export const toB64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

/** One secret becomes two unrelated ones: `auth` goes to the server, `wrap` stays here. */
async function derive(secret: string, salt: Bytes, iterations: number) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
  const hk = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits']);
  const part = (info: string) =>
    crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(info) }, hk, 256);
  const auth = toB64(new Uint8Array(await part('auth')));
  const wrap = await crypto.subtle.importKey('raw', await part('wrap'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { auth, wrap };
}
export const fromPassword = (password: string, salt: string) => derive(password, fromB64(salt), 600_000);
// The recovery key is already 160 random bits, so it needs no slow stretching.
export const fromRecovery = (key: string) =>
  derive(key.replace(/[^0-9a-f]/gi, '').toLowerCase(), enc.encode('journal-recovery'), 1);

export const newRecoveryKey = () =>
  [...random(20)].map((b) => b.toString(16).padStart(2, '0')).join('').match(/.{5}/g)!.join('-');

export async function seal(key: CryptoKey, data: Bytes, label: string): Promise<Bytes> {
  const iv = random(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, key, data);
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return out;
}
export async function open(key: CryptoKey, data: Bytes, label: string): Promise<Bytes> {
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.subarray(0, 12), additionalData: enc.encode(label) },
      key,
      data.subarray(12),
    ),
  );
}
export const sealJson = async (key: CryptoKey, value: unknown, label: string) =>
  toB64(await seal(key, enc.encode(JSON.stringify(value)), label));
export const openJson = async <T>(key: CryptoKey, value: string, label: string) =>
  JSON.parse(dec.decode(await open(key, fromB64(value), label))) as T;

export const importKey = (raw: Bytes) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
export const wrapKey = async (wrap: CryptoKey, raw: Bytes) => toB64(await seal(wrap, raw, 'journal-key'));
export const unwrapKey = (wrap: CryptoKey, wrapped: string) => open(wrap, fromB64(wrapped), 'journal-key');
