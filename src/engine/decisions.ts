import { usable, type CaseState } from './caseState';
import type { CaseFields, FieldKey, Lang, ProtocolCard, UrgencyResult } from './types';

/**
 * Provisional, rule-based urgency indicator. NOT a diagnosis.
 * Missing information never produces STABLE.
 */
export function computeUrgency(fields: CaseFields): UrgencyResult {
  const v = (k: FieldKey) => usable(fields[k]);
  const critical: string[] = [];
  const serious: string[] = [];

  if (v('breathing') === 'no') critical.push('not breathing reported');
  if (v('conscious') === 'no') critical.push('unconscious, not responding');
  if (v('bleeding') === 'heavy') critical.push('heavy bleeding reported');
  if (v('incident') === 'cardiac') critical.push('possible cardiac emergency');
  if (v('incident') === 'choking') critical.push('choking reported');

  if (v('breathing') === 'difficult') serious.push('difficulty breathing reported');
  if (v('bleeding') === 'yes') serious.push('bleeding reported');
  const inc = v('incident');
  if (inc && ['accident', 'fall', 'burn', 'labour', 'poisoning', 'stroke', 'electrocution', 'drowning', 'seizure'].includes(inc)) serious.push(`${inc} reported`);
  const n = Number(v('patients'));
  if (n >= 2) serious.push(`${n} patients reported`);

  if (critical.length) return { level: 'CRITICAL', reasons: critical };
  if (serious.length) return { level: 'SERIOUS', reasons: serious };

  const allCoreKnown = v('conscious') === 'yes' && v('breathing') === 'yes' && v('bleeding') === 'no';
  if (allCoreKnown) return { level: 'STABLE', reasons: ['awake, breathing and not bleeding, all confirmed'] };

  return { level: 'ASSESSING', reasons: ['not enough confirmed information yet'] };
}

/** Fixed clarifying-question bank. These are NOT medical instructions. */
const QUESTIONS: Record<FieldKey, Record<'hi' | 'gu' | 'en', string>> = {
  breathing: { hi: 'Kya woh saans le rahe hain? Chhati upar-neeche ho rahi hai?', gu: 'શું તેઓ શ્વાસ લે છે? છાતી ઉપર-નીચે થાય છે?', en: 'Are they breathing? Is the chest moving up and down?' },
  conscious: { hi: 'Kya woh aankh khol rahe hain? Aapse baat kar rahe hain?', gu: 'શું તેઓ આંખ ખોલે છે? તમારી સાથે વાત કરે છે?', en: 'Are they awake? Can they talk to you?' },
  bleeding: { hi: 'Kahin se khoon nikal raha hai? Kitna?', gu: 'ક્યાંયથી લોહી નીકળે છે? કેટલું?', en: 'Is there any bleeding? How much?' },
  location: { hi: 'Aap kis area mein hain? Paas mein koi bada landmark?', gu: 'તમે કયા વિસ્તારમાં છો? નજીકમાં કોઈ મોટું સ્થળ?', en: 'Which area are you in? Any big landmark nearby?' },
  patients: { hi: 'Kitne log ghayal hain?', gu: 'કેટલા લોકોને વાગ્યું છે?', en: 'How many people are hurt?' },
  incident: { hi: 'Kya hua hai? Thoda bataiye.', gu: 'શું થયું છે? થોડું કહો.', en: 'What happened? Please tell me.' },
  callback: { hi: 'Aapka phone number bata dijiye, agar call kat jaaye.', gu: 'કોલ કપાઈ જાય તો તમારો નંબર આપો.', en: 'Please tell me your number in case the call drops.' },
};

const ASK_ORDER: FieldKey[] = ['breathing', 'conscious', 'location', 'bleeding', 'incident', 'patients', 'callback'];

export interface AskNext {
  field: FieldKey;
  reason: string;
  question: string;
}

export function callerLanguage(state: CaseState): 'hi' | 'gu' | 'en' {
  const last = [...state.lines].reverse().find((l) => l.speaker === 'caller');
  const lang: Lang = last?.lang ?? 'hi';
  return lang === 'gu' ? 'gu' : lang === 'en' ? 'en' : 'hi';
}

export function computeAskNext(state: CaseState): AskNext | null {
  const lang = callerLanguage(state);
  const conflict = ASK_ORDER.find((k) => state.fields[k].status === 'conflict');
  if (conflict) return { field: conflict, reason: 'the caller gave two answers, ask again', question: QUESTIONS[conflict][lang] };
  for (const k of ASK_ORDER) {
    const f = state.fields[k];
    if (f.confirmedByDispatcher) continue;
    if (f.status === 'unknown') return { field: k, reason: 'not said yet', question: QUESTIONS[k][lang] };
    if (k === 'location' && f.status === 'guess' && f.value) {
      const place = f.value.split(' · ').join(', ');
      const readBack = { hi: `Main dohra raha hoon: ${place}. Sahi hai?`, gu: `હું ફરી કહું છું: ${place}. બરાબર છે?`, en: `Let me repeat: ${place}. Is that right?` };
      return { field: k, reason: 'not confirmed yet, read it back to the caller', question: readBack[lang] };
    }
  }
  return null;
}

/**
 * Selects protocol IDs only. Never creates or edits text.
 * A card matches only if ALL of its own trigger fields are usable and match.
 * Unrelated missing fields (e.g. location) do not block it.
 */
export function matchProtocols(fields: CaseFields, library: ProtocolCard[], rejected: string[] = []): ProtocolCard[] {
  return library
    .filter((card) => !rejected.includes(card.id))
    .filter((card) =>
      Object.entries(card.requiredTriggers).every(([k, allowed]) => {
        const val = usable(fields[k as FieldKey]);
        return val !== null && (allowed ?? []).includes(val);
      }),
    )
    .sort((a, b) => a.priority - b.priority);
}

export interface Escalation {
  field: FieldKey;
  heard: string;
  snippet: string;
  card: ProtocolCard;
  question: string;
}

/**
 * Patient-safety watch: a caller statement that is NOT yet usable (dispatcher had confirmed something else,
 * the caller was unsure, or two answers conflict) but WOULD bring in a more urgent first-aid card.
 * It never changes facts by itself — it tells the dispatcher what to re-check right now.
 */
export function detectEscalation(state: CaseState, library: ProtocolCard[]): Escalation | null {
  const lang = callerLanguage(state);
  const current = state.activeProtocol
    ? library.find((c) => c.id === state.activeProtocol!.id) ?? null
    : matchProtocols(state.fields, library, state.rejectedProtocols)[0] ?? null;
  const bar = current ? current.priority : Number.POSITIVE_INFINITY;
  let best: Escalation | null = null;

  for (const k of Object.keys(state.fields) as FieldKey[]) {
    const f = state.fields[k];
    const hypotheses = new Set<string>();
    if (f.confirmedByDispatcher || f.status === 'conflict') f.candidates.forEach((c) => hypotheses.add(c));
    if (!f.confirmedByDispatcher && f.status === 'guess' && f.value) hypotheses.add(f.value);
    for (const heard of hypotheses) {
      if (heard === f.value && f.confirmedByDispatcher) continue;
      const hypo: CaseFields = {
        ...state.fields,
        [k]: { ...f, value: heard, status: 'heard', confirmedByDispatcher: true, candidates: [] },
      };
      const top = matchProtocols(hypo, library, state.rejectedProtocols)[0];
      if (!top || top.priority >= bar || (best && top.priority >= best.card.priority)) continue;
      const ev = [...f.evidence].reverse().find((e) => e.value === heard);
      best = { field: k, heard, snippet: ev?.snippet ?? heard, card: top, question: QUESTIONS[k][lang] };
    }
  }
  return best;
}
