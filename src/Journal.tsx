import { useCallback, useEffect, useRef, useState } from 'react';
import { call, loadPages, prepare, uploadPhoto, type Page } from './api';
import { Calendar } from './Calendar';
import { iso, long, weekday } from './dates';
import { exportAll } from './export';
import { PageView, place } from './PageView';
import { useDay } from './useDay';

const IDLE_MS = 15 * 60 * 1000;

export function Journal({ journalKey, lock, themeButton }: { journalKey: CryptoKey; lock: () => void; themeButton: React.ReactNode }) {
  const [date, setDate] = useState(() => iso(new Date()));
  const [index, setIndex] = useState(0);
  const [written, setWritten] = useState(new Set<string>());
  const [menu, setMenu] = useState(false);
  const [side, setSide] = useState(false);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<Page[] | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false); // stay on this page while a photo uploads

  const refreshDates = useCallback(() => { call<string[]>('dates').then((d) => setWritten(new Set(d)), () => {}); }, []);
  const onSaved = useCallback((d: string) => setWritten((w) => (w.has(d) ? w : new Set(w).add(d))), []);
  useEffect(refreshDates, [refreshDates]);
  const day = useDay(journalKey, date, onSaved);
  const { pages, flush, unsaved } = day;
  const page = pages?.[Math.min(index, pages.length - 1)];

  const lockNow = useCallback(async () => {
    await flush();
    if (unsaved() && !confirm('Some writing is not saved yet and will be lost. Lock anyway?')) return;
    lock();
  }, [flush, unsaved, lock]);

  // Lock after 15 minutes without input, and warn before closing with unsaved writing.
  useEffect(() => {
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const check = window.setInterval(() => { if (Date.now() - last > IDLE_MS) { flush().then(() => { if (!unsaved()) lock(); }); } }, 20_000);
    const leave = (e: BeforeUnloadEvent) => { if (unsaved()) { flush(); e.preventDefault(); } };
    const hide = () => { if (document.hidden) flush(); };
    window.addEventListener('keydown', touch);
    window.addEventListener('pointerdown', touch);
    window.addEventListener('beforeunload', leave);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearInterval(check);
      window.removeEventListener('keydown', touch);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('beforeunload', leave);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [flush, unsaved, lock]);

  const go = (d: string, i = 0) => { if (adding) return; setDate(d); setIndex(i); setSide(false); setMenu(false); };
  const step = (n: number) => { if (adding) return; setIndex(Math.max(0, Math.min((pages?.length ?? 1) - 1, index + n))); setMenu(false); };

  async function addPhoto(f: File) {
    if (!page) return;
    const pageId = page.id;
    setAdding(true);
    try {
      day.setStatus('Encrypting photo…');
      const { blob, ratio } = await prepare(f);
      const id = crypto.randomUUID();
      await uploadPhoto(journalKey, id, pageId, blob);
      day.change(pageId, (c) => {
        const line = Math.max(0, ...place(c.photos, 600).map((p) => p.top + p.rows));
        return { ...c, photos: [...c.photos, { id, ratio, side: 'right', line }] };
      });
    } catch (e) {
      day.setStatus('Photo not added: ' + (e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  async function removePhoto(id: string) {
    if (!page || !confirm('Remove this photo?')) return;
    day.change(page.id, (c) => ({ ...c, photos: c.photos.filter((p) => p.id !== id) }));
    await flush();
    if (!unsaved()) await call('photos/' + id, 'DELETE').catch(() => {});
  }

  async function removePage() {
    if (!page || !confirm('Delete this page and its photos? This cannot be undone.')) return;
    setMenu(false);
    try {
      await flush();
      await call('pages/' + page.id, 'DELETE');
      day.forget(page.id);
      setIndex((i) => Math.max(0, i - 1));
      refreshDates();
    } catch (e) {
      day.setStatus('Not deleted: ' + (e as Error).message);
    }
  }

  async function search(text: string) {
    setQuery(text);
    if (text && !all) {
      await flush();
      setAll(await loadPages(journalKey).catch(() => []));
    }
  }
  const q = query.trim().toLowerCase();
  const hits = q ? (all ?? []).filter((p) => p.content.text.toLowerCase().includes(q)) : [];

  return (
    <div className="app">
      <aside className={side ? 'show' : ''}>
        <Calendar selected={date} written={written} onPick={(d) => go(d)} />
        <button type="button" className="quiet" onClick={() => go(iso(new Date()))}>Go to today</button>
        <input type="search" placeholder="Search entries" aria-label="Search entries" value={query}
          onFocus={() => setAll(null)} onChange={(e) => search(e.target.value)} />
        {q && (
          <ul className="hits">
            {all && !hits.length && <li>No matches</li>}
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => go(h.date, all!.filter((p) => p.date === h.date).findIndex((p) => p.id === h.id))}>
                  <strong>{long(h.date)}</strong>
                  <span>{h.content.text.slice(Math.max(0, h.content.text.toLowerCase().indexOf(q) - 20)).slice(0, 70)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="foot">
          {themeButton}
          <button type="button" className="quiet" onClick={() => {
            if (confirm('The export is a readable, unencrypted file. Keep it somewhere safe. Continue?')) {
              flush().then(() => exportAll(journalKey)).catch((e: Error) => alert('Export failed: ' + e.message));
            }
          }}>Export</button>
          <button type="button" className="quiet" onClick={lockNow}>Lock</button>
        </div>
      </aside>

      <main className="book">
        <div className="sheet">
          <header>
            <button type="button" className="quiet menu-toggle" aria-expanded={side} onClick={() => setSide(!side)}>Calendar</button>
            <h1>{long(date)}</h1>
            <span>{weekday(date)}</span>
          </header>
          {page ? (
            <PageView
              key={page.id}
              photoKey={journalKey}
              text={page.content.text}
              photos={page.content.photos}
              onText={(text) => day.change(page.id, (c) => ({ ...c, text }))}
              onMove={(id, line, s) => {
                const p = page.content.photos.find((x) => x.id === id);
                if (p && (p.line !== line || p.side !== s)) {
                  day.change(page.id, (c) => ({ ...c, photos: c.photos.map((x) => (x.id === id ? { ...x, line, side: s } : x)) }));
                }
              }}
              onRemove={removePhoto}
            />
          ) : <div className="lines"><p>{day.status || 'Unlocking…'}</p></div>}
          <footer>
            <button type="button" className="quiet" disabled={!pages || index === 0} onClick={() => step(-1)}>Turn back</button>
            <span>Page {pages ? Math.min(index, pages.length - 1) + 1 : 1} of {pages?.length ?? 1}</span>
            <button type="button" className="quiet" disabled={!pages || index >= pages.length - 1} onClick={() => step(1)}>Turn over</button>
            <div className="add">
              {menu && (
                <div className="menu">
                  <button type="button" onClick={() => { setMenu(false); file.current!.click(); }}>Photo</button>
                  <button type="button" onClick={() => { day.addPage(); setIndex(pages!.length); setMenu(false); }}>New page</button>
                  <button type="button" onClick={removePage}>Delete this page</button>
                </div>
              )}
              <button type="button" className="primary" aria-expanded={menu} disabled={!page || adding} onClick={() => setMenu(!menu)}>Add ▾</button>
              <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) addPhoto(f);
              }} />
            </div>
          </footer>
          <p className="status" role="status">{day.status}</p>
        </div>
      </main>
    </div>
  );
}
