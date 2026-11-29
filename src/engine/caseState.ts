import { extractLine } from './extractor';
import { FIELD_KEYS, type CaseFields, type FieldKey, type FieldState, type TranscriptLine, type Urgency } from './types';

export interface AuditEntry {
  at: number; // ms timestamp
  actor: 'system' | 'dispatcher';
  text: string;
}

export interface ProtocolActivation {
  id: string;
  confirmedAt: number;
  ticked: number[];
}

export interface CaseState {
  startedAt: number;
  lines: TranscriptLine[];
  fields: CaseFields;
  urgencyOverride: Urgency | null;
  activeProtocol: ProtocolActivation | null;
  rejectedProtocols: string[];
  audit: AuditEntry[];
}

export type CaseAction =
  | { type: 'ADD_LINE'; line: TranscriptLine }
  | { type: 'CONFIRM_FIELD'; field: FieldKey; value?: string }
  | { type: 'SET_FIELD'; field: FieldKey; value: string }
  | { type: 'CLEAR_FIELD'; field: FieldKey }
  | { type: 'OVERRIDE_URGENCY'; level: Urgency | null }
  | { type: 'CONFIRM_PROTOCOL'; id: string }
  | { type: 'REJECT_PROTOCOL'; id: string }
  | { type: 'TICK_STEP'; index: number }
  | { type: 'RESET' };

const emptyField = (): FieldState => ({
  value: null,
  status: 'unknown',
  confirmedByDispatcher: false,
  evidence: [],
  candidates: [],
});

export function initialCase(now = Date.now()): CaseState {
  const fields = Object.fromEntries(FIELD_KEYS.map((k) => [k, emptyField()])) as CaseFields;
  return { startedAt: now, lines: [], fields, urgencyOverride: null, activeProtocol: null, rejectedProtocols: [], audit: [] };
}

function log(state: CaseState, actor: AuditEntry['actor'], text: string): AuditEntry[] {
  return [...state.audit, { at: Date.now(), actor, text }];
}

const INCIDENT_SEVERITY = ['choking', 'cardiac', 'labour', 'burn', 'accident', 'fall', 'other'];

/** Merge a new piece of evidence into a field. Never silently overwrites a different value. */
function mergeEvidence(field: FieldState, key: FieldKey, value: string, certainty: 'heard' | 'guess', lineId: string, snippet: string): { next: FieldState; note: string | null } {
  const evidence = [...field.evidence, { lineId, value, snippet, certainty }];

  if (key === 'location') {
    // Location details accumulate; they are always a guess until the dispatcher confirms.
    const parts = new Set([...(field.value ? field.value.split(' · ') : []), ...value.split(' · ')]);
    const merged = [...parts].join(' · ');
    const status = field.confirmedByDispatcher ? field.status : 'guess';
    return { next: { ...field, value: field.confirmedByDispatcher ? field.value : merged, status, evidence, candidates: field.confirmedByDispatcher && merged !== field.value ? [merged] : field.candidates }, note: `location clue: "${value}"` };
  }

  if (key === 'incident' && field.value && field.value !== value && certainty === 'heard' && !field.confirmedByDispatcher) {
    // Several things can be true at once (chest pain, then a fall). Keep the most severe as primary.
    const top = INCIDENT_SEVERITY.indexOf(value) < INCIDENT_SEVERITY.indexOf(field.value) ? value : field.value;
    return { next: { ...field, value: top, status: 'heard', evidence }, note: `incident also reported: ${value} (primary: ${top})` };
  }

  if (key === 'bleeding' && field.value && ['yes', 'heavy'].includes(field.value) && ['yes', 'heavy'].includes(value) && !field.confirmedByDispatcher) {
    // "bleeding" and "heavy bleeding" agree; keep the stronger one, no conflict.
    const top = field.value === 'heavy' || value === 'heavy' ? 'heavy' : 'yes';
    const status = certainty === 'heard' ? 'heard' : field.status;
    return { next: { ...field, value: top, status, evidence }, note: top !== field.value ? `bleeding = ${top}` : null };
  }

  if (field.value === null || field.status === 'unknown') {
    return { next: { ...field, value, status: certainty, evidence }, note: `${key} = ${value} (${certainty})` };
  }
  if (field.value === value) {
    // Same value again: a guess heard clearly becomes heard.
    const status = field.status === 'guess' && certainty === 'heard' ? 'heard' : field.status;
    return { next: { ...field, status, evidence }, note: null };
  }
  if (!field.confirmedByDispatcher && field.status === 'guess' && certainty === 'heard') {
    // A clear statement replaces a weak guess (both kept in evidence).
    return { next: { ...field, value, status: 'heard', evidence }, note: `${key} = ${value} (replaces guess ${field.value})` };
  }
  if (key === 'patients' && certainty === 'guess' && field.status === 'guess' && Number(value) > Number(field.value)) {
    // "one more friend was with me": a higher head-count guess raises the guess (never confirms it).
    return { next: { ...field, value, evidence }, note: `patients may be ${value} (guess)` };
  }
  if (certainty === 'guess') {
    return { next: { ...field, evidence }, note: null };
  }
  // Two clear but different statements: flag conflict, keep both, dispatcher decides.
  const candidates = [...new Set([...(field.candidates.length ? field.candidates : [field.value]), value])];
  return {
    next: { ...field, status: 'conflict', confirmedByDispatcher: false, candidates, evidence },
    note: `CONFLICT on ${key}: ${candidates.join(' vs ')}`,
  };
}

export function caseReducer(state: CaseState, action: CaseAction): CaseState {
  switch (action.type) {
    case 'ADD_LINE': {
      const lines = [...state.lines, action.line];
      let fields = state.fields;
      let audit = state.audit;
      for (const ex of extractLine(action.line)) {
        const { next, note } = mergeEvidence(fields[ex.field], ex.field, ex.value, ex.certainty, action.line.id, ex.snippet);
        fields = { ...fields, [ex.field]: next };
        if (note) audit = [...audit, { at: Date.now(), actor: 'system', text: note }];
      }
      return { ...state, lines, fields, audit };
    }
    case 'CONFIRM_FIELD': {
      const f = state.fields[action.field];
      const value = action.value ?? f.value;
      if (value === null) return state;
      return {
        ...state,
        fields: { ...state.fields, [action.field]: { ...f, value, status: 'heard', confirmedByDispatcher: true, candidates: [] } },
        audit: log(state, 'dispatcher', `confirmed ${action.field} = ${value}`),
      };
    }
    case 'SET_FIELD': {
      const f = state.fields[action.field];
      return {
        ...state,
        fields: { ...state.fields, [action.field]: { ...f, value: action.value, status: 'heard', confirmedByDispatcher: true, candidates: [] } },
        audit: log(state, 'dispatcher', `set ${action.field} = ${action.value}`),
      };
    }
    case 'CLEAR_FIELD':
      return {
        ...state,
        fields: { ...state.fields, [action.field]: { ...emptyField(), evidence: state.fields[action.field].evidence } },
        audit: log(state, 'dispatcher', `cleared ${action.field} (marked wrong)`),
      };
    case 'OVERRIDE_URGENCY':
      return { ...state, urgencyOverride: action.level, audit: log(state, 'dispatcher', action.level ? `urgency overridden to ${action.level}` : 'urgency override removed') };
    case 'CONFIRM_PROTOCOL':
      return { ...state, activeProtocol: { id: action.id, confirmedAt: Date.now(), ticked: [] }, audit: log(state, 'dispatcher', `confirmed protocol card "${action.id}" – reading to caller`) };
    case 'REJECT_PROTOCOL':
      return {
        ...state,
        rejectedProtocols: [...state.rejectedProtocols, action.id],
        activeProtocol: state.activeProtocol?.id === action.id ? null : state.activeProtocol,
        audit: log(state, 'dispatcher', `rejected protocol card "${action.id}"`),
      };
    case 'TICK_STEP': {
      const p = state.activeProtocol;
      if (!p || p.ticked.includes(action.index)) return state;
      return { ...state, activeProtocol: { ...p, ticked: [...p.ticked, action.index] }, audit: log(state, 'dispatcher', `step ${action.index + 1} of "${p.id}" done`) };
    }
    case 'RESET':
      return initialCase();
  }
}

/** A fact can drive urgency/protocols only if it is clearly heard or dispatcher-confirmed. */
export function usable(f: FieldState): string | null {
  if (f.status === 'conflict' || f.status === 'unknown' || f.value === null) return null;
  if (f.confirmedByDispatcher || f.status === 'heard') return f.value;
  return null;
}
