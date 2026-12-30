import { downloadPhoto, loadPages } from './api';
import { long } from './dates';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dataUrl = (b: Blob) =>
  new Promise<string>((ok) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.readAsDataURL(b);
  });

/** One readable HTML file with every page and photo. It is NOT encrypted. */
export async function exportAll(key: CryptoKey) {
  const pages = await loadPages(key);
  const parts = ['<!doctype html><meta charset="utf-8"><title>My journal</title><body style="max-width:700px;margin:40px auto;font:18px/1.7 serif">'];
  let last = '';
  for (const p of pages) {
    if (p.date !== last) parts.push(`<h2>${long((last = p.date))}</h2>`);
    parts.push(`<div style="white-space:pre-wrap;border-bottom:1px solid #ccc;padding-bottom:16px">${escape(p.content.text)}</div>`);
    for (const ph of p.content.photos) {
      parts.push(`<img style="max-width:100%;margin-top:12px" src="${await dataUrl(await downloadPhoto(key, ph.id))}">`);
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(parts, { type: 'text/html' }));
  a.download = 'journal-export.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
