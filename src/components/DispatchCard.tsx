import { useState } from 'react';
import type { CaseAction } from '../engine/caseState';
import type { MultiVictimSummary, PatientRow } from '../engine/multiVictim';
import {
  FIELD_KEYS,
  type CaseFields,
  type EditFeedbackSuggestion,
  type EvidenceSource,
  type FieldCorrection,
  type FieldKey,
  type FieldState,
  type PatientDetails,
  type SymptomRecord,
  type Urgency,
} from '../engine/types';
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

const SOURCE_TEXT: Record<EvidenceSource, string> = {
  caller_reported: 'Caller',
  ai_extracted: 'AI extracted',
  dispatcher_confirmed: 'Confirmed',
};

const mark = (f: FieldState): Mark => (f.confirmedByDispatcher ? 'confirmed' : f.status);
const fmtSec = (t?: number) =>
  typeof t === 'number' && Number.isFinite(t)
    ? `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
    : null;

interface Props {
  fields: CaseFields;
  urgency: Urgency;
  tagNo: string;
  dispatch: (a: CaseAction) => void;
  patientDetails?: PatientDetails;
  symptoms?: SymptomRecord[];
  landmark?: FieldState;
  corrections?: FieldCorrection[];
  missingFields?: FieldKey[];
  pendingSuggestions?: EditFeedbackSuggestion[];
  onApproveSuggestion?: (s: EditFeedbackSuggestion) => void;
  onDismissSuggestion?: (id: string) => void;
  multiVictim?: MultiVictimSummary;
}

export function DispatchCard({
  fields,
  urgency,
  tagNo,
  dispatch,
  patientDetails,
  symptoms = [],
  corrections = [],
  pendingSuggestions = [],
  onApproveSuggestion,
  onDismissSuggestion,
  multiVictim,
}: Props) {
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
  const hasExtras = Boolean(patientDetails?.summary || symptoms.length);
  // Several people hurt: awake / breathing / bleeding are per person, so they move into one table under Patients.
  const perPatient = Boolean(multiVictim?.isMulti && multiVictim.patients.length >= 2);
  const PER_PATIENT_KEYS: FieldKey[] = ['conscious', 'breathing', 'bleeding'];

  return (
    <section className={`tag tri-${urgency}`} aria-label="Incident tag">
      <div className="tag-sheet">
        <header className="tag-head">
          <span className="punch" aria-hidden />
          <div>
            <h2>Incident tag</h2>
          </div>
          <span className="tag-no">
            No. {tagNo}
            <small>{filled} of 7 filled</small>
          </span>
        </header>

        <div className="rows">
          {FIELD_KEYS.filter((k) => !(perPatient && PER_PATIENT_KEYS.includes(k))).map((k) => {
            const f = fields[k];
            const m = mark(f);
            const last = f.evidence[f.evidence.length - 1];
            const parts = k === 'location' && f.value ? f.value.split(' · ') : null;
            const fieldCorrs = corrections.filter((c) => c.field === k);
            const latestCorr = fieldCorrs[fieldCorrs.length - 1];
            const pendingSug = pendingSuggestions.find((s) => s.field === k && s.status === 'pending');
            const timeTag = fmtSec(last?.t);
            const srcTag = m === 'confirmed' ? SOURCE_TEXT.dispatcher_confirmed : last?.source ? SOURCE_TEXT[last.source] : null;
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
                  {k === 'patients' && perPatient && multiVictim && <PatientTable summary={multiVictim} />}
                  {k === 'patients' && !perPatient && multiVictim?.isMulti && multiVictim.tagLine && (
                    <div className="victim-split" data-testid="victim-split">
                      <span className="vs-line">{multiVictim.tagLine}</span>
                    </div>
                  )}
                  {last && (
                    <div className="row-evidence">
                      <q className="row-said">{last.snippet}</q>
                      {(srcTag || timeTag) && (
                        <span className="ev-meta">
                          {srcTag}
                          {timeTag ? ` · ${timeTag}` : ''}
                          {last.interim ? ' (live)' : ''}
                        </span>
                      )}
                    </div>
                  )}
                  {latestCorr && (
                    <div className="corr-pill">
                      {latestCorr.reason === 'caller_uncertainty'
                        ? `Uncertain (${latestCorr.from ?? 'prior'} -> UNKNOWN, verify)`
                        : `Corrected: ${latestCorr.from ?? 'prior'} -> ${latestCorr.to ?? 'updated'}`}
                    </div>
                  )}
                  {f.confirmedByDispatcher && f.candidates.length > 0 && (
                    <div className="corr-pill">Caller also mentioned: {f.candidates.join(', ')} (confirmed kept)</div>
                  )}
                  {pendingSug && onApproveSuggestion && (
                    <div className="learn-pill" data-testid={`learn-pill-${k}`}>
                      <span>
                        Learn for district: <b>{pendingSug.heard}</b> → <b>{pendingSug.canonical}</b>
                      </span>
                      <div className="learn-actions">
                        <button
                          type="button"
                          className="btn-learn-save"
                          onClick={() => onApproveSuggestion(pendingSug)}
                        >
                          Save to dictionary
                        </button>
                        {onDismissSuggestion && (
                          <button
                            type="button"
                            className="btn-learn-ignore"
                            onClick={() => onDismissSuggestion(pendingSug.id)}
                          >
                            Ignore
                          </button>
                        )}
                      </div>
                    </div>
                  )}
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

        {hasExtras && (
          <div className="tag-extras" aria-label="Additional clinical context">
            {patientDetails?.summary && (
              <span>
                <b>Patient:</b> {patientDetails.summary}
              </span>
            )}
            {symptoms.length > 0 && (
              <span>
                <b>Symptoms:</b> {[...new Set(symptoms.map((s) => s.label))].join(', ')}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="strip" aria-label={`Urgency strip: ${URGENCY_TEXT[urgency]}`}>
        <i className="fill" key={urgency} aria-hidden />
        <span>{URGENCY_TEXT[urgency]}</span>
      </div>
    </section>
  );
}

const SEV_TEXT: Record<PatientRow['severity'], string> = {
  critical: 'Critical',
  serious: 'Serious',
  stable: 'Stable',
  unknown: 'Ask',
};

function VitalCell({ kind, value }: { kind: 'conscious' | 'breathing' | 'bleeding'; value?: string }) {
  if (!value) return <td className="pv pv-unknown">? ask</td>;
  const bad = (kind === 'bleeding' && value === 'heavy') || (kind !== 'bleeding' && value === 'no');
  const text =
    kind === 'conscious'
      ? value === 'yes'
        ? 'Awake'
        : 'Not awake'
      : kind === 'breathing'
        ? value === 'yes'
          ? 'Breathing'
          : 'Not breathing'
        : value === 'heavy'
          ? 'Heavy'
          : value === 'yes'
            ? 'Some'
            : 'None';
  return <td className={`pv ${bad ? 'pv-bad' : value === 'yes' && kind === 'bleeding' ? 'pv-warn' : 'pv-ok'}`}>{text}</td>;
}

/** One line per person, worst first, so the dispatcher sees who needs ALS and who can wait. */
function PatientTable({ summary }: { summary: MultiVictimSummary }) {
  const crit = summary.patients.filter((p) => p.severity === 'critical').length;
  const unknown = summary.patients.filter((p) => p.severity === 'unknown').length;
  return (
    <div className="ptable" data-testid="patient-table">
      <table>
        <thead>
          <tr>
            <th scope="col">Person</th>
            <th scope="col">Awake</th>
            <th scope="col">Breathing</th>
            <th scope="col">Bleeding</th>
            <th scope="col">
              <span className="sr-only">Priority</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {summary.patients.map((p) => (
            <tr key={p.id} className={`pr pr-${p.severity}`}>
              <th scope="row">
                {p.label}
                {p.who && <small>{p.who}</small>}
              </th>
              <VitalCell kind="conscious" value={p.conscious} />
              <VitalCell kind="breathing" value={p.breathing} />
              <VitalCell kind="bleeding" value={p.bleeding} />
              <td>
                <span className={`psev psev-${p.severity}`}>{SEV_TEXT[p.severity]}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pt-foot">
        {crit > 0 && <b>{crit} critical</b>}
        {crit > 0 && unknown > 0 && ' · '}
        {unknown > 0 && <span>{unknown} not described yet: ask about them</span>}
        {summary.callerUnhurt && <span className="pt-caller">Caller says they are not hurt</span>}
        {summary.backupUnitAdvised && <span className="pt-backup">Send a second ambulance</span>}
      </p>
    </div>
  );
}
