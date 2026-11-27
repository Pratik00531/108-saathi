import { useEffect, useRef } from 'react';
import { Mic, Play, Radio, AlertCircle } from 'lucide-react';
import { DEMO_CALLS } from '../data/demoCalls';
import { isUnclear } from '../engine/extractor';
import type { TranscriptLine } from '../engine/types';

const fmt = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

interface TranscriptProps {
  lines: TranscriptLine[];
  interim: string;
  running: boolean;
  onPlayDemo: (id: string) => void;
}

export function Transcript({ lines, interim, running, onPlayDemo }: TranscriptProps) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [lines.length, interim]);

  return (
    <section className="panel transcript">
      <div className="panel-head">
        <div className="panel-title">
          <Radio size={15} className="icon-cyan" />
          <h2>Live Transcript</h2>
          {running && (
            <span className="live-pill">
              <span className="pulse-dot" /> LIVE
            </span>
          )}
        </div>
        <span className="meta-pill">{lines.length} lines</span>
      </div>

      {lines.length === 0 && !interim ? (
        <div className="empty-transcript">
          <div className="empty-intro">
            <strong>Start a simulated call or live mic</strong>
            <p className="muted">Caller words appear verbatim. Low-confidence or noisy segments are flagged and never fill triage fields.</p>
          </div>
          <div className="scenario-list">
            {DEMO_CALLS.map((c) => (
              <button key={c.id} type="button" className="scenario-card" onClick={() => onPlayDemo(c.id)}>
                <div className="scenario-top">
                  <span className="scenario-title">{c.title}</span>
                  <span className="scenario-cta">
                    <Play size={12} /> Play
                  </span>
                </div>
                <span className="scenario-desc">{c.description}</span>
              </button>
            ))}
          </div>
          <div className="empty-mic-note">
            <Mic size={14} className="empty-mic-icon" />
            <span>
              Use <strong>Live Mic</strong> in the top bar for real speech in Hindi, Gujarati, or Indian English (Chrome/Edge).
            </span>
          </div>
        </div>
      ) : (
        <div className="lines">
          {lines.map((l) => {
            const unclear = isUnclear(l);
            return (
              <div key={l.id} className={`line ${l.speaker} ${unclear ? 'unclear' : ''}`}>
                <div className="line-meta">
                  <span className="time">{fmt(l.t)}</span>
                  <span className={`who-badge ${l.speaker}`}>{l.speaker === 'caller' ? 'CALLER' : 'DISPATCHER'}</span>
                  <span className={`lang lang-${l.lang}`}>{l.lang.toUpperCase()}</span>
                  <span className={`conf ${unclear ? 'low' : ''}`}>{Math.round(l.confidence * 100)}%</span>
                  {unclear && (
                    <span className="tag">
                      <AlertCircle size={11} /> UNCLEAR · IGNORED
                    </span>
                  )}
                </div>
                <div className="text">{l.text}</div>
              </div>
            );
          })}
          {interim && (
            <div className="line caller interim">
              <div className="line-meta">
                <span className="time">…</span>
                <span className="who-badge caller">LISTENING</span>
              </div>
              <div className="text">{interim}</div>
            </div>
          )}
          <div ref={end} />
        </div>
      )}
    </section>
  );
}
