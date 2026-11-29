import { AREAS, AREA_ALIASES, HEDGE_RE, LANDMARK_RE, RULES, isNegatedAfter } from './lexicon';
import { UNCLEAR_CONFIDENCE, type Extraction, type FieldKey, type TranscriptLine } from './types';

/**
 * Normalises speech-to-text output so one rule set covers every engine:
 * NFC, chandrabindu → anusvara, nukta removed, Devanagari/Gujarati digits → ASCII, danda → full stop.
 */
export function normalise(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\u0901/g, '\u0902')
    .replace(/\u093C/g, '')
    .replace(/\u095C/g, '\u0921')
    .replace(/\u095D/g, '\u0922')
    .replace(/\u095B/g, '\u091C')
    .replace(/\u095E/g, '\u092B')
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[\u0AE6-\u0AEF]/g, (d) => String(d.charCodeAt(0) - 0xae6))
    .replace(/\u0964/g, '.');
}

export function isUnclear(line: TranscriptLine): boolean {
  return line.confidence < UNCLEAR_CONFIDENCE || /\[unclear\]/i.test(line.text);
}

function snippetAround(text: string, start: number, end: number): string {
  const a = Math.max(0, start - 18);
  const b = Math.min(text.length, end + 18);
  return (a > 0 ? '…' : '') + text.slice(a, b).trim() + (b < text.length ? '…' : '');
}

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

const AREA_STOP = new Set(['mein', 'main', 'me', 'in', 'માં']);

/** Returns area names the caller may have meant (exact, alias, or close spelling). */
export function matchAreas(text: string): string[] {
  const found = new Set<string>();
  for (const [alias, area] of Object.entries(AREA_ALIASES)) if (text.includes(alias)) found.add(area);
  const words = text.toLowerCase().match(/[a-z]{4,}/g) || [];
  for (const w of words) {
    for (const area of AREAS) {
      const a = area.toLowerCase();
      // Strict fuzzy match so everyday words ("nikal", "jaldi") don't become places.
      const maxDist = a.length >= 8 ? 2 : a.length >= 6 ? 1 : 0;
      if (w === a || (w.length >= 6 && levenshtein(w, a) <= maxDist)) found.add(area);
    }
  }
  return [...found];
}

/** Landmark phrases like "petrol pump ke peeche" or "Ram mandir wali gali" (one per comma chunk). */
export function extractLandmarks(text: string): string[] {
  const out: string[] = [];
  for (const chunk of text.split(/[,.…!?]/)) {
    LANDMARK_RE.lastIndex = 0;
    if (!LANDMARK_RE.test(chunk)) continue;
    const words = chunk
      .trim()
      .split(/\s+/)
      .filter((w) => matchAreas(w).length === 0 && !AREA_STOP.has(w.toLowerCase()) && !/છીએ|છે$/.test(w));
    if (words.length) out.push(words.slice(0, 6).join(' '));
  }
  return out;
}

/**
 * Pulls structured facts from ONE caller line.
 * Never runs on unclear audio. Location is always only a guess.
 */
export function extractLine(line: TranscriptLine): Extraction[] {
  if (line.speaker !== 'caller' || isUnclear(line)) return [];
  const text = normalise(line.text);
  const results: Extraction[] = [];
  const done = new Set<FieldKey>();
  const hedged = HEDGE_RE.test(text);

  for (const rule of RULES) {
    if (done.has(rule.field)) continue;
    const m = rule.re.exec(text);
    if (!m) continue;
    const start = m.index;
    const end = start + m[0].length;
    let value = rule.value.startsWith('$') ? m[Number(rule.value.slice(1))] : rule.value;
    if (rule.field === 'callback') value = value.replace(/\D/g, '');
    if (rule.negValue && isNegatedAfter(text, end)) value = rule.negValue;
    results.push({ field: rule.field, value, certainty: hedged ? 'guess' : rule.certainty, snippet: snippetAround(text, start, end) });
    done.add(rule.field);
  }

  const areas = matchAreas(text);
  const landmarks = extractLandmarks(text);
  if (areas.length || landmarks.length) {
    results.push({
      field: 'location',
      value: [...areas, ...landmarks].join(' · '),
      certainty: 'guess',
      snippet: text.length > 80 ? text.slice(0, 80) + '…' : text,
    });
  }
  return results;
}
