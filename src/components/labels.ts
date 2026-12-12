import type { FieldKey, Lang } from '../engine/types';

export const FIELD_LABELS: Record<FieldKey, string> = {
  incident: 'What happened',
  patients: 'Patients',
  conscious: 'Responsive',
  breathing: 'Breathing',
  bleeding: 'Bleeding',
  location: 'Location',
  callback: 'Callback number',
};

const VALUE_TEXT: Partial<Record<FieldKey, Record<string, string>>> = {
  incident: { accident: 'Road accident', cardiac: 'Chest pain, possible cardiac', choking: 'Choking', labour: 'Labour', burn: 'Burn', fall: 'Fall', poisoning: 'Poisoning / overdose', stroke: 'Possible stroke', electrocution: 'Electric shock', drowning: 'Drowning', seizure: 'Seizure / fits', other: 'Other' },
  conscious: { yes: 'Awake and responding', no: 'Unconscious' },
  breathing: { yes: 'Breathing', no: 'Not breathing', difficult: 'Struggling to breathe' },
  bleeding: { heavy: 'Heavy bleeding', yes: 'Bleeding', no: 'No bleeding' },
};

export function valueText(field: FieldKey, value: string | null): string {
  if (value === null) return '';
  if (field === 'patients') return value === '1' ? '1 person' : `${value} people`;
  return VALUE_TEXT[field]?.[value] ?? value;
}

export function fieldIcon(field: FieldKey, value: string | null): string {
  if (field === 'incident') {
    if (value === 'cardiac') return 'heart';
    if (value === 'labour') return 'labour';
    if (value === 'burn') return 'burn';
    if (value === 'choking') return 'choking';
    return 'incident';
  }
  return field;
}

export const PROTOCOL_ICON: Record<string, string> = {
  'not-breathing-cpr': 'cpr',
  choking: 'choking',
  'severe-bleeding': 'bleeding',
  'unconscious-breathing': 'conscious',
  labour: 'labour',
  burns: 'burn',
};

export const LANG_NAME: Record<Lang, string> = { hi: 'Hindi', gu: 'Gujarati', en: 'English', mix: 'Mixed' };

export const URGENCY_TEXT = { CRITICAL: 'Critical', SERIOUS: 'Serious', STABLE: 'Stable', ASSESSING: 'Assessing' } as const;
