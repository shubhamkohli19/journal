import { open, openJson, seal, sealJson } from './crypto';

export type Photo = { id: string; side: 'left' | 'right'; line: number; ratio: number };
export type Content = { text: string; photos: Photo[] };
export type Page = { id: string; date: string; version: number; content: Content };
type Row = { id: string; date: string; version: number; body: string };

export async function call<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const raw = body instanceof Uint8Array;
  const res = await fetch('/api/' + path, {
    method,
    headers: { 'x-journal': '1', 'content-type': raw ? 'application/octet-stream' : 'application/json' },
    body: body === undefined ? undefined : raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
  });
  if (!res.ok) {
    const e = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(e.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

// The label ties each encrypted blob to its own page and date, so blobs cannot be swapped around.
const label = (id: string, date: string) => `page:${id}:${date}`;

export async function loadPages(key: CryptoKey, date?: string): Promise<Page[]> {
  const rows = await call<Row[]>('pages' + (date ? `?date=${date}` : ''));
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      date: r.date,
      version: r.version,
      content: await openJson<Content>(key, r.body, label(r.id, r.date)),
    })),
  );
}
export async function savePage(key: CryptoKey, page: Page): Promise<number> {
  const body = await sealJson(key, page.content, label(page.id, page.date));
  const r = await call<{ version: number }>('pages/' + page.id, 'PUT', { date: page.date, version: page.version, body });
  return r.version;
}

/** Shrinks to at most 2560 px and re-encodes, which also drops location data stored in the file. */
export async function prepare(file: File): Promise<{ blob: Blob; ratio: number }> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok, no) =>
    canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not read that photo'))), 'image/jpeg', 0.85),
  );
  return { blob, ratio: canvas.height / canvas.width };
}
export async function uploadPhoto(key: CryptoKey, id: string, pageId: string, blob: Blob) {
  const data = await seal(key, new Uint8Array(await blob.arrayBuffer()), 'photo:' + id);
  await call(`photos/${id}?page=${pageId}`, 'PUT', data);
}
export async function downloadPhoto(key: CryptoKey, id: string): Promise<Blob> {
  const res = await fetch('/api/photos/' + id, { headers: { 'x-journal': '1' } });
  if (!res.ok) throw new Error('Photo could not be loaded');
  const bytes = await open(key, new Uint8Array(await res.arrayBuffer()), 'photo:' + id);
  return new Blob([bytes], { type: 'image/jpeg' });
}
