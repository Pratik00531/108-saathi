/**
 * Simulated post-dispatch handoff (DEMO ONLY — never connected to real ambulances).
 *
 * Rules:
 *  - Every location sent to the crew is an immutable, numbered version (v1, v2, ...).
 *  - A caller correction after dispatch becomes a PROPOSAL. Nothing reaches the crew until the
 *    dispatcher approves it.
 *  - The crew device only holds what was actually delivered to it. If it is offline, it keeps the
 *    old version and the dispatcher sees "Latest correction not acknowledged".
 *  - An acknowledgement only counts for the latest version. Acking an old version never turns green.
 */

export interface PinVersion {
  version: number;
  areas: string[];
  landmark: string | null;
  lat: number | null;
  lng: number | null;
  sourceLineId: string | null;
  sourceSnippet: string | null;
  approvedAt: number;
  unitType?: 'ALS' | 'BLS';
  unitCode?: string;
  baseName?: string;
  etaMin?: number;
  hospitalName?: string;
  hospitalKm?: number;
  hospitalEtaMin?: number;
  patientCount?: number;
  victimBreakdown?: string | null;
  hospitalPreAlert?: string;
  backupUnitAdvised?: boolean;
}

export interface CorrectionProposal {
  areas: string[];
  landmark: string | null;
  lineId: string;
  snippet: string;
  proposedAt: number;
}

export interface HandoffLogEntry {
  at: number;
  text: string;
}

export interface HandoffState {
  versions: PinVersion[];
  proposal: CorrectionProposal | null;
  crewOnline: boolean;
  crewHasVersion: number | null; // what is on the crew screen right now
  crewAckedVersion: number | null;
  /** Corrections the dispatcher rejected (lineId|snippet). They are never proposed again. */
  rejected: string[];
  log: HandoffLogEntry[];
}

export const proposalKey = (p: { lineId: string; snippet: string }) => `${p.lineId}|${p.snippet}`;

export type HandoffStatus = 'not_dispatched' | 'acked' | 'awaiting_ack' | 'crew_offline_stale' | 'crew_offline';

export type HandoffAction =
  | { type: 'DISPATCH'; pin: Omit<PinVersion, 'version' | 'approvedAt'>; at: number }
  | { type: 'PROPOSE'; proposal: CorrectionProposal }
  | { type: 'APPROVE'; lat: number | null; lng: number | null; at: number; areas?: string[] }
  | { type: 'REJECT'; at: number }
  | { type: 'CREW_OFFLINE'; at: number }
  | { type: 'CREW_ONLINE'; at: number }
  | { type: 'CREW_ACK'; version: number; at: number }
  | { type: 'RESET' };

export const initialHandoff = (): HandoffState => ({
  versions: [],
  proposal: null,
  crewOnline: true,
  crewHasVersion: null,
  crewAckedVersion: null,
  rejected: [],
  log: [],
});

export const latestVersion = (s: HandoffState): PinVersion | null => s.versions[s.versions.length - 1] ?? null;

const describe = (p: { areas: string[]; landmark: string | null }) =>
  [p.areas.join(' / ') || 'no area', p.landmark].filter(Boolean).join(' · ');

function deliver(s: HandoffState, at: number): HandoffState {
  const latest = latestVersion(s);
  if (!latest || !s.crewOnline || s.crewHasVersion === latest.version) return s;
  return { ...s, crewHasVersion: latest.version, log: [...s.log, { at, text: `v${latest.version} delivered to crew screen` }] };
}

export function handoffReducer(s: HandoffState, a: HandoffAction): HandoffState {
  switch (a.type) {
    case 'DISPATCH': {
      if (s.versions.length) return s; // already dispatched; further changes go through PROPOSE/APPROVE
      const v: PinVersion = { ...a.pin, version: 1, approvedAt: a.at };
      const unitNote = v.unitType
        ? ` [${v.unitType}${v.unitCode ? ' ' + v.unitCode : ''}${v.etaMin ? `, ~${v.etaMin} min` : ''}${v.hospitalName ? `, ER: ${v.hospitalName}` : ''}]`
        : '';
      const nextLog: HandoffLogEntry[] = [...s.log, { at: a.at, text: `Dispatcher sent v1: ${describe(v)}${unitNote}` }];
      if (v.hospitalName && v.hospitalPreAlert) {
        const ptSummary =
          v.patientCount && v.patientCount > 1
            ? ` (${v.patientCount} patients${v.victimBreakdown ? ': ' + v.victimBreakdown : ''})`
            : '';
        nextLog.push({
          at: a.at,
          text: `ER pre-alert sent to ${v.hospitalName} (simulated): ${v.hospitalPreAlert}${ptSummary}`,
        });
      }
      return deliver({ ...s, versions: [v], log: nextLog }, a.at);
    }
    case 'PROPOSE': {
      const latest = latestVersion(s);
      if (!latest) return s;
      const same = latest.areas.join('|') === a.proposal.areas.join('|') && (latest.landmark ?? '') === (a.proposal.landmark ?? '');
      if (same) return s;
      if (s.rejected.includes(proposalKey(a.proposal))) return s;
      if (s.proposal && s.proposal.lineId === a.proposal.lineId && s.proposal.snippet === a.proposal.snippet) return s;
      return { ...s, proposal: a.proposal, log: [...s.log, { at: a.proposal.proposedAt, text: `Caller correction heard: "${a.proposal.snippet}" (needs your approval)` }] };
    }
    case 'APPROVE': {
      const latest = latestVersion(s);
      if (!s.proposal || !latest) return s;
      const v: PinVersion = {
        version: latest.version + 1,
        areas: a.areas ?? s.proposal.areas,
        landmark: s.proposal.landmark,
        lat: a.lat,
        lng: a.lng,
        sourceLineId: s.proposal.lineId,
        sourceSnippet: s.proposal.snippet,
        approvedAt: a.at,
        unitType: latest.unitType,
        unitCode: latest.unitCode,
        baseName: latest.baseName,
        etaMin: latest.etaMin,
        hospitalName: latest.hospitalName,
        hospitalKm: latest.hospitalKm,
        hospitalEtaMin: latest.hospitalEtaMin,
        patientCount: latest.patientCount,
        victimBreakdown: latest.victimBreakdown,
        hospitalPreAlert: latest.hospitalPreAlert,
        backupUnitAdvised: latest.backupUnitAdvised,
      };
      return deliver(
        { ...s, versions: [...s.versions, v], proposal: null, log: [...s.log, { at: a.at, text: `Dispatcher approved v${v.version}: ${describe(v)}` }] },
        a.at,
      );
    }
    case 'REJECT':
      return s.proposal
        ? {
            ...s,
            rejected: [...s.rejected, proposalKey(s.proposal)],
            proposal: null,
            log: [...s.log, { at: a.at, text: `Dispatcher kept v${latestVersion(s)?.version ?? '?'} (rejected "${s.proposal.snippet}")` }],
          }
        : s;
    case 'CREW_OFFLINE':
      return s.crewOnline ? { ...s, crewOnline: false, log: [...s.log, { at: a.at, text: 'Crew device went offline (simulated)' }] } : s;
    case 'CREW_ONLINE':
      return s.crewOnline ? s : deliver({ ...s, crewOnline: true, log: [...s.log, { at: a.at, text: 'Crew device back online' }] }, a.at);
    case 'CREW_ACK': {
      const latest = latestVersion(s);
      if (!latest || !s.crewOnline) return s;
      if (a.version !== s.crewHasVersion) return s; // crew can only ack what is on its screen
      if (a.version !== latest.version) {
        return { ...s, log: [...s.log, { at: a.at, text: `Crew acknowledged OLD v${a.version}; latest is v${latest.version}` }] };
      }
      return { ...s, crewAckedVersion: a.version, log: [...s.log, { at: a.at, text: `Crew acknowledged v${a.version}` }] };
    }
    case 'RESET':
      return initialHandoff();
  }
}

export function handoffStatus(s: HandoffState): HandoffStatus {
  const latest = latestVersion(s);
  if (!latest) return 'not_dispatched';
  if (s.crewAckedVersion === latest.version) return 'acked';
  if (!s.crewOnline) return s.crewHasVersion !== latest.version ? 'crew_offline_stale' : 'crew_offline';
  return 'awaiting_ack';
}

export const STATUS_TEXT: Record<HandoffStatus, string> = {
  not_dispatched: 'Not dispatched yet',
  acked: 'Crew has the latest location',
  awaiting_ack: 'Latest location not acknowledged',
  crew_offline_stale: 'Latest correction NOT delivered — crew offline with an old location',
  crew_offline: 'Crew offline — latest not acknowledged',
};
