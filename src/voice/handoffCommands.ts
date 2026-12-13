/** Voice/text commands for the simulated dispatch handoff. Returns null when the text is not a handoff command. */
import { normaliseCommand } from './commands';

export type HandoffIntent =
  | 'caller_at_scene'
  | 'dispatch'
  | 'select_als'
  | 'select_bls'
  | 'approve'
  | 'reject'
  | 'crew_offline'
  | 'crew_online'
  | 'crew_ack';

export function parseUnitPreference(raw: string): 'ALS' | 'BLS' | null {
  const t = normaliseCommand(raw);
  if (!t) return null;
  if (/\bals\b|advanced\s*life|icu\s*(ambulance|gaadi)|ventilator\s*(ambulance|gaadi)/.test(t)) return 'ALS';
  if (/\bbls\b|basic\s*life|basic\s*(ambulance|gaadi)/.test(t)) return 'BLS';
  return null;
}

export function parseHandoffCommand(raw: string): HandoffIntent | null {
  const t = normaliseCommand(raw);
  if (!t) return null;
  if (/caller\s*(scene|saath|sath|patient\s*ke\s*saath)|scene\s*pe\s*(hai|he)|patient\s*ke\s*saath\s*hai|(caller\s*(is\s*)?|caller's\s*)?(at|on)\s*(the\s*)?scene|(caller\s*(is\s*)?)?with\s*(the\s*)?patient/.test(t)) return 'caller_at_scene';
  if (/crew|gaadi|ambulance|એમ્બ્યુલન્સ/.test(t) && /offline|disconnect|network\s*gaya|band/.test(t)) return 'crew_offline';
  if (/crew|gaadi|ambulance/.test(t) && /online|reconnect|wapas|connect/.test(t)) return 'crew_online';
  if (/crew\s*(ack|acknowledge|confirm)|location\s*mil\s*gay|pin\s*mil\s*gay|લોકેશન\s*મળી/.test(t)) return 'crew_ack';
  if (/correction|naya\s*location|new\s*location|sudhaar/.test(t)) {
    if (/galat|reject|nahi|mat|purana\s*rakho|keep/.test(t)) return 'reject';
    if (/approve|confirm|bhejo|send|haan|theek|sahi|ok/.test(t)) return 'approve';
  }
  if (/(pin|location)\s*(confirm\s*)?(karke\s*)?(bhejo|send|dispatch)|\bdispatch\b|(als|bls|gaadi|ambulance)\s*bhejo|send\s*(als|bls|ambulance)|pin\s*confirm/.test(t)) return 'dispatch';
  const unit = parseUnitPreference(t);
  if (unit === 'ALS') return 'select_als';
  if (unit === 'BLS') return 'select_bls';
  return null;
}
