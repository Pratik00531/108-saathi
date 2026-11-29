import { useState } from 'react';
import type { CaseAction } from '../engine/caseState';
import { FIELD_KEYS, type CaseFields, type FieldKey, type FieldState, type Urgency } from '../engine/types';
import { Icon } from './Icon';
import { FIELD_LABELS, URGENCY_TEXT, fieldIcon, valueText } from './labels';

type Mark = 'heard' | 'guess' | 'conflict' | 'unknown' | 'confirmed';

const MARK_TEXT: Record<Mark, string> = {
  heard: 'Heard clearly',
  guess: 'Guess, check it',
  conflict: 'Caller said two things',
  unknown: 'Not said yet',
  confirmed: 'Confirmed by you',
};

const mark = (f: FieldState): Mark => (f.confirmedByDispatcher ? 'confirmed' : f.status);

interface Props {
  fields: CaseFields;
  urgency: Urgency;
  tagNo: string;
  dispatch: (a: CaseAction) => void;
}

export function DispatchCard({ fields, urgency, tagNo, dispatch }: Props) {
  const [editing, setEditing] = useState<FieldKey | null>(null);
  const [draft, setDraft] = useState('');
  const edit = (field: FieldKey) => {
    setEditing(field);
    setDraft(fields[field].value ?? '');
  };
  const save = (field: FieldKey) => {
    if (draft.trim()) dispatch({ type: 'SET_FIELD', field, value: draft.trim() });
    setEditing(null);
  };
  const filled = FIELD_KEYS.filter((k) => fields[k].value !== null && fields[k].status !== 'unknown').length;

  return (
    <section className={`tag tri-${urgency}`} aria-label="Incident tag">
      <div className="tag-sheet">
        <header className="tag-head">
          <span className="punch" aria-hidden />
          <div>
            <h2>Incident tag</h2>
            <p>Fills in as the caller talks. Only clear or confirmed facts count.</p>
          </div>
          <span className="tag-no">
            No. {tagNo}
            <small>{filled} of 7 filled</small>
          </span>
        </header>

        <div className="rows">
          {FIELD_KEYS.map((k) => {
            const f = fields[k];
            const m = mark(f);
            const last = f.evidence[f.evidence.length - 1];
            const parts = k === 'location' && f.value ? f.value.split(' · ') : null;
            return (
              <div key={k} className={`row m-${m}`}>
                <Icon name={fieldIcon(k, f.value)} size={30} className="row-icon" />
                <div className="row-main">
                  <div className="row-label">{FIELD_LABELS[k]}</div>
                  <div className="row-value" key={`${f.value}-${m}`}>
                    {editing === k ? (
                      <form
                        className="inline-edit"
                        onSubmit={(e) => {
                          e.preventDefault();
                          save(k);
                        }}
                      >
                        <input
                          autoFocus
                          value={draft}
                          aria-label={`${FIELD_LABELS[k]}, your entry`}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                        />
                        <button type="submit" className="primary">Save</button>
                        <button type="button" onClick={() => setEditing(null)}>Cancel</button>
                      </form>
                    ) : m === 'conflict' ? (
                      <span className="choose">
                        {f.candidates.map((c) => (
                          <button key={c} onClick={() => dispatch({ type: 'CONFIRM_FIELD', field: k, value: c })}>
                            {valueText(k, c)}
                          </button>
                        ))}
                      </span>
                    ) : parts ? (
                      <span className="place">
                        {parts.map((p) => (
                          <span key={p}>{p}</span>
                        ))}
                      </span>
                    ) : (
                      valueText(k, f.value) || <span className="blank">&nbsp;</span>
                    )}
                  </div>
                  {last && <q className="row-said">{last.snippet}</q>}
                </div>
                <div className="row-side">
                  <span className={`state s-${m}`}>
                    <i aria-hidden />
                    {MARK_TEXT[m]}
                  </span>
                  <span className="row-tools">
                    {f.value && m !== 'conflict' && m !== 'confirmed' && (
                      <button className="tool ok" onClick={() => dispatch({ type: 'CONFIRM_FIELD', field: k })} aria-label={`Confirm ${FIELD_LABELS[k]}`} title="Confirm">
                        <Icon name="ui-check" size={16} />
                      </button>
                    )}
                    <button className="tool" onClick={() => edit(k)} aria-label={`Edit ${FIELD_LABELS[k]}`} title="Edit">
                      <Icon name="ui-pencil" size={16} />
                    </button>
                    {f.value && (
                      <button className="tool" onClick={() => dispatch({ type: 'CLEAR_FIELD', field: k })} aria-label={`Mark ${FIELD_LABELS[k]} wrong`} title="Wrong, clear it">
                        <Icon name="ui-x" size={16} />
                      </button>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="strip" aria-label={`Urgency strip: ${URGENCY_TEXT[urgency]}`}>
        <i className="fill" key={urgency} aria-hidden />
        <span>{URGENCY_TEXT[urgency]}</span>
      </div>
    </section>
  );
}
