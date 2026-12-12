import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const DEFAULT_PATH = join(process.cwd(), 'data', 'district-dictionary.json');
const MAX_ENTRIES = 200;
const ALLOWED_CATEGORIES = new Set(['area', 'landmark', 'hospital', 'term']);
const FORBIDDEN_MEDICAL_CLAIM =
  /\b(diagnos|prescrib|aspirin|dosage|mg\b|tablet|antibiotic|dispatch\s+ambulance|inject|insulin|morphine|not\s+breathing|no\s+bleeding|cardiac(\s+arrest)?|heart\s+attack|bleeding|khoon|unconscious|behosh|choking|saans|cpr|stroke|seizure|poison|drown|burn|labour|delivery|critical|dead)\b|લોહી|બેભાન|શ્વાસ/i;

export function isSafeServerTerm(heard, canonical) {
  if (typeof heard !== 'string' || typeof canonical !== 'string') return false;
  const h = heard.trim();
  const c = canonical.trim();
  if (h.length < 3 || h.length > 80 || c.length < 3 || c.length > 80) return false;
  if (h.includes('·') || c.includes('·')) return false;
  if (h.toLowerCase() === c.toLowerCase()) return false;
  if (/^\d{6,}$/.test(h.replace(/[\s-]/g, '')) || /^\d{6,}$/.test(c.replace(/[\s-]/g, ''))) return false;
  if (FORBIDDEN_MEDICAL_CLAIM.test(h) || FORBIDDEN_MEDICAL_CLAIM.test(c)) return false;
  return true;
}

export function loadServerDictionary(filePath = process.env.DISTRICT_DICT_PATH || DEFAULT_PATH) {
  try {
    if (!existsSync(filePath)) return [];
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => e && isSafeServerTerm(e.heard, e.canonical));
  } catch {
    return [];
  }
}

function saveServerDictionary(entries, filePath = process.env.DISTRICT_DICT_PATH || DEFAULT_PATH) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(entries, null, 2));
}

export function addServerDictionaryEntry(input, filePath = process.env.DISTRICT_DICT_PATH || DEFAULT_PATH) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Invalid or unsafe dictionary term.' };
  }
  if (typeof input.heard !== 'string' || typeof input.canonical !== 'string') {
    return { ok: false, error: 'Invalid or unsafe dictionary term.' };
  }
  const heard = input.heard.trim();
  const canonical = input.canonical.trim();
  const category = ALLOWED_CATEGORIES.has(input.category) ? input.category : 'area';
  const source = input.source === 'manual' ? 'manual' : 'dispatcher_edit';

  if (!isSafeServerTerm(heard, canonical)) {
    return { ok: false, error: 'Invalid or unsafe dictionary term.' };
  }

  const entries = loadServerDictionary(filePath);
  const existingIdx = entries.findIndex(
    (e) => e.heard.toLowerCase() === heard.toLowerCase() && e.canonical.toLowerCase() === canonical.toLowerCase(),
  );
  if (existingIdx >= 0) {
    entries[existingIdx] = {
      ...entries[existingIdx],
      category,
      usageCount: (entries[existingIdx].usageCount || 0) + 1,
    };
    saveServerDictionary(entries, filePath);
    return { ok: true, entry: entries[existingIdx], entries };
  }

  const safeId =
    typeof input.id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(input.id)
      ? input.id
      : `dict-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const entry = {
    id: safeId,
    heard,
    canonical,
    category,
    addedAt: Date.now(),
    usageCount: 0,
    source,
  };
  const next = [entry, ...entries].slice(0, MAX_ENTRIES);
  saveServerDictionary(next, filePath);
  return { ok: true, entry, entries: next };
}

export function removeServerDictionaryEntry(id, filePath = process.env.DISTRICT_DICT_PATH || DEFAULT_PATH) {
  const entries = loadServerDictionary(filePath);
  const next = entries.filter((e) => e.id !== id);
  saveServerDictionary(next, filePath);
  return { ok: true, removed: entries.length !== next.length, entries: next };
}

export function getDynamicBiasTerms(baseTerms, limit = 45, filePath = process.env.DISTRICT_DICT_PATH || DEFAULT_PATH) {
  const custom = loadServerDictionary(filePath).map((e) => e.canonical);
  return [...new Set([...custom, ...baseTerms])].slice(0, limit);
}
