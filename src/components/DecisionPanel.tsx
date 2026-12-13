import { useState } from 'react';
import type { CaseAction, CaseState } from '../engine/caseState';
import type { AskNext, Escalation } from '../engine/decisions';
import type { ProtocolCard, Urgency, UrgencyResult } from '../engine/types';
import { Icon } from './Icon';
import { FIELD_LABELS, PROTOCOL_ICON, URGENCY_TEXT } from './labels';

const LEVELS: Urgency[] = ['CRITICAL', 'SERIOUS', 'STABLE'];

export function UrgencyBanner({ auto, override, dispatch }: { auto: UrgencyResult; override: Urgency | null; dispatch: (a: CaseAction) => void }) {
  const level = override ?? auto.level;
  return (
    <section className={`urgency u-${level}`} aria-live="polite">
      <div className="u-top">
        <span className="u-title">Triage</span>
        <p className="u-level" key={level}>{URGENCY_TEXT[level]}</p>
        <div className="seg" role="group" aria-label="Change urgency">
          {LEVELS.map((l) => (
            <button key={l} aria-pressed={override === l} onClick={() => dispatch({ type: 'OVERRIDE_URGENCY', level: override === l ? null : l })}>
              {URGENCY_TEXT[l]}
            </button>
          ))}
        </div>
      </div>
      <p className="u-why">
        {override
          ? `You set this. The rules say ${URGENCY_TEXT[auto.level].toLowerCase()}.`
          : auto.reasons.map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join('. ') + '.'}
      </p>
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
  escalation?: Escalation | null;
}

export function ProtocolPanel({ state, suggestions, library, lang, urgency, dispatch, escalation }: ProtocolProps) {
  const [showEn, setShowEn] = useState(false);
  const [doctorNote, setDoctorNote] = useState(false);
  const active = state.activeProtocol ? library.find((c) => c.id === state.activeProtocol!.id) : null;
  const top = suggestions[0];
  const changed = active && top && top.id !== active.id;
  const stillValid = active && suggestions.some((c) => c.id === active.id);
  const hasConflict = Object.values(state.fields).some((f) => f.status === 'conflict');
  const l = showEn ? 'en' : lang;
  const worse = Boolean(changed && active && top.priority < active.priority);
  const nextStep = active ? active.steps[l].findIndex((_, i) => !state.activeProtocol!.ticked.includes(i)) : -1;

  if (state.lines.length === 0 && !active && !top && !escalation && !hasConflict) return null;

  return (
    <section className="sheet">
      <h2 className="col-title">First aid to read out</h2>

      {escalation && (
        <div className="alert worse escalate" role="alert">
          <Icon name="ui-alert-triangle" size={22} />
          <div>
            <p>
              Caller said: <q>{escalation.snippet}</q> — if true, first aid changes to <b>{escalation.card.title.en}</b>.
            </p>
            <p className="esc-ask">Ask now: {escalation.question}</p>
            <div className="offer-actions">
              <button
                className="primary"
                onClick={() => {
                  dispatch({ type: 'CONFIRM_FIELD', field: escalation.field, value: escalation.heard });
                  dispatch({ type: 'CONFIRM_PROTOCOL', id: escalation.card.id });
                }}
              >
                Confirmed: {FIELD_LABELS[escalation.field].toLowerCase()} = {escalation.heard} → start {escalation.card.title.en.split(' –')[0]}
              </button>
            </div>
          </div>
        </div>
      )}

      {changed && (
        <div className={`alert ${worse ? 'worse' : ''}`} role="alert">
          <Icon name="ui-alert-triangle" size={20} />
          <span>
            {worse ? 'Patient got worse. ' : 'The facts changed. '}
            {top.title.en} {worse ? 'comes first now.' : 'fits better now.'}
          </span>
          <button className={worse ? 'primary' : ''} onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>
            Switch to {top.title.en.split(' –')[0]}
          </button>
          <span className="fine">or say "switch card"</span>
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
            <p className="offer-title">{top.title[l]}</p>
            {l !== 'en' && <p className="fine">{top.title.en}</p>}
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
              <button onClick={() => setDoctorNote(true)}>Call on-call doctor</button>
              {doctorNote && <p className="fine" role="status">Demo only: this would connect the on-call doctor. No real call is made.</p>}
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
            {lang !== 'en' && (
              <button className="quiet" onClick={() => setShowEn((v) => !v)}>
                {showEn ? 'Selected language' : 'Show in English'}
              </button>
            )}
          </div>
          {nextStep >= 0 ? (
            <div className="read-now" aria-live="assertive">
              <p className="read-label">Say to the caller now · step {nextStep + 1} of {active.steps[l].length}</p>
              <p className="read-text">{active.steps[l][nextStep]}</p>
              {l !== 'en' && <p className="read-en">{active.steps.en[nextStep]}</p>}
              <button className="primary" onClick={() => dispatch({ type: 'TICK_STEP', index: nextStep })}>
                Done, next step
              </button>
              <span className="fine"> or say "next step"</span>
            </div>
          ) : (
            active.recheck && (
              <div className="read-now recheck" aria-live="assertive">
                <p className="read-label">All steps read. Ask again to catch any change</p>
                <p className="read-text">{active.recheck[l]}</p>
                {l !== 'en' && <p className="read-en">{active.recheck.en}</p>}
              </div>
            )
          )}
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
