import { useEffect, useRef } from 'react';
import { isUnclear } from '../engine/extractor';
import type { TranscriptLine } from '../engine/types';
import { Icon } from './Icon';
import { LANG_NAME } from './labels';

export interface LiveSpeech {
  speaker: 'caller' | 'dispatcher';
  text: string;
  phase: 'speaking' | 'transcribing';
}

const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function Transcript({ lines, live, onPlayDemo, demoTitle }: { lines: TranscriptLine[]; live: LiveSpeech | null; onPlayDemo: () => void; demoTitle: string }) {
  // Scroll the list itself (not the page) so the newest words are always visible.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    else el.scrollTop = el.scrollHeight;
  }, [lines.length, live?.text, live?.phase]);

  return (
    <section className="log" aria-label="Call transcript">
      <h2 className="col-title">What the caller is saying</h2>
      {lines.length === 0 && !live && (
        <div className="empty">
          <Icon name="ambulance" size={72} />
          <p className="empty-head">Waiting for the next 108 call</p>
          <p>When a caller speaks, their words land here exactly as said, in Hindi, Gujarati, English or a mix of all three.</p>
          <button className="primary big" onClick={onPlayDemo}>
            <Icon name="ui-player-play" size={18} /> Play demo call
          </button>
          <p className="fine">{demoTitle}</p>
        </div>
      )}
      <ol className="lines" ref={list}>
        {lines.map((l) => {
          const unclear = isUnclear(l);
          return (
            <li key={l.id} className={`line ${l.speaker}${unclear ? ' unclear' : ''}`}>
              <div className="line-meta">
                <time>{fmt(l.t)}</time>
                <span>{l.speaker === 'caller' ? 'Caller' : 'You'}</span>
                <span className="lang">{LANG_NAME[l.lang]}</span>
                {l.engine && <span className="engine">{l.engine}</span>}
              </div>
              <p className="line-text">{l.text}</p>
              {unclear && <p className="line-flag">Too noisy to use. Nothing was taken from this line.</p>}
            </li>
          );
        })}
        {live && (
          <li className={`line ${live.speaker} live ${live.phase}`} aria-live="polite">
            <div className="line-meta">
              <span className="wave" aria-hidden>
                <i />
                <i />
                <i />
              </span>
              <span>
                {live.speaker === 'caller' ? 'Caller' : 'You'} {live.phase === 'speaking' ? 'speaking' : '· transcribing'}
              </span>
            </div>
            <p className="line-text">{live.text || (live.phase === 'speaking' ? 'Listening…' : 'Turning speech into text…')}</p>
          </li>
        )}
      </ol>
    </section>
  );
}
