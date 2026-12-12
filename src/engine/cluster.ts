/**
 * Multi-call clustering — one incident, many callers.
 *
 * A bus overturns: 10 people call 108. Each call taker sees a "new" emergency and may send another
 * ambulance. Saathi compares the call in front of you with recent incidents from every desk and says
 * "this looks like the same incident as #87717, 3 min ago", so the call taker can add the new caller's
 * facts (how many injured?) instead of dispatching blindly. It never merges anything on its own.
 */
import { landmarkKey } from './memory';

export interface IncidentRecord {
  /** Call / tag number. */
  id: string;
  desk: string;
  startedAt: number;
  updatedAt: number;
  incident: string | null;
  areas: string[];
  landmark: string | null;
  patients: string | null;
  dispatched: boolean;
  /** Calls the dispatchers linked to this incident. */
  linkedCalls: string[];
}

export interface CurrentCallFacts {
  id: string;
  incident: string | null;
  areas: string[];
  landmark: string | null;
  /** Raw caller words, used for landmark overlap when no area is known yet. */
  callerText: string;
  at: number;
}

export interface ClusterMatch {
  record: IncidentRecord;
  score: number;
  reasons: string[];
  minutesAgo: number;
}

const COMPATIBLE: Record<string, string[]> = {
  accident: ['fall', 'burn'],
  fall: ['accident'],
  burn: ['accident', 'electrocution'],
  electrocution: ['burn'],
};

function tokenOverlap(a: string, b: string): string[] {
  const A = new Set(landmarkKey(a).split(' ').filter((t) => t.length >= 2));
  return [...new Set(landmarkKey(b).split(' '))].filter((t) => A.has(t));
}

const GENERIC = new Set(['gate', 'signal', 'mandir', 'road', 'school', 'hospital', 'station', 'bus', 'stand', 'stop', 'chowk', 'circle', 'market']);

export function matchIncident(records: IncidentRecord[], call: CurrentCallFacts, windowMin = 45): ClusterMatch | null {
  let best: ClusterMatch | null = null;
  for (const r of records) {
    if (r.id === call.id || r.linkedCalls.includes(call.id)) continue;
    const minutesAgo = (call.at - r.updatedAt) / 60000;
    if (minutesAgo < -1 || minutesAgo > windowMin) continue;

    const reasons: string[] = [];
    let score = 0;
    let placeMatch = false;
    const sharedArea = call.areas.find((a) => r.areas.includes(a));
    if (sharedArea) {
      score += 2;
      placeMatch = true;
      reasons.push(`same area: ${sharedArea}`);
    } else if (call.areas.length && r.areas.length) {
      continue; // both known and different: not the same place
    }
    if (r.landmark) {
      const shared = tokenOverlap(r.landmark, `${call.landmark ?? ''} ${call.callerText}`);
      const distinctive = shared.filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t));
      if (distinctive.length && shared.length >= 2) {
        score += 2;
        placeMatch = true;
        reasons.push(`same landmark: ${shared.join(' ')}`);
      }
    }
    if (!placeMatch) continue;
    if (call.incident && r.incident) {
      if (call.incident === r.incident) {
        score += 1;
        reasons.push(`same kind: ${r.incident}`);
      } else if (!(COMPATIBLE[call.incident] ?? []).includes(r.incident)) {
        score -= 2; // a labour call next to an accident is a different emergency
      }
    }
    if (minutesAgo <= 15) score += 1;
    if (score < 3) continue;
    if (!best || score > best.score) best = { record: r, score, reasons, minutesAgo: Math.max(0, Math.round(minutesAgo)) };
  }
  return best;
}
