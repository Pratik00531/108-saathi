import { useEffect, useRef } from 'react';
import { isUnclear } from '../engine/extractor';
import type { TranscriptLine } from '../engine/types';

const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function Transcript({ lines, interim }: { lines: TranscriptLine[]; interim: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [lines.length, interim]);

  return (
    <section className="panel transcript">
      <h2>Live transcript</h2>
      {lines.length === 0 && !interim && <p className="muted">Start a demo call or the live mic. The caller's words appear here, unchanged.</p>}
      <div className="lines">
        {lines.map((l) => {
          const unclear = isUnclear(l);
          return (
            <div key={l.id} className={`line ${l.speaker} ${unclear ? 'unclear' : ''}`}>
              <span className="time">{fmt(l.t)}</span>
              <span className={`lang lang-${l.lang}`}>{l.lang.toUpperCase()}</span>
              <span className="who">{l.speaker === 'caller' ? 'Caller' : 'Dispatcher'}</span>
              <span className="text">{l.text}</span>
              {unclear && <span className="tag">unclear – not used</span>}
            </div>
          );
        })}
        {interim && (
          <div className="line caller interim">
            <span className="time">…</span>
            <span className="text">{interim}</span>
          </div>
        )}
        <div ref={end} />
      </div>
    </section>
  );
}
