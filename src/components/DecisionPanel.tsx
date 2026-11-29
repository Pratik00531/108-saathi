import { useState } from 'react';
import type { CaseAction, CaseState } from '../engine/caseState';
import type { AskNext } from '../engine/decisions';
import type { ProtocolCard, Urgency, UrgencyResult } from '../engine/types';
import { Icon } from './Icon';
import { FIELD_LABELS, PROTOCOL_ICON, URGENCY_TEXT } from './labels';

const LEVELS: Urgency[] = ['CRITICAL', 'SERIOUS', 'STABLE'];

export function UrgencyBanner({ auto, override, dispatch }: { auto: UrgencyResult; override: Urgency | null; dispatch: (a: CaseAction) => void }) {
  const level = override ?? auto.level;
  return (
    <section className={`urgency u-${level}`} aria-live="polite">
      <h2 className="col-title">How urgent it looks</h2>
      <p className="u-level" key={level}>{URGENCY_TEXT[level]}</p>
      <p className="u-why">
        {override
          ? `You set this. The rules say ${URGENCY_TEXT[auto.level].toLowerCase()}.`
          : auto.reasons.map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join('. ') + '.'}
      </p>
      <div className="seg" role="group" aria-label="Change urgency">
        <span>Change it</span>
        {LEVELS.map((l) => (
          <button key={l} aria-pressed={override === l} onClick={() => dispatch({ type: 'OVERRIDE_URGENCY', level: override === l ? null : l })}>
            {URGENCY_TEXT[l]}
          </button>
        ))}
      </div>
      <p className="fine">A rule-based indicator from confirmed facts, not a diagnosis.</p>
    </section>
  );
}

export function AskNextPanel({ ask }: { ask: AskNext | null }) {
  return (
    <section className="ask">
      <h2 className="col-title">Ask the caller next</h2>
      {ask ? (
        <>
          <blockquote>{ask.question}</blockquote>
          <p className="fine">
            {FIELD_LABELS[ask.field]}: {ask.reason}
          </p>
        </>
      ) : (
        <p className="fine">The key details are covered. Keep the caller on the line.</p>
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
  const hasConflict = Object.values(state.fields).some((f) => f.status === 'conflict');
  const l = showEn ? 'en' : lang;

  return (
    <section className="sheet">
      <h2 className="col-title">First aid to read out</h2>

      {changed && (
        <div className="alert" role="alert">
          <Icon name="ui-alert-triangle" size={20} />
          <span>The facts changed. {top.title.en} fits better now.</span>
          <button onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>Switch card</button>
        </div>
      )}
      {active && !stillValid && !changed && (
        <div className="alert" role="alert">
          <Icon name="ui-alert-triangle" size={20} />
          <span>The facts behind this card are no longer confirmed. Check before you continue.</span>
        </div>
      )}

      {!active && top && (
        <div className="offer" key={top.id}>
          <Icon name={PROTOCOL_ICON[top.id] ?? 'incident'} size={44} />
          <div>
            <p className="offer-title">{top.title.en}</p>
            <p className="fine">Matches the confirmed facts: {Object.keys(top.requiredTriggers).map((k) => FIELD_LABELS[k as keyof typeof FIELD_LABELS].toLowerCase()).join(', ')}.</p>
            <div className="offer-actions">
              <button className="primary" onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>
                Confirm and read to caller
              </button>
              <button onClick={() => dispatch({ type: 'REJECT_PROTOCOL', id: top.id })}>Not this one</button>
            </div>
          </div>
        </div>
      )}

      {!active && !top && (
        <div className="none">
          {hasConflict ? (
            <p>Settle the conflicting answer on the incident tag first. Cards only use confirmed facts.</p>
          ) : urgency === 'ASSESSING' ? (
            <p>No card yet. Keep asking; a card appears once the facts behind it are confirmed.</p>
          ) : (
            <>
              <p>No checked card fits these facts. Follow the standard procedure.</p>
              <button onClick={() => alert('Demo only: this would connect the on-call doctor.')}>Call on-call doctor</button>
            </>
          )}
        </div>
      )}

      {active && (
        <div className="reading" key={active.id}>
          <div className="reading-head">
            <Icon name={PROTOCOL_ICON[active.id] ?? 'incident'} size={36} />
            <div>
              <p className="offer-title">{active.title[l]}</p>
              <p className="fine">
                {state.activeProtocol!.ticked.length} of {active.steps[l].length} steps read out
              </p>
            </div>
            <button className="quiet" onClick={() => setShowEn((v) => !v)}>
              {showEn ? 'Caller language' : 'Show in English'}
            </button>
          </div>
          <ol className="steps">
            {active.steps[l].map((s, i) => {
              const done = state.activeProtocol!.ticked.includes(i);
              return (
                <li key={i} className={done ? 'done' : ''}>
                  <button className="tick" disabled={done} onClick={() => dispatch({ type: 'TICK_STEP', index: i })} aria-label={`Mark step ${i + 1} done`}>
                    {done ? <Icon name="ui-check" size={16} /> : i + 1}
                  </button>
                  <span>{s}</span>
                </li>
              );
            })}
          </ol>
          <ul className="donot">
            {active.doNot[l].map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
          <p className="fine">
            {active.source}. Reference text, not clinically validated.
          </p>
          <button className="quiet" onClick={() => dispatch({ type: 'REJECT_PROTOCOL', id: active.id })}>
            Stop this card
          </button>
        </div>
      )}
    </section>
  );
}
