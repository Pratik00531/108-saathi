import { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Circle,
  HeartPulse,
  HelpCircle,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { CaseAction, CaseState } from '../engine/caseState';
import type { AskNext } from '../engine/decisions';
import type { ProtocolCard, Urgency, UrgencyResult } from '../engine/types';

const LEVELS: Urgency[] = ['CRITICAL', 'SERIOUS', 'STABLE'];
const LANG_LABEL: Record<'hi' | 'gu' | 'en', string> = { hi: 'HINDI', gu: 'GUJARATI', en: 'ENGLISH' };

export function UrgencyBanner({
  auto,
  override,
  dispatch,
}: {
  auto: UrgencyResult;
  override: Urgency | null;
  dispatch: (a: CaseAction) => void;
}) {
  const level = override ?? auto.level;
  const icon =
    level === 'CRITICAL' || level === 'SERIOUS' ? (
      <AlertOctagon size={18} />
    ) : level === 'STABLE' ? (
      <ShieldCheck size={18} />
    ) : (
      <ShieldAlert size={18} />
    );

  return (
    <section className={`panel urgency u-${level}`}>
      <div className="u-top">
        <span className="u-label">
          {icon} Urgency Indicator
        </span>
        <span className="u-level">
          {level === 'CRITICAL' && <span className="pulse-dot red" />}
          {level}
        </span>
      </div>

      <div className="u-reasons">
        {override ? (
          <span className="reason-pill override">Dispatcher override (auto: {auto.level})</span>
        ) : (
          auto.reasons.map((r, i) => (
            <span key={i} className="reason-pill">
              {r}
            </span>
          ))
        )}
      </div>

      <div className="u-bottom">
        <span className="u-note">Provisional rule-based support – not a diagnosis.</span>
        <div className="seg-group">
          {LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              className={override === l ? 'active-override' : ''}
              onClick={() => dispatch({ type: 'OVERRIDE_URGENCY', level: l })}
            >
              {l}
            </button>
          ))}
          {override && (
            <button type="button" onClick={() => dispatch({ type: 'OVERRIDE_URGENCY', level: null })}>
              Auto
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function AskNextPanel({ ask, lang }: { ask: AskNext | null; lang: 'hi' | 'gu' | 'en' }) {
  return (
    <section className="panel ask">
      <div className="panel-head">
        <div className="panel-title">
          <HelpCircle size={15} className="icon-amber" />
          <h2>Ask Next</h2>
        </div>
        <span className="meta-pill lang-pill">{LANG_LABEL[lang]}</span>
      </div>
      {ask ? (
        <>
          <p className="q">“{ask.question}”</p>
          <p className="muted ask-meta">
            <span className="ask-field">{ask.field}</span> · {ask.reason}
          </p>
        </>
      ) : (
        <div className="ask-done">
          <CheckCircle2 size={16} /> All key triage details are covered.
        </div>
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
  onEscalate?: () => void;
}

export function ProtocolPanel({ state, suggestions, library, lang, urgency, dispatch, onEscalate }: ProtocolProps) {
  const [showEn, setShowEn] = useState(false);
  const active = state.activeProtocol ? library.find((c) => c.id === state.activeProtocol!.id) : null;
  const top = suggestions[0];
  const changed = active && top && top.id !== active.id;
  const stillValid = active && suggestions.some((c) => c.id === active.id);
  const l = showEn ? 'en' : lang;

  const totalSteps = active ? active.steps[l].length : 0;
  const tickedCount = active ? state.activeProtocol!.ticked.length : 0;
  const progressPct = totalSteps ? Math.round((tickedCount / totalSteps) * 100) : 0;

  return (
    <section className="panel protocol">
      <div className="panel-head">
        <div className="panel-title">
          <HeartPulse size={15} className="icon-red" />
          <h2>First-Aid Reference Card</h2>
        </div>
        <span className="meta-pill">AI selects ID only</span>
      </div>

      {changed && (
        <div className="alert">
          <AlertTriangle size={15} />
          <span>
            Facts changed. Suggested now: <b>{top.title.en}</b>
          </span>
          <button type="button" className="primary" onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>
            Switch – confirm
          </button>
        </div>
      )}
      {active && !stillValid && !changed && (
        <div className="alert">
          <AlertTriangle size={15} />
          <span>The facts behind this card are no longer confirmed. Re-check before continuing.</span>
        </div>
      )}

      {!active && top && (
        <div className="suggest">
          <div className="suggest-lock">
            <Lock size={13} /> Steps hidden until dispatcher confirms
          </div>
          <div className="title">{top.title.en}</div>
          <div className="trigger-pills">
            {Object.keys(top.requiredTriggers).map((k) => (
              <span key={k} className="trigger-pill">
                {k} confirmed
              </span>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="primary" onClick={() => dispatch({ type: 'CONFIRM_PROTOCOL', id: top.id })}>
              Confirm – Read to Caller
            </button>
            <button type="button" onClick={() => dispatch({ type: 'REJECT_PROTOCOL', id: top.id })}>
              Reject
            </button>
          </div>
        </div>
      )}

      {!active && !top && (
        <div className="fallback">
          {Object.values(state.fields).some((f) => f.status === 'conflict') ? (
            <p className="muted">A fact is in conflict. Resolve it on the Dispatch Card first – protocol cards use confirmed facts only.</p>
          ) : urgency === 'ASSESSING' ? (
            <p className="muted">No card suggested yet – keep asking. Cards unlock only from confirmed facts.</p>
          ) : (
            <div className="escalate-box">
              <p>No validated protocol matches these facts – follow standard SOP.</p>
              <button type="button" onClick={() => onEscalate?.()}>
                Escalate to on-call medical officer (demo)
              </button>
            </div>
          )}
        </div>
      )}

      {active && (
        <div className="active">
          <div className="title">
            <span>{active.title[l]}</span>
            <button type="button" className="lang-toggle" onClick={() => setShowEn((v) => !v)}>
              {showEn ? 'Caller language' : 'English'}
            </button>
          </div>

          <div className="step-progress">
            <div className="step-progress-bar">
              <div className="step-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span>
              {tickedCount}/{totalSteps} steps read
            </span>
          </div>

          <div className="steps-list">
            {active.steps[l].map((s, i) => {
              const done = state.activeProtocol!.ticked.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  disabled={done}
                  className={`step-item ${done ? 'done' : ''}`}
                  onClick={() => dispatch({ type: 'TICK_STEP', index: i })}
                >
                  <span className="step-check">{done ? <CheckCircle2 size={16} /> : <Circle size={16} />}</span>
                  <span className="step-num">Step {i + 1}</span>
                  <span className="step-text">{s}</span>
                </button>
              );
            })}
          </div>

          <div className="donot">
            <div className="donot-head">DO NOT</div>
            {active.doNot[l].map((s, i) => (
              <div key={i} className="donot-row">
                <Ban size={13} /> <span>{s}</span>
              </div>
            ))}
          </div>

          <div className="source">
            Source: {active.source} · <b>{active.tag}</b> · {active.reviewStatus}
          </div>
          <button type="button" className="reject-active" onClick={() => dispatch({ type: 'REJECT_PROTOCOL', id: active.id })}>
            Stop / reject card
          </button>
        </div>
      )}
    </section>
  );
}
