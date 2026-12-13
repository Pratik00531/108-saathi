import type { IncidentRecord } from '../engine/cluster';
import { valueText } from './labels';

/** Recent incidents from every desk (demo: every open tab). The board a supervisor would see. */
export function RecentIncidents({ incidents, currentId, linkedTo, now }: { incidents: IncidentRecord[]; currentId: string; linkedTo: string | null; now: number }) {
  const list = incidents.filter((r) => r.id !== currentId).slice(0, 4);
  if (!list.length) return null;
  return (
    <details className="recent" open={Boolean(linkedTo)} aria-label="Recent incidents on all desks">
      <summary className="recent-sum">Other desk incidents ({list.length})</summary>
      <ul>
        {list.map((r) => (
          <li key={r.id} className={r.id === linkedTo ? 'linked' : ''}>
            <b>#{r.id}</b>
            <span>{r.incident ? valueText('incident', r.incident) : 'Unknown'}</span>
            <span className="where">{[r.areas.join(' / '), r.landmark].filter(Boolean).join(' · ') || 'place not known'}</span>
            <small>
              {Math.round((now - r.updatedAt) / 60000) > 0 ? `${Math.round((now - r.updatedAt) / 60000)} min ago` : 'just now'}
              {r.dispatched ? ' · sent' : ''}
              {r.linkedCalls.length ? ` · +${r.linkedCalls.length} caller${r.linkedCalls.length > 1 ? 's' : ''}` : ''}
              {r.id === linkedTo ? ' · this call' : ''}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}
