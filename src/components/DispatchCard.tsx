import type { CaseAction } from '../engine/caseState';
import { FIELD_KEYS, type CaseFields, type FieldKey, type FieldState } from '../engine/types';

const LABELS: Record<FieldKey, string> = {
  incident: 'What happened',
  patients: 'Patients',
  conscious: 'Conscious',
  breathing: 'Breathing',
  bleeding: 'Bleeding',
  location: 'Location',
  callback: 'Callback no.',
};

const STATUS_TEXT = {
  heard: 'heard clearly',
  guess: 'guess – check',
  conflict: 'conflict – decide',
  unknown: 'not said yet',
};

function dot(f: FieldState) {
  if (f.confirmedByDispatcher) return 'confirmed';
  return f.status;
}

export function DispatchCard({ fields, dispatch }: { fields: CaseFields; dispatch: (a: CaseAction) => void }) {
  const edit = (field: FieldKey) => {
    const v = window.prompt(`Set ${LABELS[field]} (dispatcher entry):`, fields[field].value ?? '');
    if (v && v.trim()) dispatch({ type: 'SET_FIELD', field, value: v.trim() });
  };

  return (
    <section className="panel card">
      <h2>Dispatch card</h2>
      <p className="legend">
        <span className="dot heard" /> heard <span className="dot guess" /> guess <span className="dot conflict" /> conflict{' '}
        <span className="dot unknown" /> unknown <span className="dot confirmed" /> dispatcher-confirmed
      </p>
      {FIELD_KEYS.map((k) => {
        const f = fields[k];
        const last = f.evidence[f.evidence.length - 1];
        return (
          <div key={k} className={`field st-${dot(f)}`}>
            <div className="field-head">
              <span className={`dot ${dot(f)}`} />
              <span className="label">{LABELS[k]}</span>
              <span className="value">{f.status === 'conflict' ? '?' : f.value ?? '—'}</span>
              <span className="status">{f.confirmedByDispatcher ? 'confirmed by you' : STATUS_TEXT[f.status]}</span>
            </div>
            {f.status === 'conflict' && (
              <div className="conflict">
                Caller said different things. Pick one:
                {f.candidates.map((c) => (
                  <button key={c} onClick={() => dispatch({ type: 'CONFIRM_FIELD', field: k, value: c })}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            {last && <div className="evidence">“{last.snippet}”</div>}
            <div className="actions">
              {f.value && f.status !== 'conflict' && !f.confirmedByDispatcher && (
                <button onClick={() => dispatch({ type: 'CONFIRM_FIELD', field: k })}>✓ Confirm</button>
              )}
              <button onClick={() => edit(k)}>✎ Edit</button>
              {f.value && <button onClick={() => dispatch({ type: 'CLEAR_FIELD', field: k })}>✗ Wrong</button>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
