import { extractLine, extractStableSegment } from './extractor';
import { computeZeroEditStats, extractCorrectionCandidate } from './districtDictionary';
import { validateExtractionPatch, type ExtractionPatchItem } from './validator';
import {
  FIELD_KEYS,
  type CaseFields,
  type ContradictionRecord,
  type EditFeedbackSuggestion,
  type Evidence,
  type EvidenceSource,
  type FieldCorrection,
  type FieldKey,
  type FieldState,
  type Lang,
  type PatientDetails,
  type Speaker,
  type SymptomRecord,
  type TranscriptLine,
  type Urgency,
  type ZeroEditStats,
} from './types';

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
  landmark: FieldState;
  patientDetails: PatientDetails;
  symptoms: SymptomRecord[];
  corrections: FieldCorrection[];
  missingFields: FieldKey[];
  contradictions: ContradictionRecord[];
  urgencyOverride: Urgency | null;
  activeProtocol: ProtocolActivation | null;
  rejectedProtocols: string[];
  pendingSuggestions: EditFeedbackSuggestion[];
  zeroEdit: ZeroEditStats;
  zeroEditConfirmed: number;
  editedConfirmed: number;
  divergenceScores: number[];
  audit: AuditEntry[];
}

export type CaseAction =
  | { type: 'ADD_LINE'; line: TranscriptLine }
  | {
      type: 'APPLY_INTERIM_SEGMENT';
      segmentId: string;
      utteranceId?: string;
      text: string;
      t: number;
      speaker: Speaker;
      lang: Lang;
      confidence: number;
    }
  | { type: 'APPLY_LLM_PATCH'; items: Partial<ExtractionPatchItem>[] }
  | { type: 'CONFIRM_FIELD'; field: FieldKey; value?: string }
  | { type: 'SET_FIELD'; field: FieldKey; value: string; origin?: 'manual_edit' | 'handoff_sync' }
  | { type: 'CLEAR_FIELD'; field: FieldKey }
  | { type: 'APPROVE_SUGGESTION'; id: string }
  | { type: 'DISMISS_SUGGESTION'; id: string }
  | { type: 'OVERRIDE_URGENCY'; level: Urgency | null }
  | { type: 'CONFIRM_PROTOCOL'; id: string }
  | { type: 'REJECT_PROTOCOL'; id: string }
  | { type: 'TICK_STEP'; index: number }
  | { type: 'AUDIT'; actor: AuditEntry['actor']; text: string; at?: number }
  | { type: 'RESET' };

const emptyField = (): FieldState => ({
  value: null,
  status: 'unknown',
  confirmedByDispatcher: false,
  evidence: [],
  candidates: [],
});

const emptyPatientDetails = (): PatientDetails => ({
  relation: null,
  ageGroup: null,
  gender: null,
  summary: null,
  evidence: [],
});

function computeMissing(fields: CaseFields): FieldKey[] {
  return FIELD_KEYS.filter((k) => fields[k].status === 'unknown' || fields[k].value === null);
}

function computeContradictions(fields: CaseFields): ContradictionRecord[] {
  return FIELD_KEYS.filter((k) => fields[k].status === 'conflict').map((k) => ({
    field: k,
    candidates: fields[k].candidates,
    lineIds: [...new Set(fields[k].evidence.map((e) => e.lineId))],
  }));
}

export function initialCase(now = Date.now()): CaseState {
  const fields = Object.fromEntries(FIELD_KEYS.map((k) => [k, emptyField()])) as CaseFields;
  return {
    startedAt: now,
    lines: [],
    fields,
    landmark: emptyField(),
    patientDetails: emptyPatientDetails(),
    symptoms: [],
    corrections: [],
    missingFields: [...FIELD_KEYS],
    contradictions: [],
    urgencyOverride: null,
    activeProtocol: null,
    rejectedProtocols: [],
    pendingSuggestions: [],
    zeroEdit: computeZeroEditStats(0, 0, []),
    zeroEditConfirmed: 0,
    editedConfirmed: 0,
    divergenceScores: [],
    audit: [],
  };
}

function log(state: CaseState, actor: AuditEntry['actor'], text: string): AuditEntry[] {
  return [...state.audit, { at: Date.now(), actor, text }];
}

const INCIDENT_SEVERITY = ['choking', 'cardiac', 'labour', 'burn', 'accident', 'fall', 'other'];

/**
 * Rebuilds a FieldState from remaining evidence after stripping provisional interim evidence
 * belonging to a revised or finalized utteranceId (AUD-01 fix).
 */
function rebuildFieldWithoutUtteranceInterim(field: FieldState, key: FieldKey, utteranceId: string): FieldState {
  const hadMatch = field.evidence.some((e) => e.interim && e.utteranceId === utteranceId);
  if (!hadMatch) return field;
  const remaining = field.evidence.filter((e) => !(e.interim && e.utteranceId === utteranceId));

  if (field.confirmedByDispatcher) {
    const remainingVals = [...new Set(remaining.map((e) => e.value))].filter((v) => v !== field.value && v !== 'unknown');
    return {
      ...field,
      evidence: remaining,
      candidates: field.candidates.filter((c) => remainingVals.includes(c)),
    };
  }

  if (remaining.length === 0) {
    return emptyField();
  }

  // Re-fold remaining evidence deterministically
  let rebuilt = emptyField();
  for (const ev of remaining) {
    const item: ExtractionPatchItem = {
      field: key,
      value: ev.value,
      certainty: ev.certainty,
      snippet: ev.snippet,
      lineId: ev.lineId,
      t: ev.t,
    };
    rebuilt = mergeEvidence(rebuilt, key, item, Boolean(ev.interim), ev.utteranceId).next;
  }
  return rebuilt;
}

function reconcileUtteranceInterims(fields: CaseFields, utteranceId?: string): CaseFields {
  if (!utteranceId) return fields;
  const next = { ...fields };
  for (const k of FIELD_KEYS) {
    next[k] = rebuildFieldWithoutUtteranceInterim(fields[k], k, utteranceId);
  }
  return next;
}

/**
 * Merge a new piece of evidence into a field.
 * AUD-01: interim segments are ALWAYS capped to 'guess' certainty (never usable/heard).
 * AUD-06: dispatcher-confirmed fields are NEVER overwritten or stripped of confirmation.
 */
function mergeEvidence(
  field: FieldState,
  key: FieldKey,
  item: ExtractionPatchItem,
  interim: boolean,
  utteranceId?: string,
): { next: FieldState; note: string | null; correction: FieldCorrection | null } {
  const source: EvidenceSource = 'ai_extracted';
  // Cross-line correction ("sorry, teen log hain"): correct the value the field holds now, if it differs.
  if (item.correctionOf === '__previous__') {
    item = field.value && field.value !== item.value ? { ...item, correctionOf: field.value } : { ...item, correctionOf: undefined };
  }
  // AUD-01: interim ASR hypotheses can never assert 'heard' medical status
  const effectiveCertainty: 'heard' | 'guess' = interim ? 'guess' : item.certainty;

  const evEntry: Evidence = {
    lineId: item.lineId,
    value: item.value,
    snippet: item.snippet,
    certainty: effectiveCertainty,
    t: item.t,
    source,
    interim,
    utteranceId,
    selfCallerStatus: item.selfCallerStatus,
  };
  const evidence = [...field.evidence, evEntry];

  // 1. Epistemic uncertainty retraction: caller said X then "nahi, mujhe pata nahi chal raha".
  if (item.uncertaintyReset) {
    const prev = field.value;
    if (field.confirmedByDispatcher) {
      return {
        next: { ...field, evidence },
        note: `${key} uncertainty noted by caller, dispatcher confirmation (${prev}) preserved`,
        correction: {
          field: key,
          from: prev,
          to: 'unknown',
          reason: 'caller_uncertainty',
          lineId: item.lineId,
          t: item.t ?? 0,
          snippet: item.snippet,
        },
      };
    }
    return {
      next: { ...field, value: null, status: 'unknown', confirmedByDispatcher: false, candidates: [], evidence },
      note: `${key} set to UNKNOWN (caller uncertain) — requires dispatcher verification`,
      correction: {
        field: key,
        from: prev,
        to: null,
        reason: 'caller_uncertainty',
        lineId: item.lineId,
        t: item.t ?? 0,
        snippet: item.snippet,
      },
    };
  }

  // 2. Explicit location self-correction ("Hum Maninagar mein hain... sorry, actually Isanpur mein hain")
  if (key === 'location' && item.replaceLocation) {
    const prev = item.correctionOf ?? field.value;
    const correction: FieldCorrection = {
      field: 'location',
      from: prev,
      to: item.value,
      reason: 'caller_self_correction',
      lineId: item.lineId,
      t: item.t ?? 0,
      snippet: item.snippet,
    };
    if (field.confirmedByDispatcher) {
      const candidates = [...new Set([...field.candidates, item.value])].filter((c) => c !== field.value);
      return {
        next: { ...field, evidence, candidates },
        note: `ALERT: caller corrected location to "${item.value}" (dispatcher-confirmed "${field.value}" preserved — review)`,
        correction,
      };
    }
    return {
      next: { ...field, value: item.value, status: 'guess', evidence, candidates: [] },
      note: prev ? `location corrected: "${prev}" -> "${item.value}" (guess)` : `location updated: "${item.value}" (guess)`,
      correction,
    };
  }

  // 3. Explicit non-location self-correction ("do log... sorry, teen log hain")
  if (item.correctionOf) {
    const correction: FieldCorrection = {
      field: key,
      from: item.correctionOf,
      to: item.value,
      reason: 'caller_self_correction',
      lineId: item.lineId,
      t: item.t ?? 0,
      snippet: item.snippet,
    };
    if (field.confirmedByDispatcher) {
      const candidates = [...new Set([...field.candidates, item.value])].filter((c) => c !== field.value);
      return {
        next: { ...field, evidence, candidates },
        note: `ALERT: caller corrected ${key} to ${item.value} (dispatcher-confirmed '${field.value}' preserved — review)`,
        correction,
      };
    }
    return {
      next: { ...field, value: item.value, status: effectiveCertainty, evidence, candidates: [] },
      note: `${key} self-corrected: ${item.correctionOf} -> ${item.value}`,
      correction,
    };
  }

  // AUD-06: Protect ALL dispatcher-confirmed fields against silent overwrite or conflict downgrade
  if (field.confirmedByDispatcher) {
    // Any differing caller value (even a live/unsure one) is kept as a candidate so the escalation watch can
    // ask the dispatcher to re-check. The confirmed value itself never changes. Interim candidates are
    // removed again if the utterance is revised (rebuildFieldWithoutUtteranceInterim).
    if (field.value !== item.value) {
      const candidates = [...new Set([...field.candidates, item.value])].filter((c) => c !== field.value);
      return {
        next: { ...field, evidence, candidates },
        note:
          effectiveCertainty === 'heard'
            ? `ALERT: caller later reported ${key} = ${item.value} (dispatcher-confirmed '${field.value}' preserved — review)`
            : `caller may have said ${key} = ${item.value} (unsure/live; dispatcher-confirmed '${field.value}' preserved — re-check)`,
        correction: null,
      };
    }
    return { next: { ...field, evidence }, note: null, correction: null };
  }

  if (key === 'location') {
    const parts = new Set([...(field.value ? field.value.split(' · ') : []), ...item.value.split(' · ')]);
    const merged = [...parts].join(' · ');
    return {
      next: {
        ...field,
        value: merged,
        status: 'guess',
        evidence,
        candidates: field.candidates,
      },
      note: `location clue: "${item.value}"${interim ? ' (interim)' : ''}`,
      correction: null,
    };
  }

  if (key === 'incident' && field.value && field.value !== item.value && effectiveCertainty === 'heard') {
    const top = INCIDENT_SEVERITY.indexOf(item.value) < INCIDENT_SEVERITY.indexOf(field.value) ? item.value : field.value;
    return {
      next: { ...field, value: top, status: 'heard', evidence },
      note: `incident also reported: ${item.value} (primary: ${top})`,
      correction: null,
    };
  }

  if (
    key === 'bleeding' &&
    field.value &&
    ['yes', 'heavy'].includes(field.value) &&
    ['yes', 'heavy'].includes(item.value)
  ) {
    const top = field.value === 'heavy' || item.value === 'heavy' ? 'heavy' : 'yes';
    const status = effectiveCertainty === 'heard' ? 'heard' : field.status;
    return {
      next: { ...field, value: top, status, evidence },
      note: top !== field.value ? `bleeding = ${top}` : null,
      correction: null,
    };
  }

  if (field.value === null || field.status === 'unknown') {
    return {
      next: { ...field, value: item.value, status: effectiveCertainty, evidence },
      note: `${key} = ${item.value} (${effectiveCertainty}${interim ? ', interim' : ''})`,
      correction: null,
    };
  }
  if (field.value === item.value) {
    const status = field.status === 'guess' && effectiveCertainty === 'heard' ? 'heard' : field.status;
    return { next: { ...field, status, evidence }, note: null, correction: null };
  }
  if (field.status === 'guess' && effectiveCertainty === 'heard') {
    return {
      next: { ...field, value: item.value, status: 'heard', evidence },
      note: `${key} = ${item.value} (replaces guess ${field.value})`,
      correction: null,
    };
  }
  if (key === 'patients' && item.inferredPatientFloor && field.value !== null) {
    const curN = Number(field.value) || 0;
    const nextN = Number(item.value) || 0;
    if (nextN <= curN) {
      return { next: { ...field, evidence }, note: null, correction: null };
    }
    return {
      next: { ...field, value: item.value, status: effectiveCertainty === 'heard' ? 'heard' : field.status, evidence },
      note: `patients updated to at least ${item.value}`,
      correction: null,
    };
  }
  if (key === 'patients' && effectiveCertainty === 'guess' && field.status === 'guess' && Number(item.value) > Number(field.value)) {
    return { next: { ...field, value: item.value, evidence }, note: `patients may be ${item.value} (guess)`, correction: null };
  }
  if (effectiveCertainty === 'guess') {
    return { next: { ...field, evidence }, note: null, correction: null };
  }
  // Multi-victim guard across turns: a caller reporting their OWN status ("I am conscious") must not mask or conflict
  // with a critical victim's status ("my father is not conscious"), regardless of utterance order.
  const vitalRank: Partial<Record<FieldKey, string[]>> = {
    conscious: ['no', 'yes'],
    breathing: ['no', 'difficult', 'yes'],
    bleeding: ['heavy', 'yes', 'no'],
  };
  const rank = vitalRank[key];
  if (rank) {
    const curRank = rank.indexOf(field.value);
    const newRank = rank.indexOf(item.value);
    if (item.selfCallerStatus && curRank >= 0 && newRank > curRank) {
      return {
        next: { ...field, evidence },
        note: `caller reported self (${key} = ${item.value}); critical victim status (${field.value}) preserved`,
        correction: null,
      };
    }
    const onlySelfBefore = field.evidence.length > 0 && field.evidence.every((e) => e.selfCallerStatus);
    if (onlySelfBefore && !item.selfCallerStatus && curRank >= 0 && newRank >= 0 && newRank < curRank) {
      return {
        next: { ...field, value: item.value, status: 'heard', evidence, candidates: [] },
        note: `${key} = ${item.value} (critical victim overrides caller self-status)`,
        correction: null,
      };
    }
  }
  // Two clear but different finalized statements: flag conflict, keep both, dispatcher decides.
  const candidates = [...new Set([...(field.candidates.length ? field.candidates : [field.value]), item.value])];
  return {
    next: { ...field, status: 'conflict', confirmedByDispatcher: false, candidates, evidence },
    note: `CONFLICT on ${key}: ${candidates.join(' vs ')}`,
    correction: null,
  };
}

function applyExtractions(
  state: CaseState,
  items: Partial<ExtractionPatchItem>[],
  interim: boolean,
  utteranceId?: string,
  baseFields?: CaseFields,
  requireTranscriptGrounding = false,
): Pick<CaseState, 'fields' | 'landmark' | 'patientDetails' | 'symptoms' | 'corrections' | 'audit'> {
  let fields = baseFields ?? state.fields;
  let landmark = state.landmark;
  let patientDetails = state.patientDetails;
  let symptoms = state.symptoms;
  let corrections = state.corrections;
  let audit = state.audit;

  const validated = validateExtractionPatch(
    items,
    fields,
    requireTranscriptGrounding ? { transcriptLines: state.lines, requireTranscriptGrounding: true } : undefined,
  );

  for (const ex of validated.accepted) {
    const { next, note, correction } = mergeEvidence(fields[ex.field], ex.field, ex, interim, utteranceId);
    fields = { ...fields, [ex.field]: next };
    if (note) audit = [...audit, { at: Date.now(), actor: 'system', text: note }];
    if (correction) corrections = [...corrections, correction];

    if (ex.landmark) {
      const lmParts = mergeLandmarkParts([...(landmark.value ? landmark.value.split(' · ') : []), ...ex.landmark.split(' · ')]);
      const nextLandmarkVal = ex.replaceLocation ? ex.landmark : lmParts.join(' · ');
      landmark = {
        ...landmark,
        value: landmark.confirmedByDispatcher ? landmark.value : nextLandmarkVal,
        status: landmark.confirmedByDispatcher ? landmark.status : 'guess',
        evidence: [
          ...landmark.evidence,
          { lineId: ex.lineId, value: ex.landmark, snippet: ex.snippet, certainty: 'guess', t: ex.t, source: 'ai_extracted', interim, utteranceId },
        ],
      };
    }

    if (ex.symptom && !symptoms.some((s) => s.label === ex.symptom && s.lineId === ex.lineId)) {
      symptoms = [
        ...symptoms,
        { label: ex.symptom, certainty: interim ? 'guess' : ex.certainty, lineId: ex.lineId, t: ex.t ?? 0, snippet: ex.snippet },
      ];
    }

    if (ex.patientDetail) {
      const relation = ex.patientDetail.relation ?? patientDetails.relation;
      const ageGroup = ex.patientDetail.ageGroup ?? patientDetails.ageGroup;
      const gender = ex.patientDetail.gender ?? patientDetails.gender;
      const parts = [relation, ageGroup, gender].filter(Boolean);
      patientDetails = {
        relation,
        ageGroup,
        gender,
        summary: parts.length ? parts.join(', ') : null,
        evidence: [
          ...patientDetails.evidence,
          {
            lineId: ex.lineId,
            value: parts.join(', '),
            snippet: ex.snippet,
            certainty: interim ? 'guess' : ex.certainty,
            t: ex.t,
            source: 'ai_extracted',
            interim,
            utteranceId,
          },
        ],
      };
    }
  }

  return { fields, landmark, patientDetails, symptoms, corrections, audit };
}

/** Interim speech adds "petrol pump ke", the final line "petrol pump ke peeche": keep only the fuller part. */
export function mergeLandmarkParts(parts: string[]): string[] {
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  const uniq = [...new Map(parts.filter((x) => x.trim()).map((x) => [norm(x), x.trim()])).values()];
  return uniq.filter((x) => !uniq.some((y) => y !== x && norm(y).length > norm(x).length && norm(y).includes(norm(x))));
}

export function caseReducer(state: CaseState, action: CaseAction): CaseState {
  switch (action.type) {
    case 'ADD_LINE': {
      const lines = [...state.lines, action.line];
      const uid = action.line.utteranceId;
      const baseFields = reconcileUtteranceInterims(state.fields, uid);
      const extracted = extractLine(action.line).map((ex) => ({
        ...ex,
        lineId: action.line.id,
        t: action.line.t,
      }));
      const merged = applyExtractions(state, extracted, false, uid, baseFields);
      return {
        ...state,
        lines,
        ...merged,
        missingFields: computeMissing(merged.fields),
        contradictions: computeContradictions(merged.fields),
      };
    }
    case 'APPLY_INTERIM_SEGMENT': {
      const uid = action.utteranceId ?? action.segmentId.replace(/-interim$/, '');
      const baseFields = reconcileUtteranceInterims(state.fields, uid);
      const extracted = extractStableSegment(action.text, {
        id: action.segmentId,
        t: action.t,
        speaker: action.speaker,
        lang: action.lang,
        confidence: action.confidence,
      }).map((ex) => ({
        ...ex,
        certainty: 'guess' as const, // AUD-01: interim never emits 'heard'
        lineId: action.segmentId,
        t: action.t,
      }));
      if (!extracted.length) {
        return {
          ...state,
          fields: baseFields,
          missingFields: computeMissing(baseFields),
          contradictions: computeContradictions(baseFields),
        };
      }
      const merged = applyExtractions(state, extracted, true, uid, baseFields);
      return {
        ...state,
        ...merged,
        missingFields: computeMissing(merged.fields),
        contradictions: computeContradictions(merged.fields),
      };
    }
    case 'APPLY_LLM_PATCH': {
      if (!action.items.length) return state;
      const merged = applyExtractions(state, action.items, false, undefined, undefined, true);
      return {
        ...state,
        ...merged,
        missingFields: computeMissing(merged.fields),
        contradictions: computeContradictions(merged.fields),
      };
    }
    case 'AUDIT':
      return { ...state, audit: [...state.audit, { at: action.at ?? Date.now(), actor: action.actor, text: action.text }] };
    case 'CONFIRM_FIELD': {
      const f = state.fields[action.field];
      const value = action.value ?? f.value;
      if (value === null) return state;
      const wasAlreadyConfirmed = f.confirmedByDispatcher && f.value === value;
      const nextZeroEditConfirmed = wasAlreadyConfirmed ? state.zeroEditConfirmed : state.zeroEditConfirmed + 1;
      const nextFields: CaseFields = {
        ...state.fields,
        [action.field]: {
          ...f,
          value,
          status: 'heard',
          confirmedByDispatcher: true,
          candidates: [],
          evidence: f.evidence.length
            ? f.evidence
            : [{ lineId: 'dispatcher', value, snippet: `Confirmed: ${value}`, certainty: 'heard', source: 'dispatcher_confirmed' }],
        },
      };
      return {
        ...state,
        fields: nextFields,
        zeroEditConfirmed: nextZeroEditConfirmed,
        zeroEdit: computeZeroEditStats(nextZeroEditConfirmed, state.editedConfirmed, state.divergenceScores),
        missingFields: computeMissing(nextFields),
        contradictions: computeContradictions(nextFields),
        audit: log(state, 'dispatcher', `confirmed ${action.field} = ${value}`),
      };
    }
    case 'SET_FIELD': {
      const f = state.fields[action.field];
      const isHandoffSync = action.origin === 'handoff_sync';
      const lastSnippet =
        f.evidence[f.evidence.length - 1]?.snippet ??
        [...state.lines].reverse().find((l) => l.speaker === 'caller')?.text ??
        null;
      const candidate =
        !isHandoffSync && f.value !== action.value
          ? extractCorrectionCandidate(action.field, f.value, lastSnippet, action.value)
          : null;
      const alreadySuggested = candidate
        ? state.pendingSuggestions.some((s) => s.id === candidate.id && s.status !== 'dismissed')
        : false;
      const nextPending =
        candidate && !alreadySuggested ? [...state.pendingSuggestions, candidate] : state.pendingSuggestions;
      const wasAlreadyConfirmed = f.confirmedByDispatcher && f.value === action.value;
      const nextZeroEditConfirmed =
        isHandoffSync && !wasAlreadyConfirmed ? state.zeroEditConfirmed + 1 : state.zeroEditConfirmed;
      const nextEditedConfirmed =
        !isHandoffSync && f.value !== action.value ? state.editedConfirmed + 1 : state.editedConfirmed;
      const nextDivScores = candidate ? [...state.divergenceScores, candidate.divergenceScore] : state.divergenceScores;

      const nextFields: CaseFields = {
        ...state.fields,
        [action.field]: {
          ...f,
          value: action.value,
          status: 'heard',
          confirmedByDispatcher: true,
          candidates: [],
          evidence: [
            ...f.evidence,
            { lineId: 'dispatcher', value: action.value, snippet: `Dispatcher entry: ${action.value}`, certainty: 'heard', source: 'dispatcher_confirmed' },
          ],
        },
      };
      const nextCorrections =
        f.value && f.value !== action.value
          ? [
              ...state.corrections,
              {
                field: action.field,
                from: f.value,
                to: action.value,
                reason: 'dispatcher_override' as const,
                lineId: 'dispatcher',
                t: state.lines.length ? state.lines[state.lines.length - 1].t : 0,
                snippet: `Dispatcher set ${action.field} = ${action.value}`,
              },
            ]
          : state.corrections;
      return {
        ...state,
        fields: nextFields,
        corrections: nextCorrections,
        pendingSuggestions: nextPending,
        zeroEditConfirmed: nextZeroEditConfirmed,
        editedConfirmed: nextEditedConfirmed,
        divergenceScores: nextDivScores,
        zeroEdit: computeZeroEditStats(nextZeroEditConfirmed, nextEditedConfirmed, nextDivScores),
        missingFields: computeMissing(nextFields),
        contradictions: computeContradictions(nextFields),
        audit: log(
          state,
          'dispatcher',
          candidate
            ? `set ${action.field} = ${action.value} (edit distance ${candidate.editDistance}, divergence ${(candidate.divergenceScore * 100).toFixed(0)}%)`
            : `set ${action.field} = ${action.value}`,
        ),
      };
    }
    case 'APPROVE_SUGGESTION': {
      const target = state.pendingSuggestions.find((s) => s.id === action.id);
      if (!target) return state;
      return {
        ...state,
        pendingSuggestions: state.pendingSuggestions.map((s) => (s.id === action.id ? { ...s, status: 'approved' } : s)),
        audit: log(state, 'dispatcher', `learned district alias: "${target.heard}" -> "${target.canonical}" (${target.category})`),
      };
    }
    case 'DISMISS_SUGGESTION':
      return {
        ...state,
        pendingSuggestions: state.pendingSuggestions.map((s) => (s.id === action.id ? { ...s, status: 'dismissed' } : s)),
      };
    case 'CLEAR_FIELD': {
      const nextFields: CaseFields = {
        ...state.fields,
        [action.field]: { ...emptyField(), evidence: state.fields[action.field].evidence },
      };
      return {
        ...state,
        fields: nextFields,
        missingFields: computeMissing(nextFields),
        contradictions: computeContradictions(nextFields),
        audit: log(state, 'dispatcher', `cleared ${action.field} (marked wrong)`),
      };
    }
    case 'OVERRIDE_URGENCY':
      return {
        ...state,
        urgencyOverride: action.level,
        audit: log(state, 'dispatcher', action.level ? `urgency overridden to ${action.level}` : 'urgency override removed'),
      };
    case 'CONFIRM_PROTOCOL':
      return {
        ...state,
        activeProtocol: { id: action.id, confirmedAt: Date.now(), ticked: [] },
        audit: log(state, 'dispatcher', `confirmed protocol card "${action.id}" – reading to caller`),
      };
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
      return {
        ...state,
        activeProtocol: { ...p, ticked: [...p.ticked, action.index] },
        audit: log(state, 'dispatcher', `step ${action.index + 1} of "${p.id}" done`),
      };
    }
    case 'RESET':
      return initialCase();
  }
}

/** A fact can drive urgency/protocols only if it is clearly heard (non-interim) or dispatcher-confirmed. */
export function usable(f: FieldState): string | null {
  if (f.status === 'conflict' || f.status === 'unknown' || f.value === null) return null;
  if (f.confirmedByDispatcher || f.status === 'heard') return f.value;
  return null;
}
