export type Lang = 'hi' | 'gu' | 'en' | 'mix';
export type Speaker = 'caller' | 'dispatcher';

export interface TranscriptLine {
  id: string;
  t: number; // seconds since call start
  speaker: Speaker;
  text: string;
  lang: Lang;
  confidence: number; // 0..1 from speech recogniser (demo: scripted)
  engine?: string; // which speech engine produced this text
  channel?: 'caller' | 'dispatcher';
  interim?: boolean;
  latencyMs?: number;
  utteranceId?: string;
}

export type FieldKey =
  | 'incident'
  | 'patients'
  | 'conscious'
  | 'breathing'
  | 'bleeding'
  | 'location'
  | 'callback';

/**
 * heard     – caller said it clearly (green)
 * guess     – inferred or low certainty, must be checked (yellow)
 * conflict  – two different statements, dispatcher must decide (yellow + warning)
 * unknown   – not said yet (grey)
 * Dispatcher confirmation is tracked separately and always wins.
 */
export type FieldStatus = 'heard' | 'guess' | 'conflict' | 'unknown';

export type EvidenceSource = 'caller_reported' | 'ai_extracted' | 'dispatcher_confirmed';

export interface Evidence {
  lineId: string;
  value: string;
  snippet: string;
  certainty: 'heard' | 'guess';
  t?: number;
  source?: EvidenceSource;
  interim?: boolean;
  utteranceId?: string;
  selfCallerStatus?: boolean;
}

export interface FieldState {
  value: string | null;
  status: FieldStatus;
  confirmedByDispatcher: boolean;
  evidence: Evidence[];
  candidates: string[]; // values in conflict
}

export type CaseFields = Record<FieldKey, FieldState>;

export interface FieldCorrection {
  field: FieldKey | 'landmark';
  from: string | null;
  to: string | null;
  reason: 'caller_self_correction' | 'caller_uncertainty' | 'dispatcher_override';
  lineId: string;
  t: number;
  snippet: string;
}

export interface SymptomRecord {
  label: string;
  certainty: 'heard' | 'guess';
  lineId: string;
  t: number;
  snippet: string;
}

export interface PatientDetails {
  relation: string | null;
  ageGroup: string | null;
  gender: string | null;
  summary: string | null;
  evidence: Evidence[];
}

export interface ContradictionRecord {
  field: FieldKey;
  candidates: string[];
  lineIds: string[];
}

export interface PipelineStageTrace {
  traceId: string;
  utteranceId: string;
  sourceType: 'live_microphone' | 'prerecorded_audio' | 'simulated_text';
  t_micCaptureMs: number | null;
  t_chunkCreatedMs: number | null;
  t_wsSentMs: number | null;
  t_serverReceivedMs: number | null;
  t_asrSentMs: number | null;
  t_firstInterimMs: number | null;
  t_finalTranscriptMs: number | null;
  t_extractedMs: number | null;
  t_validatedMs: number | null;
  t_cardRenderedMs: number | null;
}

export interface StreamingTelemetry {
  provider: string;
  connectionState: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'fallback' | 'error';
  chunkMs: number;
  firstInterimMs: number | null;
  firstFinalMs: number | null;
  firstFieldMs: number | null;
  speechEndToCardMs: number[];
  droppedFrames: number;
  reconnects: number;
  traces?: PipelineStageTrace[];
}

export interface Extraction {
  field: FieldKey;
  value: string;
  certainty: 'heard' | 'guess';
  snippet: string;
  correctionOf?: string;
  uncertaintyReset?: boolean;
  replaceLocation?: boolean;
  landmark?: string;
  symptom?: string;
  /** True when a vital clause strictly described the caller themselves ("I am conscious") rather than another victim. */
  selfCallerStatus?: boolean;
  /** True when multiple victims were described and the worst-victim state won for primary triage. */
  multiVictimWorst?: boolean;
  /** True when patient count is a lower-bound inferred from multi-person vital clauses rather than an explicit headcount phrase. */
  inferredPatientFloor?: boolean;
  patientDetail?: {
    relation?: string;
    ageGroup?: string;
    gender?: string;
  };
}

export type Urgency = 'ASSESSING' | 'CRITICAL' | 'SERIOUS' | 'STABLE';

export interface UrgencyResult {
  level: Urgency;
  reasons: string[];
}

export interface ProtocolCard {
  id: string;
  title: Record<'en' | 'hi' | 'gu', string>;
  requiredTriggers: Partial<Record<FieldKey, string[]>>;
  priority: number;
  steps: Record<'en' | 'hi' | 'gu', string[]>;
  doNot: Record<'en' | 'hi' | 'gu', string[]>;
  source: string;
  tag: string;
  reviewStatus: string;
  /** Question to ask the caller after the steps, to catch a change (NOT a medical instruction). */
  recheck?: Record<'en' | 'hi' | 'gu', string>;
}

export const FIELD_KEYS: FieldKey[] = [
  'incident',
  'patients',
  'conscious',
  'breathing',
  'bleeding',
  'location',
  'callback',
];

export const UNCLEAR_CONFIDENCE = 0.6;

export type DictionaryCategory = 'area' | 'landmark' | 'hospital' | 'term';

export interface DictionaryEntry {
  id: string;
  heard: string;
  canonical: string;
  category: DictionaryCategory;
  addedAt: number;
  usageCount: number;
  source: 'dispatcher_edit' | 'manual';
}

export interface EditFeedbackSuggestion {
  id: string;
  field: FieldKey;
  heard: string;
  canonical: string;
  category: DictionaryCategory;
  editDistance: number;
  divergenceScore: number;
  snippet: string;
  createdAt: number;
  status: 'pending' | 'approved' | 'dismissed';
}

export interface ZeroEditStats {
  totalConfirmed: number;
  zeroEditConfirmed: number;
  editedConfirmed: number;
  zeroEditRatePct: number | null;
  meanDivergence: number | null;
}
