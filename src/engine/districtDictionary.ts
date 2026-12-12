import { AREA_GEO } from '../data/areaGeo';
import type { DictionaryCategory, DictionaryEntry, EditFeedbackSuggestion, FieldKey, ZeroEditStats } from './types';

const STORAGE_KEY = 'saathi.districtDictionary.v1';
const MAX_ENTRIES = 200;
const KNOWN_PLACE_KEYS = new Map(Object.keys(AREA_GEO).map((k) => [k.toLowerCase(), k]));

const FORBIDDEN_MEDICAL_CLAIM =
  /\b(diagnos|prescrib|aspirin|dosage|mg\b|tablet|antibiotic|dispatch\s+ambulance|inject|insulin|morphine|not\s+breathing|no\s+bleeding|cardiac(\s+arrest)?|heart\s+attack|bleeding|khoon|unconscious|behosh|choking|saans|cpr|stroke|seizure|poison|drown|burn|labour|delivery|critical|dead)\b|લોહી|બેભાન|શ્વાસ/i;

const STOP_TOKENS = new Set([
  'hello',
  'bhai',
  'bhaiya',
  'jaldi',
  'aao',
  'accident',
  'bleeding',
  'breathing',
  'conscious',
  'mein',
  'main',
  'hain',
  'hai',
  'chhe',
  'pase',
  'paas',
  'near',
  'here',
  'there',
  'please',
  'help',
  'mere',
  'papa',
  'chokdi',
  'petrol',
  'pump',
]);

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export function isDistinctKnownPlacePair(heard: string, canonical: string): boolean {
  const hKey = KNOWN_PLACE_KEYS.get(heard.split(' · ')[0].trim().toLowerCase());
  const cKey = KNOWN_PLACE_KEYS.get(canonical.split(' · ')[0].trim().toLowerCase());
  return Boolean(hKey && cKey && hKey !== cKey);
}

export function isLikelySpellingCorrection(heard: string, canonical: string, divergenceScore: number): boolean {
  if (divergenceScore <= 0.55) return true;
  const h = heard.trim();
  const c = canonical.trim();
  const [shorter, longer] = h.length <= c.length ? [h, c] : [c, h];
  if (shorter.length < 3) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp(shorter)}(?=$|[^\\p{L}\\p{N}_])`, 'iu').test(longer);
}

export function isSafeDictionaryEntry(heard: string, canonical: string): boolean {
  const h = heard.trim();
  const c = canonical.trim();
  if (h.length < 3 || h.length > 80 || c.length < 3 || c.length > 80) return false;
  if (h.includes('·') || c.includes('·')) return false;
  if (h.toLowerCase() === c.toLowerCase()) return false;
  if (isDistinctKnownPlacePair(h, c)) return false;
  if (/^\d{6,}$/.test(h.replace(/[\s-]/g, '')) || /^\d{6,}$/.test(c.replace(/[\s-]/g, ''))) return false;
  if (FORBIDDEN_MEDICAL_CLAIM.test(h) || FORBIDDEN_MEDICAL_CLAIM.test(c)) return false;
  return true;
}

export function computeDivergence(heard: string, canonical: string): { editDistance: number; divergenceScore: number } {
  const a = heard.trim().toLowerCase();
  const b = canonical.trim().toLowerCase();
  const editDistance = levenshtein(a, b);
  const denom = Math.max(a.length, b.length, 1);
  return {
    editDistance,
    divergenceScore: Number((editDistance / denom).toFixed(3)),
  };
}

function inferCategory(field: FieldKey, canonical: string): DictionaryCategory {
  if (field !== 'location') return 'term';
  if (/hospital|દવાખાન|अस्पताल|हॉस्पिटल/i.test(canonical)) return 'hospital';
  if (/pump|mandir|masjid|char\s*rasta|chokdi|stand|circle|flyover|society|gali|road|highway|station/i.test(canonical)) {
    return 'landmark';
  }
  return 'area';
}

function findClosestTokenInText(text: string, canonical: string): string | null {
  const target = canonical.trim().toLowerCase();
  const tokens = text
    .split(/[\s,.\u0964!?…]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_TOKENS.has(t.toLowerCase()));
  if (!tokens.length) return null;

  let best: string | null = null;
  let bestDist = Infinity;
  for (const tok of tokens) {
    const d = levenshtein(tok.toLowerCase(), target);
    const maxAllowed = Math.max(2, Math.floor(Math.max(tok.length, target.length) * 0.6));
    if (d <= maxAllowed && d < bestDist) {
      bestDist = d;
      best = tok;
    }
  }
  return best;
}

export function extractCorrectionCandidate(
  field: FieldKey,
  previousValue: string | null,
  contextSnippet: string | null,
  newValue: string,
): EditFeedbackSuggestion | null {
  // Only free-text location/landmark edits should auto-propose shared dictionary entries;
  // never learn callback phone numbers, counts, incident codes, or clinical booleans.
  if (field !== 'location') return null;

  const canonical = newValue.trim();
  if (!canonical) return null;

  let heard = '';
  if (previousValue && previousValue.trim()) {
    const firstPart = previousValue.split(' · ')[0].trim();
    if (firstPart.toLowerCase() === canonical.toLowerCase()) return null;
    heard = firstPart;
  } else if (contextSnippet && contextSnippet.trim()) {
    const matched = findClosestTokenInText(contextSnippet, canonical);
    if (!matched) return null;
    heard = matched;
  } else {
    return null;
  }

  if (heard.toLowerCase() === canonical.toLowerCase()) return null;
  if (!isSafeDictionaryEntry(heard, canonical)) return null;

  const { editDistance, divergenceScore } = computeDivergence(heard, canonical);
  if (!isLikelySpellingCorrection(heard, canonical, divergenceScore)) return null;
  return {
    id: `sug-${field}-${heard.toLowerCase()}-${canonical.toLowerCase()}`.replace(/[^a-z0-9\u0900-\u097F\u0A80-\u0AFF-]+/gi, '_'),
    field,
    heard,
    canonical,
    category: inferCategory(field, canonical),
    editDistance,
    divergenceScore,
    snippet: contextSnippet?.trim() || heard,
    createdAt: Date.now(),
    status: 'pending',
  };
}

export function computeZeroEditStats(
  zeroEditConfirmed: number,
  editedConfirmed: number,
  divergenceScores: number[],
): ZeroEditStats {
  const totalConfirmed = zeroEditConfirmed + editedConfirmed;
  const zeroEditRatePct = totalConfirmed > 0 ? Number(((zeroEditConfirmed / totalConfirmed) * 100).toFixed(1)) : null;
  const meanDivergence =
    divergenceScores.length > 0
      ? Number((divergenceScores.reduce((a, b) => a + b, 0) / divergenceScores.length).toFixed(3))
      : null;
  return {
    totalConfirmed,
    zeroEditConfirmed,
    editedConfirmed,
    zeroEditRatePct,
    meanDivergence,
  };
}

// ---------- In-memory + localStorage custom dictionary store ----------

let memoryEntries: DictionaryEntry[] | null = null;

function readStorage(): DictionaryEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStorage(entries: DictionaryEntry[]) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* ignore quota errors */
  }
}

export function getCustomDictionary(): DictionaryEntry[] {
  if (memoryEntries === null) {
    memoryEntries = readStorage();
  }
  return [...memoryEntries];
}

export function setCustomDictionary(entries: DictionaryEntry[]): void {
  const clean = entries.filter((e) => e && isSafeDictionaryEntry(e.heard, e.canonical)).slice(0, MAX_ENTRIES);
  memoryEntries = [...clean];
  writeStorage(memoryEntries);
}

export function addCustomDictionaryEntry(
  input: Omit<DictionaryEntry, 'id' | 'addedAt' | 'usageCount'> & { id?: string },
): DictionaryEntry | null {
  const heard = input.heard.trim();
  const canonical = input.canonical.trim();
  if (!isSafeDictionaryEntry(heard, canonical)) return null;

  const current = getCustomDictionary();
  const existingIdx = current.findIndex(
    (e) => e.heard.toLowerCase() === heard.toLowerCase() && e.canonical.toLowerCase() === canonical.toLowerCase(),
  );
  if (existingIdx >= 0) {
    const updated: DictionaryEntry = {
      ...current[existingIdx],
      category: input.category,
      usageCount: current[existingIdx].usageCount + 1,
    };
    const next = [...current];
    next[existingIdx] = updated;
    setCustomDictionary(next);
    return updated;
  }

  const entry: DictionaryEntry = {
    id: input.id ?? `dict-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    heard,
    canonical,
    category: input.category,
    addedAt: Date.now(),
    usageCount: 0,
    source: input.source,
  };
  setCustomDictionary([entry, ...current]);
  return entry;
}

export function removeCustomDictionaryEntry(id: string): void {
  const next = getCustomDictionary().filter((e) => e.id !== id);
  setCustomDictionary(next);
}

export function clearCustomDictionary(): void {
  memoryEntries = [];
  writeStorage([]);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Applies learned heard -> canonical replacements using Unicode-safe word/phrase boundaries
 * so Roman Hinglish, Devanagari, and Gujarati phrases all match cleanly without corrupting substrings.
 */
export function applyDictionaryReplacements(
  text: string,
  entries: DictionaryEntry[] = getCustomDictionary(),
): { text: string; matchedIds: string[] } {
  if (!entries.length || !text) return { text, matchedIds: [] };
  let out = text;
  const matchedIds: string[] = [];
  // Apply longest `heard` phrases first
  const sorted = [...entries].sort((a, b) => b.heard.length - a.heard.length);
  for (const entry of sorted) {
    if (!entry.heard || entry.heard.toLowerCase() === entry.canonical.toLowerCase()) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRegExp(entry.heard)})(?=$|[^\\p{L}\\p{N}_])`, 'giu');
    if (re.test(out)) {
      out = out.replace(re, (_m, p1: string) => `${p1}${entry.canonical}`);
      matchedIds.push(entry.id);
    }
  }
  return { text: out, matchedIds };
}
