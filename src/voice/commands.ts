import type { CaseAction } from '../engine/caseState';
import type { FieldKey, ProtocolCard, Urgency } from '../engine/types';
import { FIELD_LABELS, URGENCY_TEXT, valueText } from '../components/labels';
import library from '../data/protocol-library.json';

const cardName = (id: string) => (library as ProtocolCard[]).find((c) => c.id === id)?.title.en ?? id;
const set = (f: FieldKey, v: string) => `${FIELD_LABELS[f]} set to ${valueText(f, v).toLowerCase()}.`;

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
  ['bleeding', /khoon|khun|blood|bleed|लोही|खून|ख़ून|લોહી/i],
  ['breathing', /saans|saas|breath|सांस|साँस|શ્વાસ/i],
  ['conscious', /hosh|conscious|behosh|होश|बेहोश|ભાન/i],
  ['location', /location|jagah|jagha|address|pata|jagya|सरनाम|लोकेशन|जगह|સરનામ|જગ્યા/i],
  ['patients', /\blog\b|patients?|people|ghayal|લોકો|જણ/i],
  ['incident', /incident|ghatna|kya hua|ઘટના/i],
  ['callback', /number|phone|નંબર/i],
];

/** Cards a dispatcher may name out loud. */
const NAMED_CARDS: [RegExp, string][] = [
  [/\bcpr\b|saans\s*card|breathing\s*card/, 'not-breathing-cpr'],
  [/chok|gala|gale/, 'choking'],
  [/bleed|khoon|blood/, 'severe-bleeding'],
  [/recovery|unconscious|behosh/, 'unconscious-breathing'],
  [/labour|labor|delivery/, 'labour'],
  [/burn|jal/, 'burns'],
];

const YES = /\b(haan|han|ha|yes|hai|chal rahi|le rahe)\b|હા\b|હા$|हाँ|हां/i;
const NO = /\b(nahi|nahin|nai|no|not|band|nathi|stopped)\b|નથી|ના$|नहीं|नही|बंद/i;
const HEAVY = /\b(bahut|zyada|jyada|heavy)\b|બહુ|ખૂબ/i;
const CONFIRM = /\b(confirm|confirmed|sahi|correct|theek|ok|okay|pakka)\b|બરાબર|સાચું|कन्फर्म|सही|ठीक/i;
const WRONG = /\b(galat|wrong|hatao|remove|clear)\b|ખોટું|गलत|हटाओ/i;
const NUMBERS: Record<string, string> = { ek: '1', one: '1', do: '2', two: '2', teen: '3', three: '3', char: '4', chaar: '4', four: '4', paanch: '5', five: '5' };

/** Wispr Flow / dictation adds punctuation and capitals ("Not breathing.", "सांस नहीं।"). Strip them. */
export function normaliseCommand(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,!?।;:"'“”‘’()\[\]…-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCommand(raw: string, ctx: CommandContext): CommandResult {
  const text = normaliseCommand(raw);
  if (!text) return { action: null, feedback: '' };

  // --- protocol card commands ---
  // "Confirm CPR", "start CPR", "read the bleeding card": naming the first aid works like saying "card".
  if (/card|protocol|first\s*aid|\bcpr\b|કાર્ડ/.test(text)) {
    if (WRONG.test(text) || /reject|nahi chahiye/.test(text)) {
      const id = ctx.activeProtocolId ?? ctx.suggestedProtocolId;
      return id ? { action: { type: 'REJECT_PROTOCOL', id }, feedback: `${cardName(id)} card removed.` } : { action: null, feedback: 'There is no card to remove.' };
    }
    if (/padho|read|confirm|chalu|start|badlo|switch|change|વાંચ|બદલ/.test(text)) {
      // Safety: if the dispatcher NAMES a card ("confirm CPR"), never open a different one.
      const named = NAMED_CARDS.find(([re]) => re.test(text))?.[1];
      if (named && named !== ctx.suggestedProtocolId && named !== ctx.activeProtocolId) {
        return { action: null, feedback: `${cardName(named)} does not match the confirmed facts yet. Confirm the facts first.` };
      }
      return ctx.suggestedProtocolId
        ? { action: { type: 'CONFIRM_PROTOCOL', id: ctx.suggestedProtocolId }, feedback: `${cardName(ctx.suggestedProtocolId)} card ready. Read it to the caller.` }
        : { action: null, feedback: 'No card fits yet. Confirm the facts first.' };
    }
  }

  // --- step done ---
  if (/step|ho gaya|ho gya|done|agla|next|થઈ ગયું/.test(text) && ctx.activeProtocolId && ctx.nextStepIndex !== null) {
    return { action: { type: 'TICK_STEP', index: ctx.nextStepIndex }, feedback: `Step ${ctx.nextStepIndex + 1} done.` };
  }

  // --- urgency override ---
  if (/urgency|priority|ખતર|^(mark|set|make)\s|^(critical|serious|stable)$/.test(text)) {
    const level: Urgency | null = /critical|serious|stable/.test(text)
      ? (text.match(/critical|serious|stable/)![0].toUpperCase() as Urgency)
      : null;
    if (level) return { action: { type: 'OVERRIDE_URGENCY', level }, feedback: `Urgency set to ${URGENCY_TEXT[level].toLowerCase()} by you.` };
    if (WRONG.test(text) || /auto/.test(text)) return { action: { type: 'OVERRIDE_URGENCY', level: null }, feedback: 'Urgency is automatic again.' };
  }

  // --- patients by number: "teen log", "3 log" ---
  const num = text.match(/\b(\d+|ek|do|teen|char|chaar|paanch|one|two|three|four|five)\s*(log|people|patients|ghayal)/);
  if (num) {
    const value = NUMBERS[num[1]] ?? num[1];
    return { action: { type: 'CONFIRM_FIELD', field: 'patients', value }, feedback: set('patients', value) };
  }

  // --- field commands ---
  const match = FIELD_WORDS.find(([, re]) => re.test(text));
  if (!match) return { action: null, feedback: `Didn't catch a command in "${raw}". Try "confirm bleeding" or "read card".` };
  const field = match[0];

  if (WRONG.test(text)) return { action: { type: 'CLEAR_FIELD', field }, feedback: `${FIELD_LABELS[field]} cleared.` };

  // "behosh" / "unconscious" alone means conscious = no
  if (field === 'conscious' && /behosh|unconscious|not conscious|बेहोश|બેભાન/.test(text)) {
    return { action: { type: 'CONFIRM_FIELD', field, value: 'no' }, feedback: set(field, 'no') };
  }
  if (field === 'bleeding' && HEAVY.test(text)) {
    return { action: { type: 'CONFIRM_FIELD', field, value: 'heavy' }, feedback: set(field, 'heavy') };
  }
  if (['bleeding', 'breathing', 'conscious'].includes(field)) {
    if (NO.test(text)) return { action: { type: 'CONFIRM_FIELD', field, value: 'no' }, feedback: set(field, 'no') };
    if (YES.test(text) && !CONFIRM.test(text)) return { action: { type: 'CONFIRM_FIELD', field, value: 'yes' }, feedback: set(field, 'yes') };
  }
  if (CONFIRM.test(text) || YES.test(text)) {
    const current = ctx.fieldValues[field];
    return current
      ? { action: { type: 'CONFIRM_FIELD', field }, feedback: `${FIELD_LABELS[field]} confirmed: ${valueText(field, current).toLowerCase()}.` }
      : { action: null, feedback: `${FIELD_LABELS[field]} is empty. Say the value instead.` };
  }
  return { action: null, feedback: `Say the value, "confirm" or "wrong" after ${FIELD_LABELS[field].toLowerCase()}.` };
}
