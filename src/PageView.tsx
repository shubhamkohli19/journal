import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { downloadPhoto, type Photo } from './api';

export const LINE = 32;

function usePhotoUrl(key: CryptoKey, id: string) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let made = '';
    let gone = false;
    downloadPhoto(key, id).then((b) => {
      if (!gone) setUrl((made = URL.createObjectURL(b)));
    }, () => {});
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [key, id]);
  return url;
}

type Placed = Photo & { spacer: number; rows: number; width: number; top: number };

/**
 * Photos are floats, so words flow around them. Each gets an invisible float above it to push it down
 * to its line. Floats may never start above an earlier one, hence the running `lastTop`.
 */
export function place(photos: Photo[], areaWidth: number): Placed[] {
  const width = Math.min(240, Math.floor(areaWidth * 0.46));
  const bottom = { left: 0, right: 0 };
  let lastTop = 0;
  return [...photos]
    .sort((a, b) => a.line - b.line)
    .map((p) => {
      const rows = Math.max(3, Math.ceil((Math.min((width - 16) * p.ratio, 300) + 16 + 8) / LINE));
      const start = Math.max(bottom[p.side], lastTop);
      const top = Math.max(p.line, start);
      bottom[p.side] = top + rows;
      lastTop = top;
      return { ...p, width, rows, top, spacer: top - start };
    });
}

function PhotoCard({ photoKey, p, onDrag, onMove, onRemove }: {
  photoKey: CryptoKey;
  p: Placed;
  onDrag: (e: React.PointerEvent, p: Placed) => void;
  onMove: (id: string, line: number, side: Photo['side']) => void;
  onRemove: () => void;
}) {
  const url = usePhotoUrl(photoKey, p.id);
  return (
    <>
      <div style={{ float: p.side, clear: p.side, width: 0, height: p.spacer * LINE }} />
      <figure
        className={'photo ' + p.side}
        tabIndex={0}
        aria-label="Photo. Drag it, or use the arrow keys to move it."
        style={{ float: p.side, clear: p.side, width: p.width, height: p.rows * LINE }}
        onPointerDown={(e) => onDrag(e, p)}
        onKeyDown={(e) => {
          const step: Record<string, [number, Photo['side']]> = {
            ArrowUp: [-1, p.side], ArrowDown: [1, p.side], ArrowLeft: [0, 'left'], ArrowRight: [0, 'right'],
          };
          const s = step[e.key];
          if (!s) return;
          e.preventDefault();
          onMove(p.id, Math.max(0, p.top + s[0]), s[1]);
        }}
      >
        <div className="frame">{url ? <img src={url} alt="" draggable={false} /> : <span>Unlocking…</span>}</div>
        <button type="button" className="remove" aria-label="Remove photo" onPointerDown={(e) => e.stopPropagation()} onClick={onRemove}>×</button>
      </figure>
    </>
  );
}

export function PageView({ photoKey, text, photos, onText, onMove, onRemove }: {
  photoKey: CryptoKey;
  text: string;
  photos: Photo[];
  onText: (t: string) => void;
  onMove: (id: string, line: number, side: Photo['side']) => void;
  onRemove: (id: string) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const writing = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);

  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(area.current!);
    return () => ro.disconnect();
  }, []);

  // React must not rewrite the text while it is being typed, or the cursor jumps.
  useLayoutEffect(() => {
    const el = writing.current!;
    if (el.innerText !== text) el.innerText = text;
  }, [text]);

  const move = useRef(onMove);
  move.current = onMove;
  function drag(e: React.PointerEvent, p: Placed) {
    e.preventDefault();
    const startY = e.clientY;
    const onPointerMove = (ev: PointerEvent) => {
      const box = area.current!.getBoundingClientRect();
      const line = Math.max(0, p.top + Math.round((ev.clientY - startY) / LINE));
      move.current(p.id, line, ev.clientX < box.left + box.width / 2 ? 'left' : 'right');
    };
    const stop = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  }

  return (
    <div className="lines" ref={area} onClick={(e) => e.target === e.currentTarget && writing.current!.focus()}>
      {place(photos, width).map((p) => (
        <PhotoCard key={p.id} photoKey={photoKey} p={p} onDrag={drag} onMove={onMove} onRemove={() => onRemove(p.id)} />
      ))}
      <div
        ref={writing}
        className="writing"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Your writing"
        data-placeholder="Write here…"
        data-empty={text.trim() === ''}
        onInput={(e) => onText(e.currentTarget.innerText)}
      />
    </div>
  );
}
