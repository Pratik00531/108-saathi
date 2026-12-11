import { useState } from 'react';
import type { LocationClaim, LocationPicture } from '../engine/locationModel';
import { handoffStatus, latestVersion, STATUS_TEXT, type HandoffAction, type HandoffState, type PinVersion } from '../engine/handoff';
import { AREA_GEO, MAP_BOUNDS, geoFor } from '../data/areaGeo';

const W = 340;
const H = 300;
const PX_PER_KM = H / ((MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat) * 111);
const x = (lng: number) => ((lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * W;
const y = (lat: number) => ((MAP_BOUNDS.maxLat - lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * H;
const toLatLng = (px: number, py: number) => ({
  lng: MAP_BOUNDS.minLng + (px / W) * (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng),
  lat: MAP_BOUNDS.maxLat - (py / H) * (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat),
});

const ROLE_COLOR = { caller: 'var(--blue)', incident: 'var(--signal)', unassigned: 'var(--muted)' } as const;

function AreaShapes({ claim }: { claim: LocationClaim }) {
  const color = ROLE_COLOR[claim.role];
  const ambiguous = claim.precision === 'ambiguous';
  return (
    <g>
      {claim.areas.map((a) => {
        const g = geoFor(a);
        if (!g) return null;
        return (
          <g key={a}>
            <circle
              cx={x(g.lng)}
              cy={y(g.lat)}
              r={g.radiusKm * PX_PER_KM}
              fill={color}
              fillOpacity={ambiguous ? 0.06 : 0.14}
              stroke={ambiguous ? 'var(--amber)' : color}
              strokeWidth={2}
              strokeDasharray={ambiguous ? '5 4' : undefined}
            />
            <text x={x(g.lng)} y={y(g.lat) - g.radiusKm * PX_PER_KM - 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={color}>
              {claim.role === 'caller' ? 'Caller' : claim.role === 'incident' ? 'Incident' : '?'}: {a}
              {ambiguous ? ' (unsure)' : ''}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Pin({ v, label }: { v: PinVersion; label: string }) {
  const g = v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : v.areas[0] ? geoFor(v.areas[0]) : null;
  if (!g) return null;
  const px = x(g.lng);
  const py = y(g.lat);
  return (
    <g>
      <path d={`M${px} ${py} l-8 -16 a9 9 0 1 1 16 0 z`} fill="var(--ink)" />
      <text x={px} y={py - 17} textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff">
        {label}
      </text>
    </g>
  );
}

function MiniMap({ picture, pin, draft, onPick }: { picture?: LocationPicture; pin: PinVersion | null; draft?: { lat: number; lng: number } | null; onPick?: (p: { lat: number; lng: number }) => void }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="loc-map"
      role="img"
      aria-label="Offline area map of Ahmedabad (approximate areas)"
      onClick={(e) => {
        if (!onPick) return;
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        onPick(toLatLng(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H));
      }}
    >
      <rect width={W} height={H} fill="#eef1ee" />
      {/* Sabarmati river (schematic) */}
      <path d={`M${x(72.588)} 0 C ${x(72.583)} ${y(23.07)}, ${x(72.575)} ${y(23.03)}, ${x(72.568)} ${y(23.0)} S ${x(72.56)} ${y(22.95)}, ${x(72.555)} ${H}`} stroke="#9cc3d9" strokeWidth="6" fill="none" />
      {Object.entries(AREA_GEO).map(([name, g]) => (
        <g key={name}>
          <circle cx={x(g.lng)} cy={y(g.lat)} r={1.8} fill="#9aa3a8" />
          <text x={x(g.lng) + 3} y={y(g.lat) + 3} fontSize="7.5" fill="#8a9398">
            {name.replace(' Hospital', ' H.').replace('Civil Hospital Asarwa', 'Civil H.')}
          </text>
        </g>
      ))}
      {picture?.unassigned && <AreaShapes claim={picture.unassigned} />}
      {picture?.caller && <AreaShapes claim={picture.caller} />}
      {picture?.incident && <AreaShapes claim={picture.incident} />}
      {draft && <circle cx={x(draft.lng)} cy={y(draft.lat)} r={6} fill="none" stroke="var(--ink)" strokeWidth={2} strokeDasharray="3 2" />}
      {pin && <Pin v={pin} label={`v${pin.version}`} />}
    </svg>
  );
}

function ClaimRow({ c }: { c: LocationClaim }) {
  return (
    <li className={`claim ${c.role} ${c.precision === 'ambiguous' ? 'unsure' : ''}`}>
      <b>{c.role === 'caller' ? 'Caller is at' : c.role === 'incident' ? (c.derivedFrom ? 'Incident (caller at scene)' : 'Incident at') : 'Not clear whose place'}</b>{' '}
      {c.areas.join(' / ') || 'no area'}
      {c.landmark ? ` · ${c.landmark}` : ''}
      <q>{c.snippet}</q>
      {c.reasons.length > 0 && <span className="why">{c.reasons.join(' · ')}</span>}
    </li>
  );
}

export function HandoffPanel({
  picture,
  handoff,
  send,
  onFeedback,
  onCallerAtScene,
  compact = false,
}: {
  compact?: boolean;
  picture: LocationPicture;
  handoff: HandoffState;
  send: (a: HandoffAction) => void;
  onFeedback: (m: string) => void;
  onCallerAtScene: () => void;
}) {
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [checkedWithCaller, setCheckedWithCaller] = useState(false);
  const pinLabel = (a: string) => (geoFor(a) ? a : `${a} (no map pin)`);
  const uncertain = picture.uncertainChange;
  const uncertainNote = uncertain && (
    <p className="loc-ask uncertain-change">
      Caller may have said another place: <q>{uncertain.snippet}</q> ({uncertain.reasons.join('; ') || 'unclear'}). Nothing changed. Confirm
      with the caller first.
    </p>
  );
  const latest = latestVersion(handoff);
  const status = handoffStatus(handoff);
  const inc = picture.incident;
  const crewPin = handoff.versions.find((v) => v.version === handoff.crewHasVersion) ?? null;

  const dispatchWith = (area: string) => {
    if (!inc) return;
    const g = geoFor(area);
    send({
      type: 'DISPATCH',
      at: Date.now(),
      pin: { areas: [area], landmark: inc.landmark, lat: draft?.lat ?? g?.lat ?? null, lng: draft?.lng ?? g?.lng ?? null, sourceLineId: inc.lineId, sourceSnippet: inc.snippet },
    });
    setDraft(null);
    onFeedback(`Sent v1 to crew: ${area}${inc.landmark ? ' · ' + inc.landmark : ''}.`);
  };
  const approveWith = (area: string) => {
    const g = geoFor(area);
    send({ type: 'APPROVE', at: Date.now(), areas: [area], lat: draft?.lat ?? g?.lat ?? null, lng: draft?.lng ?? g?.lng ?? null });
    setDraft(null);
    onFeedback(`Correction approved and sent as v${(latest?.version ?? 0) + 1}.`);
  };

  const proposalBlock = (
    <>
      {handoff.proposal && (
        <div className="proposal">
          <b>Caller changed the location after dispatch</b>
          <q>{handoff.proposal.snippet}</q>
          <div className="loc-actions">
            {handoff.proposal.areas.map((a) => (
              <button key={a} type="button" onClick={() => approveWith(a)}>
                Approve: {pinLabel(a)}
                {handoff.proposal!.landmark ? ` · ${handoff.proposal!.landmark}` : ''}
              </button>
            ))}
            <button type="button" onClick={() => send({ type: 'REJECT', at: Date.now() })}>
              Keep v{latest?.version}
            </button>
          </div>
        </div>
      )}
    </>
  );
  const crewBlock = (
    <>
      <div className={`crew ${handoff.crewOnline ? '' : 'offline'}`}>
        <div className="crew-head">
          <b>Crew tablet (simulated)</b>
          <button type="button" onClick={() => send({ type: handoff.crewOnline ? 'CREW_OFFLINE' : 'CREW_ONLINE', at: Date.now() })}>
            {handoff.crewOnline ? 'Simulate network loss' : 'Reconnect'}
          </button>
        </div>
        {crewPin ? (
          <>
            <p>
              <b>v{crewPin.version}</b> {crewPin.areas.join(' / ')}
              {crewPin.landmark ? ` · ${crewPin.landmark}` : ''}
            </p>
            <button
              type="button"
              disabled={!handoff.crewOnline || handoff.crewAckedVersion === crewPin.version}
              onClick={() => send({ type: 'CREW_ACK', version: crewPin.version, at: Date.now() })}
            >
              {handoff.crewAckedVersion === crewPin.version ? `Acknowledged v${crewPin.version}` : 'Tap: location received'}
            </button>
          </>
        ) : (
          <p>No job yet.</p>
        )}
        {!handoff.crewOnline && <p className="why">No network — this screen may be out of date.</p>}
      </div>

    </>
  );

  if (compact && latest && !expanded) {
    return (
      <section className="handoff compact" aria-label="Location and crew handoff">
        <div className={`loc-strip ${status}`} role="status">
          <span className="where">
            Location v{latest.version}: {latest.areas.join(' / ')}
            {latest.landmark ? ` · ${latest.landmark}` : ''}
          </span>
          <span className="st">{STATUS_TEXT[status]}</span>
          <button type="button" onClick={() => setExpanded(true)}>
            Show map
          </button>
        </div>
        {proposalBlock}
        {uncertainNote}
        <div className="crew-row">
          <span>
            Crew tablet (simulated): {handoff.crewOnline ? 'online' : 'offline'}, showing v{handoff.crewHasVersion ?? '–'}
          </span>
          <button type="button" onClick={() => send({ type: handoff.crewOnline ? 'CREW_OFFLINE' : 'CREW_ONLINE', at: Date.now() })}>
            {handoff.crewOnline ? 'Simulate network loss' : 'Reconnect'}
          </button>
          {crewPin && handoff.crewOnline && handoff.crewAckedVersion !== crewPin.version && (
            <button type="button" onClick={() => send({ type: 'CREW_ACK', version: crewPin.version, at: Date.now() })}>
              Crew: location received
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="handoff" aria-label="Location and crew handoff">
      {compact && (
        <button type="button" className="quiet" onClick={() => setExpanded(false)}>
          Hide map, back to patient care
        </button>
      )}
      <p className="demo-flag">DEMO — simulated crew. Not connected to real ambulances. Map areas are approximate.</p>
      <div className={`handoff-status ${status}`} role="status">
        {STATUS_TEXT[status]}
        {latest && ` · latest v${latest.version}, crew screen v${handoff.crewHasVersion ?? '–'}, acknowledged v${handoff.crewAckedVersion ?? '–'}`}
      </div>
      <h2 className="col-title">Where is it?</h2>
      <MiniMap picture={picture} pin={latest} draft={draft} onPick={setDraft} />
      <p className="map-hint">Circles = area only. Exact pin only after you confirm. Tap the map to place a precise pin first.</p>
      <ul className="claims">
        {picture.caller && <ClaimRow c={picture.caller} />}
        {picture.incident && <ClaimRow c={picture.incident} />}
        {picture.unassigned && <ClaimRow c={picture.unassigned} />}
        {!picture.caller && !picture.incident && !picture.unassigned && <li className="claim">No location heard yet.</li>}
      </ul>
      {picture.asks.map((a) => (
        <p key={a} className="loc-ask">
          {a}
        </p>
      ))}

      {uncertainNote}

      {!inc && picture.caller && (
        <div className="loc-actions">
          <button type="button" onClick={onCallerAtScene}>
            Caller confirmed: with the patient
          </button>
        </div>
      )}

      {!latest && inc && (
        <div className="loc-actions">
          {(inc.precision === 'ambiguous' || inc.unclear) && (
            <label className="why check-caller">
              <input type="checkbox" checked={checkedWithCaller} onChange={(e) => setCheckedWithCaller(e.target.checked)} /> Not clear yet (
              {inc.reasons.join('; ')}). I checked with the caller.
            </label>
          )}
          {inc.areas.map((a) => (
            <button
              key={a}
              type="button"
              disabled={(inc.precision === 'ambiguous' || Boolean(inc.unclear)) && !checkedWithCaller}
              onClick={() => dispatchWith(a)}
            >
              Confirm pin: {pinLabel(a)} &amp; send to crew
            </button>
          ))}
        </div>
      )}

{proposalBlock}


      {crewBlock}

      <details className="handoff-log">
        <summary>Handoff record ({handoff.log.length})</summary>
        <ol>
          {handoff.log.map((l, i) => (
            <li key={i}>
              <time>{new Date(l.at).toLocaleTimeString()}</time> {l.text}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
