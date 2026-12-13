import type { CaseAction, CaseState } from '../engine/caseState';
import type { LandmarkRecall } from '../engine/memory';
import type { FieldKey } from '../engine/types';
import { FIELD_LABELS, valueText } from './labels';
import { Icon } from './Icon';

type Lang = 'hi' | 'gu' | 'en';

/** Fields Saathi heard as guesses that have not been confirmed yet: read them back in one sentence, confirm in one tap. */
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
  return lang === 'gu'
    ? `હું ફરી કહું છું: ${joined}. બરાબર છે?`
    : lang === 'en'
      ? `Let me repeat: ${joined}. Is that right?`
      : `मैं दोहरा रहा हूँ: ${joined}। क्या यह सही है?`;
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
  const memoryHint = recall && fields.includes('location') && !state.fields.location.confirmedByDispatcher ? recall : null;
  if (fields.length < 2 && !memoryHint) return null;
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
