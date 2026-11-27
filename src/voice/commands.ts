import type { CaseAction } from '../engine/caseState';
import type { FieldKey, Urgency } from '../engine/types';

/**
 * Dispatcher voice/text commands (works with Wispr Flow dictation, the mic button, or typing).
 * Examples: "khoon confirm", "saans nahi", "teen log", "location confirm",
 * "card padho", "card galat", "step ho gaya", "urgency critical".
 */
export interface CommandContext {
  suggestedProtocolId: string | null;
  activeProtocolId: string | null;
  nextStepIndex: number | null;
  fieldValues: Record<FieldKey, string | null>;
}

export interface CommandResult {
  action: CaseAction | null;
  feedback: string;
}

const FIELD_WORDS: [FieldKey, RegExp][] = [
  ['bleeding', /khoon|khun|blood|bleed|लोही|खून|લોહી/i],
  ['breathing', /saans|saas|breath|सांस|साँस|શ્વાસ/i],
  ['conscious', /hosh|conscious|unconscious|behosh|होश|बेहोश|ભાન|બેભાન/i],
  ['location', /location|jagah|jagha|address|pata|jagya|पता|जगह|लोकेशन|સરનામ|જગ્યા/i],
  ['patients', /\blog\b|patients?|people|ghayal|लोग|લોકો|જણ/i],
  ['incident', /incident|ghatna|kya hua|ઘટના/i],
  ['callback', /number|phone|નંબર/i],
];

const YES = /\b(haan|han|ha|yes|hai|chal rahi|le rahe)\b|(?:^|\s)(હા|हां|हाँ|है)(?=\s|$)/i;
const NO = /\b(nahi|nahin|nai|no|not|band|nathi)\b|(?:^|\s)(નથી|ના|नहीं|नही|बंद)(?=\s|$)/i;
const HEAVY = /\b(bahut|zyada|jyada|heavy|severe)\b|બહુ|ખૂબ|बहुत|ज्यादा|ज़्यादा/i;
const CONFIRM = /\b(confirm|sahi|correct|theek|ok|okay|pakka)\b|બરાબર|સાચું|कन्फर्म|सही|ठीक|पक्का/i;
const WRONG = /\b(galat|wrong|hatao|remove|clear|delete)\b|ખોટું|गलत|हटाओ/i;
const NUMBERS: Record<string, string> = { ek: '1', one: '1', do: '2', two: '2', teen: '3', three: '3', char: '4', chaar: '4', four: '4', paanch: '5', five: '5' };

export function parseCommand(raw: string, ctx: CommandContext): CommandResult {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/[.,!?।]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { action: null, feedback: '' };

  // --- protocol card commands ---
  if (/card|protocol|કાર્ડ|कार्ड/.test(text)) {
    if (WRONG.test(text) || /reject|nahi chahiye|stop|रद्द|રદ/.test(text)) {
      const id = ctx.activeProtocolId ?? ctx.suggestedProtocolId;
      return id ? { action: { type: 'REJECT_PROTOCOL', id }, feedback: `Card "${id}" rejected` } : { action: null, feedback: 'No card to reject' };
    }
    if (/padho|read|confirm|chalu|start|switch|badlo|વાંચ|બદલો|पढ़ो|पढो|बदलो/.test(text)) {
      return ctx.suggestedProtocolId
        ? { action: { type: 'CONFIRM_PROTOCOL', id: ctx.suggestedProtocolId }, feedback: `Card "${ctx.suggestedProtocolId}" confirmed – read it to the caller` }
        : { action: null, feedback: 'No validated card suggested yet' };
    }
  }

  // --- step done ---
  if (/step|ho gaya|ho gya|done|agla|next|થઈ ગયું|સ્ટેપ|આગળ|स्टेप|हो गया|अगला/.test(text) && ctx.activeProtocolId && ctx.nextStepIndex !== null) {
    return { action: { type: 'TICK_STEP', index: ctx.nextStepIndex }, feedback: `Step ${ctx.nextStepIndex + 1} marked done` };
  }

  // --- urgency override ---
  if (/urgency|priority|ખતર/.test(text)) {
    const level: Urgency | null = /critical|serious|stable/.test(text)
      ? (text.match(/critical|serious|stable/)![0].toUpperCase() as Urgency)
      : null;
    if (level) return { action: { type: 'OVERRIDE_URGENCY', level }, feedback: `Urgency overridden to ${level}` };
    if (WRONG.test(text) || /auto/.test(text)) return { action: { type: 'OVERRIDE_URGENCY', level: null }, feedback: 'Urgency back to automatic' };
  }

  // --- patients by number: "teen log", "3 log" ---
  const num = text.match(/(?:^|\s)(\d+|ek|do|teen|char|chaar|paanch|one|two|three|four|five)\s*(log|people|patients|ghayal|लोग|લોકો|જણ)(?=\s|$)/);
  if (num) {
    const value = NUMBERS[num[1]] ?? num[1];
    return { action: { type: 'CONFIRM_FIELD', field: 'patients', value }, feedback: `Patients confirmed: ${value}` };
  }

  // --- field commands ---
  const match = FIELD_WORDS.find(([, re]) => re.test(text));
  if (!match) return { action: null, feedback: `Not understood: "${raw}"` };
  const field = match[0];

  if (WRONG.test(text)) return { action: { type: 'CLEAR_FIELD', field }, feedback: `${field} marked wrong and cleared` };

  // "behosh" / "unconscious" alone means conscious = no
  if (field === 'conscious' && /behosh|unconscious|not responding|बेहोश|બેભાન/.test(text)) {
    return { action: { type: 'CONFIRM_FIELD', field, value: 'no' }, feedback: 'conscious confirmed: no' };
  }
  if (field === 'bleeding' && HEAVY.test(text)) {
    return { action: { type: 'CONFIRM_FIELD', field, value: 'heavy' }, feedback: 'bleeding confirmed: heavy' };
  }
  if (['bleeding', 'breathing', 'conscious'].includes(field)) {
    if (NO.test(text)) return { action: { type: 'CONFIRM_FIELD', field, value: 'no' }, feedback: `${field} confirmed: no` };
    if (YES.test(text) && !CONFIRM.test(text)) return { action: { type: 'CONFIRM_FIELD', field, value: 'yes' }, feedback: `${field} confirmed: yes` };
  }
  if (CONFIRM.test(text) || YES.test(text)) {
    const current = ctx.fieldValues[field];
    return current
      ? { action: { type: 'CONFIRM_FIELD', field }, feedback: `${field} confirmed: ${current}` }
      : { action: null, feedback: `${field} has no value to confirm – say the value` };
  }
  return { action: null, feedback: `Say "${field} confirm", a value, or "${field} galat"` };
}
