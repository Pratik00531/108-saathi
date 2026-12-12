import type { CaseAction, CaseState } from '../engine/caseState';
import type { AskNext, Escalation } from '../engine/decisions';
import type { ClusterMatch } from '../engine/cluster';
import type { LandmarkRecall } from '../engine/memory';
import type { LocationPicture } from '../engine/locationModel';
import type { FieldKey, ProtocolCard, Urgency } from '../engine/types';
import { FIELD_LABELS, URGENCY_TEXT, valueText } from './labels';
import { Icon } from './Icon';

type Lang = 'hi' | 'gu' | 'en';

export interface NextActionProps {
  state: CaseState;
  lang: Lang;
  level: Urgency;
  escalation: Escalation | null;
  suggestion: ProtocolCard | null;
  active: ProtocolCard | null;
  ask: AskNext | null;
  picture: LocationPicture;
  dispatched: boolean;
  sameIncident: ClusterMatch | null;
  recall: LandmarkRecall | null;
  dispatch: (a: CaseAction) => void;
  onLink: () => void;
  onNotSame: () => void;
  onUseRecall: () => void;
  onDispatch: () => void;
}

const SAME_ASK: Record<Lang, string> = {
  hi: 'उस स्थान पर एम्बुलेंस पहले ही भेजी जा चुकी है। कितने लोग घायल हैं? क्या कोई नया व्यक्ति घायल है?',
  gu: 'ત્યાં એમ્બ્યુલન્સ પહેલેથી મોકલી છે. કેટલા લોકો ઘાયલ છે? કોઈ નવું ઘાયલ?',
  en: 'An ambulance is already on the way to that place. How many people are hurt? Anyone new?',
};
const RECALL_ASK: Record<Lang, (place: string) => string> = {
  hi: (p) => `क्या यह ${p} है?`,
  gu: (p) => `શું આ ${p} છે?`,
  en: (p) => `Is that ${p}?`,
};

/** Fields Saathi heard but nobody confirmed yet: read them back in one sentence, confirm in one tap. */
export function readBackFields(state: CaseState): FieldKey[] {
  const order: FieldKey[] = ['incident', 'patients', 'location', 'callback'];
  return order.filter((k) => {
    const f = state.fields[k];
    return f.value && !f.confirmedByDispatcher && f.status === 'guess';
  });
}

export function readBackSentence(state: CaseState, lang: Lang): string {
  const parts = readBackFields(state).map((k) => {
    const v = state.fields[k].value!;
    if (k === 'location') return v.split(' · ').join(', ');
    if (k === 'callback') return v.replace(/(\d{5})(\d{5})/, '$1 $2');
    if (k === 'patients') return lang === 'gu' ? `${v} જણ` : lang === 'en' ? valueText(k, v) : `${v} ${v === '1' ? 'व्यक्ति' : 'लोग'}`;
    return valueText(k, v).toLowerCase();
  });
  if (!parts.length) return '';
  const joined = parts.join(', ');
  return lang === 'gu' ? `હું ફરી કહું છું: ${joined}. બરાબર છે?` : lang === 'en' ? `Let me repeat: ${joined}. Is that right?` : `मैं दोहरा रहा हूँ: ${joined}। क्या यह सही है?`;
}

export function dispatchChecks(state: CaseState, picture: LocationPicture) {
  const inc = picture.incident;
  return [
    { key: 'what', label: 'What happened', ok: Boolean(state.fields.incident.value) },
    { key: 'where', label: 'Where', ok: Boolean(inc && inc.areas.length === 1 && inc.precision !== 'ambiguous' && !inc.unclear) },
    { key: 'number', label: 'Callback', ok: Boolean(state.fields.callback.value) },
  ];
}

export function NextAction(p: NextActionProps) {
  const checks = dispatchChecks(p.state, p.picture);
  const ready = checks[0].ok && checks[1].ok;
  const onCall = p.state.lines.length > 0;
  const steps = p.active ? p.active.steps[p.lang] ?? p.active.steps.en : [];
  const nextStep = p.active ? steps.findIndex((_, i) => !p.state.activeProtocol!.ticked.includes(i)) : -1;

  let kind: 'red' | 'amber' | 'ink' | 'blue' | 'green' | 'idle' = 'idle';
  let label = 'Next';
  let say: string | null = null;
  let note: string | null = null;
  let actions: React.ReactNode = null;

  if (p.escalation) {
    kind = 'red';
    label = 'Patient may be worse';
    say = p.escalation.question;
    note = `Caller said "${p.escalation.snippet}". If true, first aid changes to ${p.escalation.card.title.en}.`;
    const esc = p.escalation;
    actions = (
      <button
        className="danger"
        onClick={() => {
          p.dispatch({ type: 'CONFIRM_FIELD', field: esc.field, value: esc.heard });
          p.dispatch({ type: 'CONFIRM_PROTOCOL', id: esc.card.id });
        }}
      >
        Confirmed: start {esc.card.title.en.split(' –')[0]}
      </button>
    );
  } else if (p.sameIncident) {
    const r = p.sameIncident.record;
    kind = 'amber';
    label = `Same incident as #${r.id}?`;
    say = SAME_ASK[p.lang];
    note = `${r.incident ? valueText('incident', r.incident) : 'Incident'} · ${[r.areas.join(' / '), r.landmark].filter(Boolean).join(' · ')} · ${p.sameIncident.minutesAgo ? `${p.sameIncident.minutesAgo} min ago` : 'just now'}${r.dispatched ? ' · ambulance already sent' : ''}. Matched on ${p.sameIncident.reasons.join(', ')}.`;
    actions = (
      <>
        <button className="primary" onClick={p.onLink}>Yes, same incident</button>
        <button onClick={p.onNotSame}>No, different</button>
      </>
    );
  } else if (p.active && nextStep >= 0) {
    kind = 'ink';
    label = `${p.active.title.en.split(' –')[0]} · step ${nextStep + 1} of ${steps.length}`;
    say = steps[nextStep];
    actions = (
      <button className="primary" onClick={() => p.dispatch({ type: 'TICK_STEP', index: nextStep })}>
        <Icon name="ui-check" size={16} /> Step done
      </button>
    );
  } else if (p.suggestion && !p.active) {
    kind = 'ink';
    label = 'First aid fits';
    say = p.suggestion.title.en;
    note = 'Matches what the caller said and you confirmed. Read it to the caller.';
    actions = (
      <button className="primary" onClick={() => p.dispatch({ type: 'CONFIRM_PROTOCOL', id: p.suggestion!.id })}>
        Read to caller
      </button>
    );
  } else if (p.recall && !checks[1].ok) {
    const place = `${p.recall.entry.area} · ${p.recall.entry.label}`;
    kind = 'amber';
    label = 'Known landmark';
    say = RECALL_ASK[p.lang](place);
    note = `"${p.recall.entry.label}" was confirmed in ${p.recall.entry.area} ${p.recall.entry.uses}× before${p.recall.alsoIn.length ? `, also in ${p.recall.alsoIn.join(', ')}: ask which one` : ''}. Suggestion only: confirm with the caller.`;
    actions = <button className="primary" onClick={p.onUseRecall}>Caller said yes</button>;
  } else if (p.ask) {
    kind = 'blue';
    label = `Ask · ${FIELD_LABELS[p.ask.field]}`;
    say = p.ask.question;
    note = p.ask.reason;
  } else if (ready && !p.dispatched) {
    kind = 'green';
    label = 'Dispatch ready';
    say = `${p.picture.incident!.areas[0]}${p.picture.incident!.landmark ? ' · ' + p.picture.incident!.landmark : ''}`;
    actions = <button className="primary" onClick={p.onDispatch}>Send to crew</button>;
  } else if (onCall) {
    kind = 'green';
    label = p.dispatched ? 'Ambulance sent' : 'Covered';
    say = p.dispatched ? 'Keep the caller on the line. Saathi watches for changes.' : 'Key details are covered. Keep the caller on the line.';
  }

  // While first aid or a step holds the bar, the next question still shows, smaller, in the caller's language.
  const then = (kind === 'ink' || kind === 'red') && p.ask ? p.ask.question : null;

  if (!onCall) {
    return (
      <section className="next idle" aria-label="Next action">
        <span className="next-label">Ready</span>
        <p className="next-say">Waiting for the next 108 call. Play a demo call or take a live call.</p>
      </section>
    );
  }

  return (
    <section className={`next k-${kind}`} aria-live="polite" aria-label="Next action">
      <div className="next-main">
        <span className="next-label">{label}</span>
        {say && <p className="next-say">{say}</p>}
        {note && <p className="next-note">{note}</p>}
        {then && (
          <p className="next-then">
            <span>Then ask</span> {then}
          </p>
        )}
      </div>
      {actions && <div className="next-actions">{actions}</div>}
      <ul className="ready" aria-label="Dispatch checklist">
        {checks.map((c) => (
          <li key={c.key} className={c.ok ? 'ok' : ''}>
            <i aria-hidden>{c.ok ? '✓' : ''}</i>
            {c.label}
          </li>
        ))}
        <li className={`lvl u-${p.level}`}>{URGENCY_TEXT[p.level]}</li>
      </ul>
    </section>
  );
}

export function ReadBack({
  state,
  lang,
  dispatch,
  recall,
  onUseRecall,
}: {
  state: CaseState;
  lang: Lang;
  dispatch: (a: CaseAction) => void;
  recall?: LandmarkRecall | null;
  onUseRecall?: () => void;
}) {
  const fields = readBackFields(state);
  if (!fields.length) return null;
  const memoryHint = recall && fields.includes('location') && !state.fields.location.confirmedByDispatcher ? recall : null;
  return (
    <div className="readback">
      <div>
        <span className="read-label">Read back · {fields.length} to check</span>
        <p className="readback-text">{readBackSentence(state, lang)}</p>
        {memoryHint && (
          <p className="memory-hint">
            <b>Saathi remembers:</b> “{memoryHint.entry.label}” is in <b>{memoryHint.entry.area}</b> (confirmed {memoryHint.entry.uses}× before
            {memoryHint.alsoIn.length ? `, also ${memoryHint.alsoIn.join(', ')}` : ''}).{' '}
            <button className="quiet" onClick={onUseRecall}>
              Caller agrees: use {memoryHint.entry.area}
            </button>
          </p>
        )}
      </div>
      <button
        className="primary"
        onClick={() => fields.forEach((field) => dispatch({ type: 'CONFIRM_FIELD', field }))}
        title={`Confirms: ${fields.map((f) => FIELD_LABELS[f]).join(', ')}`}
      >
        <Icon name="ui-check" size={16} /> Caller said yes
      </button>
    </div>
  );
}
