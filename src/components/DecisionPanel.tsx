import { useState } from 'react';
import type { CaseAction, CaseState } from '../engine/caseState';
import type { AskNext } from '../engine/decisions';
import type { ProtocolCard, Urgency, UrgencyResult } from '../engine/types';

const LEVELS: Urgency[] = ['CRITICAL', 'SERIOUS', 'STABLE'];

export function UrgencyBanner({ auto, override, dispatch }: { auto: UrgencyResult; override: Urgency | null; dispatch: (a: CaseAction) => void }) {
  const level = override ?? auto.level;
  return (
    <section className={`panel urgency u-${level}`}>
      <div className="u-top">
        <span className="u-label">Urgency indicator</span>
        <span className="u-level">{level}</span>
      </div>
      <p className="u-why">
        {override ? `Dispatcher override (auto says ${auto.level})` : `Why: ${auto.reasons.join('; ')}`}
      </p>
      <p className="u-note">Provisional, rule-based decision support – not a diagnosis.</p>
      <div className="actions">
        {LEVELS.map((l) => (
          <button key={l} onClick={() => dispatch({ type: 'OVERRIDE_URGENCY', level: l })}>
            {l}
          </button>
        ))}
        {override && <button onClick={() => dispatch({ type: 'OVERRIDE_URGENCY', level: null })}>Auto</button>}
      </div>
    </section>
  );
}

export function AskNextPanel({ ask }: { ask: AskNext | null }) {
  return (
    <section className="panel ask">
      <h2>Ask next</h2>
      {ask ? (
        <>
          <p className="q">“{ask.question}”</p>
          <p className="muted">
            {ask.field} · {ask.reason}
          </p>
        </>
      ) : (
        <p className="muted">All key details are covered.</p>
      )}
    </section>
  );
}

interface ProtocolProps {
  state: CaseState;
  suggestions: ProtocolCard[];
  library: ProtocolCard[];
  lang: 'hi' | 'gu' | 'en';
  urgency: Urgency;
  dispatch: (a: CaseAction) => void;
}

export function ProtocolPanel({ state, suggestions, library, lang, urgency, dispatch }: ProtocolProps) {
  const [showEn, setShowEn] = useState(false);
  const active = state.activeProtocol ? library.find((c) => c.id === state.activeProtocol!.id) : null;
  const top = suggestions[0];
  const changed = active && top && top.id !== active.id;
  const stillValid = active && suggestions.some((c) => c.id === active.id);
  const l = showEn ? 'en' : lang;

  return (
    <section className="panel protocol">
      <h2>First-aid reference card</h2>

      {changed && (
        <div className="alert">
          ⚠ Facts changed. Suggested now: <b>{top.title.en}</b>
          <button onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>Switch – confirm</button>
        </div>
      )}
      {active && !stillValid && !changed && <div className="alert">⚠ The facts behind this card are no longer confirmed. Re-check before continuing.</div>}

      {!active && top && (
        <div className="suggest">
          <div className="title">{top.title.en}</div>
          <div className="muted">Matched on: {Object.keys(top.requiredTriggers).join(', ')} (confirmed facts only)</div>
          <div className="actions">
            <button className="primary" onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>
              Confirm – read to caller
            </button>
            <button onClick={() => dispatch({ type: 'REJECT_PROTOCOL', id: top.id })}>Reject</button>
          </div>
        </div>
      )}

      {!active && !top && (
        <div className="fallback">
          {Object.values(state.fields).some((f) => f.status === 'conflict') ? (
            <p className="muted">A fact is in conflict. Resolve it on the card first – cards use confirmed facts only.</p>
          ) : urgency === 'ASSESSING' ? (
            <p className="muted">No card yet – keep asking. Cards appear only from confirmed facts.</p>
          ) : (
            <>
              <p>No validated protocol for these facts – follow standard SOP.</p>
              <button onClick={() => alert('Demo only: this would escalate to the on-call doctor.')}>Escalate to on-call doctor (mock)</button>
            </>
          )}
        </div>
      )}

      {active && (
        <div className="active">
          <div className="title">
            {active.title[l]} <button onClick={() => setShowEn((v) => !v)}>{showEn ? 'Caller language' : 'English'}</button>
          </div>
          <ol>
            {active.steps[l].map((s, i) => {
              const done = state.activeProtocol!.ticked.includes(i);
              return (
                <li key={i} className={done ? 'done' : ''}>
                  <label>
                    <input type="checkbox" checked={done} disabled={done} onChange={() => dispatch({ type: 'TICK_STEP', index: i })} /> {s}
                  </label>
                </li>
              );
            })}
          </ol>
          <div className="donot">
            {active.doNot[l].map((s, i) => (
              <div key={i}>⛔ {s}</div>
            ))}
          </div>
          <div className="source">
            Source: {active.source} · <b>{active.tag}</b> · {active.reviewStatus}
          </div>
          <button onClick={() => dispatch({ type: 'REJECT_PROTOCOL', id: active.id })}>Stop / reject card</button>
        </div>
      )}
    </section>
  );
}
