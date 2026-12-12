/**
 * Shared desk board (demo): recent incidents and landmark memory, kept in the browser and shared live
 * between tabs with BroadcastChannel, so two windows behave like two call-taker desks.
 * In production this is the CAD / control-room database. Storage can fail (private mode): every access is guarded.
 */
import type { IncidentRecord } from './cluster';
import type { LandmarkMemory } from './memory';

const INCIDENTS = 'saathi.incidents.v1';
const LANDMARKS = 'saathi.landmarks.v1';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: memory stays in this tab only */
  }
}

let channel: BroadcastChannel | null = null;
try {
  channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('saathi-desks') : null;
} catch {
  channel = null;
}

export function loadIncidents(now = Date.now()): IncidentRecord[] {
  return read<IncidentRecord[]>(INCIDENTS, []).filter((r) => r && typeof r.id === 'string' && now - r.updatedAt < MAX_AGE_MS);
}
export function saveIncident(rec: IncidentRecord) {
  const all = loadIncidents().filter((r) => r.id !== rec.id);
  all.unshift(rec);
  write(INCIDENTS, all.slice(0, 100));
  channel?.postMessage({ type: 'incidents' });
}
export function linkCall(incidentId: string, callId: string) {
  const all = loadIncidents().map((r) => (r.id === incidentId && !r.linkedCalls.includes(callId) ? { ...r, linkedCalls: [...r.linkedCalls, callId], updatedAt: Date.now() } : r));
  write(INCIDENTS, all);
  channel?.postMessage({ type: 'incidents' });
}
export function loadLandmarks(): LandmarkMemory {
  return read<LandmarkMemory>(LANDMARKS, []).filter((e) => e && typeof e.key === 'string' && typeof e.area === 'string');
}
export function saveLandmarks(mem: LandmarkMemory) {
  write(LANDMARKS, mem);
  channel?.postMessage({ type: 'landmarks' });
}
export function clearBoard() {
  write(INCIDENTS, []);
  write(LANDMARKS, []);
  channel?.postMessage({ type: 'incidents' });
  channel?.postMessage({ type: 'landmarks' });
}
export function onBoardChange(cb: () => void): () => void {
  const onMsg = () => cb();
  const onStorage = (e: StorageEvent) => (e.key === INCIDENTS || e.key === LANDMARKS) && cb();
  channel?.addEventListener('message', onMsg);
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    channel?.removeEventListener('message', onMsg);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}
