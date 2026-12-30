import { useCallback, useEffect, useRef, useState } from 'react';
import { loadPages, savePage, type Content, type Page } from './api';

const empty = (date: string): Page => ({ id: crypto.randomUUID(), date, version: 0, content: { text: '', photos: [] } });

/** The pages of one date, saved automatically shortly after each change. */
export function useDay(key: CryptoKey, date: string, onSaved: (date: string) => void) {
  const [pages, setState] = useState<Page[] | null>(null);
  // The ref is updated at once, so a save that follows a change in the same tick sees it.
  const current = useRef<Page[] | null>(null);
  const setPages = useCallback((next: Page[] | null) => { current.current = next; setState(next); }, []);
  const [status, setStatus] = useState('');
  const latest = useRef(new Map<string, Page>()); // newest copy of every page with unsaved changes
  const versions = useRef(new Map<string, number>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef(0);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    // One save at a time, so each uses the version the previous one returned.
    queue.current = queue.current.then(async () => {
      for (const [id, page] of [...latest.current]) {
        try {
          const version = await savePage(key, { ...page, version: versions.current.get(id) ?? page.version });
          versions.current.set(id, version);
          if (latest.current.get(id) === page) latest.current.delete(id);
          onSaved(page.date);
          setStatus(latest.current.size ? 'Saving…' : 'Saved');
        } catch (e) {
          setStatus('Not saved: ' + (e as Error).message);
        }
      }
    });
    return queue.current;
  }, [key, onSaved]);

  useEffect(() => {
    let gone = false;
    setPages(null);
    setStatus('');
    flush()
      .then(() => loadPages(key, date))
      .then(
        (found) => {
          if (gone) return;
          // An edit that failed to save is still newer than what the server has.
          const merged = found.map((p) => latest.current.get(p.id) ?? p);
          merged.forEach((p) => latest.current.has(p.id) || versions.current.set(p.id, p.version));
          for (const p of latest.current.values()) if (p.date === date && !merged.some((m) => m.id === p.id)) merged.push(p);
          setPages(merged.length ? merged : [empty(date)]);
        },
        (e: Error) => !gone && setStatus('Could not open this day: ' + e.message),
      );
    return () => { gone = true; };
  }, [key, date, flush, setPages]);

  const change = useCallback((id: string, edit: (c: Content) => Content) => {
    const page = current.current?.find((p) => p.id === id);
    if (!page) return;
    const next = { ...page, content: edit(page.content) };
    latest.current.set(id, next);
    setPages(current.current!.map((p) => (p.id === id ? next : p)));
    setStatus('Saving…');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 900);
  }, [flush, setPages]);

  const addPage = () => { if (current.current) setPages([...current.current, empty(date)]); };
  const forget = (id: string) => {
    latest.current.delete(id);
    const rest = (current.current ?? []).filter((p) => p.id !== id);
    setPages(rest.length ? rest : [empty(date)]);
  };
  const unsaved = () => latest.current.size > 0;
  return { pages, status, change, addPage, forget, flush, unsaved, setStatus };
}
