import { useEffect, useState } from 'react';
import { iso, parse } from './dates';

export function Calendar({ selected, written, onPick }: { selected: string; written: Set<string>; onPick: (d: string) => void }) {
  const [month, setMonth] = useState(() => parse(selected));
  useEffect(() => setMonth(parse(selected)), [selected]);
  const y = month.getFullYear();
  const m = month.getMonth();
  const blanks = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  return (
    <div className="calendar">
      <div className="row">
        <button type="button" className="quiet" aria-label="Previous month" onClick={() => setMonth(new Date(y, m - 1, 1))}>‹</button>
        <strong>{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</strong>
        <button type="button" className="quiet" aria-label="Next month" onClick={() => setMonth(new Date(y, m + 1, 1))}>›</button>
      </div>
      <div className="grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={'b' + i} />)}
        {Array.from({ length: days }, (_, i) => {
          const date = iso(new Date(y, m, i + 1));
          return (
            <button
              type="button" key={date}
              className={(date === selected ? 'on ' : '') + (written.has(date) ? 'written' : '')}
              aria-label={date + (written.has(date) ? ', has writing' : '')}
              aria-pressed={date === selected}
              onClick={() => onPick(date)}
            >{i + 1}</button>
          );
        })}
      </div>
    </div>
  );
}
