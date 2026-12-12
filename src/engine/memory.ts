/**
 * Landmark memory — the part that gets better with every call.
 *
 * When a dispatcher CONFIRMS a location that has a landmark ("GIDC gate 2" in Vatva), Saathi remembers the
 * landmark → area link. A later caller who names only the landmark ("GIDC gate number do ke saamne") gets
 * the area suggested, with how many times it was confirmed before. It is only ever a suggestion: the
 * dispatcher still confirms the place with the caller. Nothing is learned from unconfirmed speech.
 */

export interface LandmarkMemoryEntry {
  /** Normalised distinctive tokens, e.g. "gidc gate 2". */
  key: string;
  /** How the dispatcher's confirmed location wrote it. */
  label: string;
  area: string;
  lat: number | null;
  lng: number | null;
  uses: number;
  firstAt: number;
  lastAt: number;
}

export type LandmarkMemory = LandmarkMemoryEntry[];

const NUM_WORDS: Record<string, string> = {
  ek: '1', one: '1', do: '2', two: '2', teen: '3', three: '3', char: '4', chaar: '4', four: '4', paanch: '5', five: '5',
  chhe: '6', six: '6', saat: '7', seven: '7', aath: '8', eight: '8', nau: '9', nine: '9', das: '10', ten: '10',
  एक: '1', दो: '2', तीन: '3', चार: '4', पांच: '5', पाँच: '5', એક: '1', બે: '2', ત્રણ: '3', ચાર: '4',
};

/** Filler words around a landmark: position words, case markers, verbs, people. Never part of the key. */
const FILLER = new Set(
  (
    'ke kay ki ka ko se mein me main pe par paas pass saamne samne peeche piche picche aage bagal near opposite behind beside next to front of at ' +
    'the a an wala wali wale gali no number nambar num hai hain he tha thi the hua hui ho gaya gayi gaye raha rahi rahe pada padi pade ' +
    'accident truck bike car auto log aadmi ne bhai papa mummy woh wo yeh ye sir madam ji please jaldi aao abhi idhar udhar yahan wahan ' +
    'khada khadi hoon hu hun hum mera meri mere road side taraf ' +
    'के की का को से में पे पर पास सामने पीछे आगे वाला वाली वाले गली नंबर है हैं था ' +
    'ના ની નું નો પાસે સામે પાછળ આગળ વાળા વાળી ગલી નંબર છે'
  ).split(/\s+/),
);

/** Very common landmark words: a key made only of these is too generic to remember. */
const GENERIC = new Set(
  'gate signal mandir temple masjid school hospital station bus stand stop chowk circle society market garden bridge flyover highway petrol pump crossing railway metro mall block sector phase char rasta chokdi brts'.split(
    ' ',
  ),
);

export function landmarkTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[.,!?।;:"'()\-–—·]+/g, ' ')
    .split(/\s+/)
    .map((w) => NUM_WORDS[w] ?? w)
    .filter((w) => w && !FILLER.has(w) && (w.length >= 2 || /^\d+$/.test(w)));
}

export function landmarkKey(text: string): string {
  return [...new Set(landmarkTokens(text))].join(' ');
}

/** A key worth remembering has at least one distinctive token ("gidc", "sony", "ram"), not just "gate 2". */
export function isDistinctiveKey(key: string): boolean {
  return key.split(' ').some((t) => t.length >= 3 && !GENERIC.has(t) && !/^\d+$/.test(t));
}

export function rememberLandmark(
  mem: LandmarkMemory,
  input: { landmark: string; area: string; lat?: number | null; lng?: number | null; at: number },
  maxEntries = 500,
): LandmarkMemory {
  const out = [...mem];
  // A confirmed landmark can be "petrol pump ke peeche · Ram mandir wali gali": remember each part.
  for (const part of input.landmark.split(/\s*·\s*/)) {
    const key = landmarkKey(part);
    if (!key || !isDistinctiveKey(key)) continue;
    const i = out.findIndex((e) => e.key === key && e.area === input.area);
    if (i >= 0) out[i] = { ...out[i], uses: out[i].uses + 1, lastAt: input.at, lat: input.lat ?? out[i].lat, lng: input.lng ?? out[i].lng };
    else out.push({ key, label: part.trim(), area: input.area, lat: input.lat ?? null, lng: input.lng ?? null, uses: 1, firstAt: input.at, lastAt: input.at });
  }
  return out.sort((a, b) => b.lastAt - a.lastAt).slice(0, maxEntries);
}

export interface LandmarkRecall {
  entry: LandmarkMemoryEntry;
  /** Other areas the same landmark was confirmed in (then the suggestion is ambiguous). */
  alsoIn: string[];
}

/** Every token of a remembered key must appear in the caller's words. */
export function recallLandmark(mem: LandmarkMemory, text: string): LandmarkRecall | null {
  const words = new Set(landmarkTokens(text));
  if (!words.size) return null;
  const hits = mem.filter((e) => e.key.split(' ').every((t) => words.has(t)));
  if (!hits.length) return null;
  // Most specific key first, then most confirmed.
  hits.sort((a, b) => b.key.split(' ').length - a.key.split(' ').length || b.uses - a.uses);
  const best = hits[0];
  const alsoIn = [...new Set(hits.filter((h) => h.area !== best.area && h.key === best.key).map((h) => h.area))];
  return { entry: best, alsoIn };
}
