import { FIELD_KEYS, UNCLEAR_CONFIDENCE, type CaseFields, type Extraction, type FieldKey } from './types';

export interface ExtractionPatchItem extends Extraction {
  lineId: string;
  t?: number;
}

export interface ValidatedPatchResult {
  accepted: ExtractionPatchItem[];
  rejected: { item: Partial<ExtractionPatchItem>; reason: string }[];
}

export interface GroundingTranscriptLine {
  id: string;
  text: string;
  speaker?: string;
  confidence?: number;
}

export interface ValidationContext {
  transcriptLines?: readonly GroundingTranscriptLine[];
  requireTranscriptGrounding?: boolean;
}

const VALID_FIELDS = new Set<string>(FIELD_KEYS);

const ALLOWED_VALUES: Partial<Record<FieldKey, Set<string>>> = {
  incident: new Set(['accident', 'cardiac', 'choking', 'labour', 'burn', 'fall', 'poisoning', 'stroke', 'electrocution', 'drowning', 'seizure', 'other']),
  conscious: new Set(['yes', 'no']),
  breathing: new Set(['yes', 'no', 'difficult', 'unknown']),
  bleeding: new Set(['heavy', 'yes', 'no']),
};

const FORBIDDEN_MEDICAL_CLAIM = /\b(diagnos|prescrib|give\s+aspirin|dosage|mg\b|tablet|antibiotic|dispatch\s+ambulance\s+now)\b/i;

export function normalizeForGrounding(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministic schema-constrained validator for both Tier-1 rule extractions
 * and Tier-2 LLM structured output patches.
 */
export function validateExtractionPatch(
  items: Partial<ExtractionPatchItem>[],
  _currentFields?: CaseFields,
  context?: ValidationContext,
): ValidatedPatchResult {
  const accepted: ExtractionPatchItem[] = [];
  const rejected: { item: Partial<ExtractionPatchItem>; reason: string }[] = [];
  const linesById = context?.transcriptLines ? new Map(context.transcriptLines.map((l) => [l.id, l])) : null;
  const checkGrounding = Boolean(context?.requireTranscriptGrounding || context?.transcriptLines);

  for (const raw of items) {
    if (!raw || !raw.field || !raw.value || !raw.lineId || !raw.snippet?.trim()) {
      rejected.push({ item: raw ?? {}, reason: 'Missing required field, value, lineId, or evidence snippet.' });
      continue;
    }

    if (!VALID_FIELDS.has(raw.field)) {
      rejected.push({ item: raw, reason: `Unknown dispatch field "${String(raw.field)}".` });
      continue;
    }

    if (FORBIDDEN_MEDICAL_CLAIM.test(raw.value) || FORBIDDEN_MEDICAL_CLAIM.test(raw.snippet)) {
      rejected.push({ item: raw, reason: 'Blocked medical diagnosis or prescriptive claim.' });
      continue;
    }

    if (checkGrounding) {
      const line = linesById?.get(raw.lineId);
      if (!line) {
        rejected.push({ item: raw, reason: `Referenced transcript line "${raw.lineId}" does not exist.` });
        continue;
      }
      if (line.speaker === 'dispatcher') {
        rejected.push({ item: raw, reason: 'Cannot extract caller facts from dispatcher line.' });
        continue;
      }
      if ((typeof line.confidence === 'number' && line.confidence < UNCLEAR_CONFIDENCE) || /\[unclear\]/i.test(line.text)) {
        rejected.push({ item: raw, reason: 'Cannot ground LLM extraction in unclear or low-confidence audio.' });
        continue;
      }
      const normLine = normalizeForGrounding(line.text);
      const normSnippet = normalizeForGrounding(raw.snippet);
      if (normSnippet.length < 2 || !normLine.includes(normSnippet)) {
        rejected.push({ item: raw, reason: 'Evidence snippet is not grounded in the referenced transcript line.' });
        continue;
      }
    }

    const allowed = ALLOWED_VALUES[raw.field];
    if (allowed && !allowed.has(raw.value)) {
      rejected.push({ item: raw, reason: `Invalid enum value "${raw.value}" for field "${raw.field}".` });
      continue;
    }

    if (raw.field === 'patients') {
      const n = Number(raw.value);
      if (!Number.isInteger(n) || n < 1 || n > 99) {
        rejected.push({ item: raw, reason: `Invalid patient count "${raw.value}".` });
        continue;
      }
    }

    if (raw.field === 'callback') {
      const digits = raw.value.replace(/\D/g, '');
      if (!/^[6-9]\d{9}$/.test(digits)) {
        rejected.push({ item: raw, reason: `Invalid 10-digit Indian callback number "${raw.value}".` });
        continue;
      }
    }

    const certainty: 'heard' | 'guess' =
      raw.field === 'location' || raw.uncertaintyReset ? 'guess' : raw.certainty === 'heard' ? 'heard' : 'guess';

    // Note: confirmedByDispatcher fields are protected inside caseState.mergeEvidence,
    // which preserves the confirmed value while surfacing conflicting caller updates as candidates + alerts.

    accepted.push({
      field: raw.field,
      value: raw.field === 'callback' ? raw.value.replace(/\D/g, '') : raw.value,
      certainty,
      snippet: raw.snippet.trim(),
      lineId: raw.lineId,
      t: raw.t,
      correctionOf: raw.correctionOf,
      uncertaintyReset: raw.uncertaintyReset,
      replaceLocation: raw.replaceLocation,
      landmark: raw.landmark,
      symptom: raw.symptom,
      selfCallerStatus: raw.selfCallerStatus,
      multiVictimWorst: raw.multiVictimWorst,
      inferredPatientFloor: raw.inferredPatientFloor,
      patientDetail: raw.patientDetail,
    });
  }

  return { accepted, rejected };
}
