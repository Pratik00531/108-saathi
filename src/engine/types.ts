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

export interface Evidence {
  lineId: string;
  value: string;
  snippet: string;
  certainty: 'heard' | 'guess';
}

export interface FieldState {
  value: string | null;
  status: FieldStatus;
  confirmedByDispatcher: boolean;
  evidence: Evidence[];
  candidates: string[]; // values in conflict
}

export type CaseFields = Record<FieldKey, FieldState>;

export interface Extraction {
  field: FieldKey;
  value: string;
  certainty: 'heard' | 'guess';
  snippet: string;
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
