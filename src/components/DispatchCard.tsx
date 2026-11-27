import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ClipboardList,
  Droplets,
  Eye,
  MapPin,
  Pencil,
  Phone,
  Users,
  Wind,
  X,
} from 'lucide-react';
import type { CaseAction } from '../engine/caseState';
import { FIELD_KEYS, type CaseFields, type FieldKey, type FieldState } from '../engine/types';

const LABELS: Record<FieldKey, string> = {
  incident: 'Incident',
  patients: 'Patients',
  conscious: 'Conscious',
  breathing: 'Breathing',
  bleeding: 'Bleeding',
  location: 'Location',
  callback: 'Callback No.',
};

const FIELD_ICONS: Record<FieldKey, ReactNode> = {
  incident: <Activity size={14} />,
  patients: <Users size={14} />,
  conscious: <Eye size={14} />,
  breathing: <Wind size={14} />,
  bleeding: <Droplets size={14} />,
  location: <MapPin size={14} />,
  callback: <Phone size={14} />,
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
  const [editingField, setEditingField] = useState<FieldKey | null>(null);
  const [draftValue, setDraftValue] = useState('');

  const capturedCount = FIELD_KEYS.filter((k) => fields[k].status !== 'unknown' && fields[k].value !== null).length;
  const conflictCount = FIELD_KEYS.filter((k) => fields[k].status === 'conflict').length;

  const startEdit = (field: FieldKey) => {
    setEditingField(field);
    setDraftValue(fields[field].value ?? '');
  };

  const saveEdit = (field: FieldKey) => {
    const trimmed = draftValue.trim();
    if (trimmed) dispatch({ type: 'SET_FIELD', field, value: trimmed });
    setEditingField(null);
    setDraftValue('');
  };

  const cancelEdit = () => {
    setEditingField(null);
    setDraftValue('');
  };

  return (
    <section className="panel card">
      <div className="panel-head">
        <div className="panel-title">
          <ClipboardList size={15} className="icon-cyan" />
          <h2>Dispatch Card</h2>
        </div>
        <div className="head-pills">
          <span className="meta-pill">{capturedCount}/7 captured</span>
          {conflictCount > 0 && (
            <span className="meta-pill conflict-pill">
              <AlertTriangle size={11} /> {conflictCount} conflict
            </span>
          )}
        </div>
      </div>

      <p className="legend">
        <span><span className="dot heard" /> heard</span>
        <span><span className="dot guess" /> guess</span>
        <span><span className="dot conflict" /> conflict</span>
        <span><span className="dot unknown" /> unknown</span>
        <span><span className="dot confirmed" /> confirmed</span>
      </p>

      <div className="fields-list">
        {FIELD_KEYS.map((k) => {
          const f = fields[k];
          const stateClass = dot(f);
          const last = f.evidence[f.evidence.length - 1];
          const isEditing = editingField === k;

          return (
            <div key={k} className={`field st-${stateClass}`}>
              <div className="field-head">
                <span className="field-icon">{FIELD_ICONS[k]}</span>
                <span className="label">{LABELS[k]}</span>
                <span className="value">{f.status === 'conflict' ? '?' : f.value ?? '—'}</span>
                <span className={`status-pill st-${stateClass}`}>
                  <span className={`dot ${stateClass}`} />
                  {f.confirmedByDispatcher ? 'confirmed' : STATUS_TEXT[f.status]}
                </span>
              </div>

              {isEditing && (
                <form
                  className="inline-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveEdit(k);
                  }}
                >
                  <input
                    autoFocus
                    aria-label={`Edit ${LABELS[k]}`}
                    value={draftValue}
                    onChange={(e) => setDraftValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') cancelEdit();
                    }}
                    placeholder={`Enter ${LABELS[k].toLowerCase()}…`}
                  />
                  <button type="submit" className="btn-save">
                    <Check size={12} /> Save
                  </button>
                  <button type="button" onClick={cancelEdit}>
                    <X size={12} /> Cancel
                  </button>
                </form>
              )}

              {f.status === 'conflict' && (
                <div className="conflict">
                  <span className="conflict-label">
                    <AlertTriangle size={13} /> Caller said different things — pick one:
                  </span>
                  <div className="conflict-choices">
                    {f.candidates.map((c) => (
                      <button key={c} type="button" onClick={() => dispatch({ type: 'CONFIRM_FIELD', field: k, value: c })}>
                        Confirm “{c}”
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {last && <div className="evidence">“{last.snippet}”</div>}

              {!isEditing && (
                <div className="actions">
                  {f.value && f.status !== 'conflict' && !f.confirmedByDispatcher && (
                    <button type="button" className="btn-confirm" onClick={() => dispatch({ type: 'CONFIRM_FIELD', field: k })}>
                      <Check size={12} /> Confirm
                    </button>
                  )}
                  <button type="button" onClick={() => startEdit(k)}>
                    <Pencil size={11} /> Edit
                  </button>
                  {f.value && (
                    <button type="button" className="btn-clear" onClick={() => dispatch({ type: 'CLEAR_FIELD', field: k })}>
                      <X size={12} /> Wrong
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
