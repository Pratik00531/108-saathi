import { useEffect, useMemo, useRef, useState } from 'react';
import type { LocationClaim, LocationPicture } from '../engine/locationModel';
import type { MultiVictimSummary } from '../engine/multiVictim';
import type { CaseFields, Urgency } from '../engine/types';
import { handoffStatus, latestVersion, STATUS_TEXT, type HandoffAction, type HandoffState, type PinVersion } from '../engine/handoff';
import { buildDispatchPlan, type UnitTier } from '../data/emsFleet';
import {
  AREA_GEO,
  INDIA_OUTLINE,
  INDIA_OVERVIEW_CITIES,
  geoFor,
  registerRuntimeGeo,
  type AreaGeo,
} from '../data/areaGeo';

const W = 340;
const H = 300;
const TILE_SIZE = 256;

function project(lat: number, lng: number, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const wx = ((lng + 180) / 360) * scale;
  const wy = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
  return { wx, wy };
}

function unproject(wx: number, wy: number, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const lng = (wx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

function pxPerKm(lat: number, zoom: number): number {
  const metersPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (TILE_SIZE * 2 ** zoom);
  return 1000 / Math.max(metersPerPx, 1);
}

interface Viewport {
  centerLat: number;
  centerLng: number;
  zoom: number;
}

const INDIA_OVERVIEW: Viewport = { centerLat: 22.0, centerLng: 79.0, zoom: 3.9 };

function computeViewport(
  picture: LocationPicture | undefined,
  pin: PinVersion | null,
  draft: { lat: number; lng: number } | null | undefined,
  zoomDelta: number,
  forceIndia: boolean,
): Viewport {
  if (forceIndia) return { ...INDIA_OVERVIEW, zoom: Math.max(3.5, Math.min(15, INDIA_OVERVIEW.zoom + zoomDelta)) };
  const pts: { lat: number; lng: number; radiusKm: number }[] = [];
  const pushGeo = (g: AreaGeo | null) => {
    if (g) pts.push({ lat: g.lat, lng: g.lng, radiusKm: g.radiusKm });
  };
  for (const claim of [picture?.unassigned, picture?.caller, picture?.incident]) {
    if (!claim) continue;
    for (const a of claim.areas) pushGeo(geoFor(a));
    if (!claim.areas.length && claim.landmark) pushGeo(geoFor(claim.landmark));
  }
  if (pin) {
    if (pin.lat !== null && pin.lng !== null) pts.push({ lat: pin.lat, lng: pin.lng, radiusKm: 1.5 });
    else if (pin.areas[0]) pushGeo(geoFor(pin.areas[0]));
  }
  if (draft) pts.push({ lat: draft.lat, lng: draft.lng, radiusKm: 1.5 });

  let base: Viewport;
  if (!pts.length) {
    base = INDIA_OVERVIEW;
  } else if (pts.length === 1) {
    const r = pts[0].radiusKm;
    const z = r <= 1.5 ? 12.6 : r <= 3.0 ? 11.8 : r <= 7.0 ? 10.8 : 9.8;
    base = { centerLat: pts[0].lat, centerLng: pts[0].lng, zoom: z };
  } else {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;
    let fitZoom = 12.5;
    for (let z = 12.5; z >= 4.0; z -= 0.25) {
      const tl = project(maxLat, minLng, z);
      const br = project(minLat, maxLng, z);
      if (br.wx - tl.wx <= W - 90 && br.wy - tl.wy <= H - 80) {
        fitZoom = z;
        break;
      }
      fitZoom = z;
    }
    base = { centerLat, centerLng, zoom: fitZoom };
  }

  return {
    centerLat: base.centerLat,
    centerLng: base.centerLng,
    zoom: Math.max(3.5, Math.min(15, base.zoom + zoomDelta)),
  };
}

const ROLE_COLOR = { caller: 'var(--blue)', incident: 'var(--signal)', unassigned: 'var(--muted)' } as const;

type Projector = {
  sx: (lat: number, lng: number) => { x: number; y: number };
  rKm: (lat: number, km: number) => number;
};

function AreaShapes({ claim, proj }: { claim: LocationClaim; proj: Projector }) {
  const color = ROLE_COLOR[claim.role];
  const ambiguous = claim.precision === 'ambiguous';
  const entries = claim.areas.length
    ? claim.areas.map((a) => ({ label: a, g: geoFor(a) }))
    : claim.landmark
      ? [{ label: claim.landmark, g: geoFor(claim.landmark) }]
      : [];
  return (
    <g>
      {entries.map(({ label, g }) => {
        if (!g) return null;
        const pt = proj.sx(g.lat, g.lng);
        const rPx = Math.max(8, Math.min(110, proj.rKm(g.lat, g.radiusKm)));
        return (
          <g key={label}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r={rPx}
              fill={color}
              fillOpacity={ambiguous ? 0.08 : 0.16}
              stroke={ambiguous ? 'var(--amber)' : color}
              strokeWidth={2}
              strokeDasharray={ambiguous ? '5 4' : undefined}
            />
            <text
              x={pt.x}
              y={pt.y - rPx - 4}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill={color}
              stroke="#fff"
              strokeWidth="2.5"
              paintOrder="stroke"
            >
              {claim.role === 'caller' ? 'Caller' : claim.role === 'incident' ? 'Incident' : '?'}: {label}
              {ambiguous ? ' (unsure)' : ''}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Pin({ v, label, proj }: { v: PinVersion; label: string; proj: Projector }) {
  const g = v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : v.areas[0] ? geoFor(v.areas[0]) : null;
  if (!g) return null;
  const pt = proj.sx(g.lat, g.lng);
  return (
    <g>
      <path d={`M${pt.x} ${pt.y} l-8 -16 a9 9 0 1 1 16 0 z`} fill="var(--ink)" />
      <text x={pt.x} y={pt.y - 17} textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff">
        {label}
      </text>
    </g>
  );
}

function MiniMap({
  picture,
  pin,
  draft,
  onPick,
}: {
  picture?: LocationPicture;
  pin: PinVersion | null;
  draft?: { lat: number; lng: number } | null;
  onPick?: (p: { lat: number; lng: number }) => void;
}) {
  const [zoomDelta, setZoomDelta] = useState(0);
  const [forceIndia, setForceIndia] = useState(false);
  const [loadedTiles, setLoadedTiles] = useState(0);
  const [failedTiles, setFailedTiles] = useState<Record<string, true>>({});

  const focusSig = [
    picture?.incident?.id ?? '',
    picture?.caller?.id ?? '',
    picture?.unassigned?.id ?? '',
    pin?.version ?? '',
  ].join('|');

  useEffect(() => {
    setZoomDelta(0);
    setForceIndia(false);
  }, [focusSig]);

  const view = useMemo(
    () => computeViewport(picture, pin, draft, zoomDelta, forceIndia),
    [picture, pin, draft, zoomDelta, forceIndia],
  );

  const centerWorld = useMemo(() => project(view.centerLat, view.centerLng, view.zoom), [view]);

  const proj: Projector = useMemo(
    () => ({
      sx: (lat: number, lng: number) => {
        const p = project(lat, lng, view.zoom);
        return { x: W / 2 + (p.wx - centerWorld.wx), y: H / 2 + (p.wy - centerWorld.wy) };
      },
      rKm: (lat: number, km: number) => km * pxPerKm(lat, view.zoom),
    }),
    [centerWorld, view.zoom],
  );

  // Visible Esri World Street Map tiles (zero-key progressive layer; falls back silently to SVG if offline)
  const tileZoom = Math.max(4, Math.min(16, Math.round(view.zoom)));
  const tiles = useMemo(() => {
    const scaleRatio = 2 ** (view.zoom - tileZoom);
    const tilePxInView = TILE_SIZE * scaleRatio;
    const leftWorld = (centerWorld.wx - W / 2) / scaleRatio;
    const rightWorld = (centerWorld.wx + W / 2) / scaleRatio;
    const topWorld = (centerWorld.wy - H / 2) / scaleRatio;
    const bottomWorld = (centerWorld.wy + H / 2) / scaleRatio;
    const maxTileIdx = 2 ** tileZoom - 1;
    const txMin = Math.max(0, Math.floor(leftWorld / TILE_SIZE));
    const txMax = Math.min(maxTileIdx, Math.floor(rightWorld / TILE_SIZE));
    const tyMin = Math.max(0, Math.floor(topWorld / TILE_SIZE));
    const tyMax = Math.min(maxTileIdx, Math.floor(bottomWorld / TILE_SIZE));
    const out: { key: string; url: string; leftPct: number; topPct: number; wPct: number; hPct: number }[] = [];
    for (let tx = txMin; tx <= txMax; tx++) {
      for (let ty = tyMin; ty <= tyMax; ty++) {
        const leftSvg = W / 2 + tx * tilePxInView - centerWorld.wx;
        const topSvg = H / 2 + ty * tilePxInView - centerWorld.wy;
        const key = `${tileZoom}/${tx}/${ty}`;
        out.push({
          key,
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${tileZoom}/${ty}/${tx}`,
          leftPct: (leftSvg / W) * 100,
          topPct: (topSvg / H) * 100,
          wPct: (tilePxInView / W) * 100,
          hPct: (tilePxInView / H) * 100,
        });
      }
    }
    return out.slice(0, 12);
  }, [centerWorld, tileZoom, view.zoom]);

  const indiaPath = useMemo(() => {
    const pts = INDIA_OUTLINE.map(([lat, lng]) => {
      const p = proj.sx(lat, lng);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    });
    return `M${pts.join(' L')} Z`;
  }, [proj]);

  const sabarmatiPath = useMemo(() => {
    if (view.zoom < 9.5) return null;
    const p1 = proj.sx(23.1, 72.588);
    const c1 = proj.sx(23.07, 72.583);
    const c2 = proj.sx(23.03, 72.575);
    const p2 = proj.sx(23.0, 72.568);
    const c3 = proj.sx(22.95, 72.56);
    const p3 = proj.sx(22.91, 72.555);
    if (p2.x < -80 || p2.x > W + 80 || p2.y < -80 || p2.y > H + 80) return null;
    return `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} S ${c3.x.toFixed(1)} ${c3.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;
  }, [proj, view.zoom]);

  const visibleLabels = useMemo(() => {
    const names = view.zoom <= 6.5 ? INDIA_OVERVIEW_CITIES : Object.keys(AREA_GEO);
    const out: { name: string; x: number; y: number }[] = [];
    for (const name of names) {
      const g = AREA_GEO[name];
      if (!g) continue;
      if (view.zoom > 6.5 && view.zoom < 10.5 && g.parentCity) continue; // at city/state zoom show cities cleanly, not 100 ward labels
      const p = proj.sx(g.lat, g.lng);
      if (p.x >= 8 && p.x <= W - 28 && p.y >= 10 && p.y <= H - 8) {
        out.push({ name, x: p.x, y: p.y });
      }
      if (out.length >= 42) break;
    }
    return out;
  }, [proj, view.zoom]);

  const hasTiles = loadedTiles > 0;

  return (
    <div className="loc-map-wrap">
      <div className="loc-tiles" aria-hidden="true">
        {tiles.map(
          (t) =>
            !failedTiles[t.key] && (
              <img
                key={t.key}
                src={t.url}
                alt=""
                referrerPolicy="origin"
                onLoad={() => setLoadedTiles((n) => n + 1)}
                onError={() => setFailedTiles((prev) => (prev[t.key] ? prev : { ...prev, [t.key]: true }))}
                style={{
                  left: `${t.leftPct}%`,
                  top: `${t.topPct}%`,
                  width: `${t.wPct}%`,
                  height: `${t.hPct}%`,
                }}
              />
            ),
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`loc-map ${hasTiles ? 'with-tiles' : ''}`}
        role="img"
        aria-label="All-India hybrid area map (offline vector base with live tiles when online; approximate areas only)"
        onClick={(e) => {
          if (!onPick) return;
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const sx = ((e.clientX - r.left) / r.width) * W;
          const sy = ((e.clientY - r.top) / r.height) * H;
          onPick(unproject(centerWorld.wx + (sx - W / 2), centerWorld.wy + (sy - H / 2), view.zoom));
        }}
      >
        <rect width={W} height={H} fill={hasTiles ? 'transparent' : '#eef1ee'} />
        <path
          d={indiaPath}
          fill={hasTiles ? 'none' : '#e1e7e1'}
          stroke={hasTiles ? 'none' : '#b7c3b8'}
          strokeWidth={1.4}
        />
        {sabarmatiPath && !hasTiles && <path d={sabarmatiPath} stroke="#9cc3d9" strokeWidth="6" fill="none" />}
        {!hasTiles &&
          visibleLabels.map((pt) => (
            <g key={pt.name}>
              <circle cx={pt.x} cy={pt.y} r={1.8} fill="#7e888d" />
              <text x={pt.x + 3} y={pt.y + 3} fontSize="7.5" fill="#6b7479">
                {pt.name.replace(' Hospital', ' H.').replace('Civil Hospital Asarwa', 'Civil H.')}
              </text>
            </g>
          ))}
        {picture?.unassigned && <AreaShapes claim={picture.unassigned} proj={proj} />}
        {picture?.caller && <AreaShapes claim={picture.caller} proj={proj} />}
        {picture?.incident && <AreaShapes claim={picture.incident} proj={proj} />}
        {draft &&
          (() => {
            const d = proj.sx(draft.lat, draft.lng);
            return <circle cx={d.x} cy={d.y} r={6} fill="none" stroke="var(--ink)" strokeWidth={2} strokeDasharray="3 2" />;
          })()}
        {pin && <Pin v={pin} label={`v${pin.version}`} proj={proj} />}
      </svg>
      <div className="loc-map-controls" onClick={(e) => e.stopPropagation()}>
        <span className="loc-map-mode">{hasTiles ? 'All-India · live' : 'All-India · offline'}</span>
        <button type="button" aria-label="Zoom in map" onClick={() => setZoomDelta((d) => Math.min(6, d + 1))}>
          +
        </button>
        <button type="button" aria-label="Zoom out map" onClick={() => setZoomDelta((d) => Math.max(-6, d - 1))}>
          −
        </button>
        <button type="button" aria-label="Show full India map" onClick={() => setForceIndia((v) => !v)}>
          {forceIndia ? 'Focus' : 'India'}
        </button>
      </div>
    </div>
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
  fields,
  urgency,
  preferredUnit = null,
  onSelectUnit,
  multiVictim,
  compact = false,
}: {
  compact?: boolean;
  picture: LocationPicture;
  handoff: HandoffState;
  send: (a: HandoffAction) => void;
  onFeedback: (m: string) => void;
  onCallerAtScene: () => void;
  fields?: CaseFields;
  urgency?: Urgency;
  preferredUnit?: UnitTier | null;
  onSelectUnit?: (u: UnitTier) => void;
  multiVictim?: MultiVictimSummary;
}) {
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [checkedWithCaller, setCheckedWithCaller] = useState(false);
  const [geoVersion, setGeoVersion] = useState(0);
  const triedGeo = useRef<Set<string>>(new Set());

  // Optional online India-only fallback lookup for unlisted towns/landmarks (fails silently when offline).
  useEffect(() => {
    const queries: string[] = [];
    for (const c of [picture.incident, picture.caller, picture.unassigned]) {
      if (!c) continue;
      for (const a of c.areas) {
        if (!geoFor(a)) queries.push(a);
      }
      if (!c.areas.length && c.landmark && !geoFor(c.landmark)) {
        queries.push(c.landmark.replace(/\s*·\s*/g, ', '));
      }
    }
    const pending = [...new Set(queries)].filter((q) => !triedGeo.current.has(q.toLowerCase()));
    if (!pending.length) return;

    let cancelled = false;
    for (const q of pending.slice(0, 2)) {
      triedGeo.current.add(q.toLowerCase());
      fetch(`/api/geocode?q=${encodeURIComponent(q)}`)
        .then((r) => (r && r.ok ? r.json() : null))
        .then((d: { found?: boolean; lat?: number; lng?: number; radiusKm?: number } | null) => {
          if (cancelled || !d?.found || typeof d.lat !== 'number' || typeof d.lng !== 'number') return;
          registerRuntimeGeo(q, { lat: d.lat, lng: d.lng, radiusKm: d.radiusKm ?? 2.5 });
          setGeoVersion((v) => v + 1);
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [picture]);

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
  const previewArea = inc?.areas[0] ?? picture.caller?.areas[0] ?? picture.unassigned?.areas[0] ?? null;
  const plan = useMemo(
    () => (previewArea ? buildDispatchPlan(previewArea, draft, fields, urgency, multiVictim) : null),
    [previewArea, draft, fields, urgency, multiVictim, geoVersion],
  );
  const activeTier: UnitTier = preferredUnit ?? plan?.recommendedTier ?? 'BLS';
  const activeUnit = plan ? (activeTier === 'ALS' ? plan.alsUnit : plan.blsUnit) : null;

  const dispatchWith = (area: string) => {
    if (!inc) return;
    const g = geoFor(area);
    const areaPlan = buildDispatchPlan(area, draft, fields, urgency, multiVictim);
    const tier: UnitTier = preferredUnit ?? areaPlan.recommendedTier;
    const unit = tier === 'ALS' ? areaPlan.alsUnit : areaPlan.blsUnit;
    send({
      type: 'DISPATCH',
      at: Date.now(),
      pin: {
        areas: [area],
        landmark: inc.landmark,
        lat: draft?.lat ?? g?.lat ?? null,
        lng: draft?.lng ?? g?.lng ?? null,
        sourceLineId: inc.lineId,
        sourceSnippet: inc.snippet,
        unitType: tier,
        unitCode: unit.code,
        baseName: unit.baseName,
        etaMin: unit.etaMin,
        hospitalName: areaPlan.hospital.name,
        hospitalKm: areaPlan.hospital.distanceKm,
        hospitalEtaMin: areaPlan.hospital.etaMin,
        patientCount: multiVictim?.total ?? 1,
        victimBreakdown: multiVictim?.tagLine ?? null,
        hospitalPreAlert: multiVictim?.hospitalPrepLine,
        backupUnitAdvised: multiVictim?.backupUnitAdvised ?? false,
      },
    });
    setDraft(null);
    onFeedback(
      `Sent v1 to ${tier} (${unit.code}, ~${unit.etaMin} min) & pre-alerted ${areaPlan.hospital.name}: ${area}${inc.landmark ? ' · ' + inc.landmark : ''}.`,
    );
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
              {crewPin.patientCount && crewPin.patientCount > 1
                ? ` · ${crewPin.patientCount} patients (${crewPin.victimBreakdown ?? 'multi-victim'})`
                : ''}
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
            {latest.unitType && (
              <b className={`unit-tag ${latest.unitType.toLowerCase()}`}>
                {latest.unitType}
                {latest.etaMin ? ` ~${latest.etaMin}m` : ''}
              </b>
            )}{' '}
            Location v{latest.version}: {latest.areas.join(' / ')}
            {latest.landmark ? ` · ${latest.landmark}` : ''}
            {latest.hospitalName ? ` · ER: ${latest.hospitalName}` : ''}
          </span>
          <span className="st">{STATUS_TEXT[status]}</span>
          <button type="button" onClick={() => setExpanded(true)}>
            Show map
          </button>
        </div>
        {latest.unitType && (
          <p className="caller-eta-line">
            <b>Tell caller:</b> “108 {latest.unitType} ambulance ({latest.unitCode}) sent — reaching in ~{latest.etaMin} min. Nearest ER:{' '}
            {latest.hospitalName}.”
          </p>
        )}
        {latest.hospitalName && latest.hospitalPreAlert && (
          <p className="er-prealert-line" data-testid="er-prealert">
            <b>ER Pre-Alert → {latest.hospitalName}:</b> {latest.hospitalPreAlert}
            {latest.patientCount && latest.patientCount > 1 ? ` (${latest.patientCount} patients: ${latest.victimBreakdown})` : ''}
            {latest.backupUnitAdvised ? ' · Backup BLS advised' : ''}
          </p>
        )}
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

  const hasAnyPlace = Boolean(latest || picture.incident || picture.caller || picture.unassigned);

  return (
    <section className="handoff" aria-label="Location and crew handoff">
      {compact && (
        <button type="button" className="quiet" onClick={() => setExpanded(false)}>
          Hide map, back to patient care
        </button>
      )}
      {hasAnyPlace && (
        <div className={`handoff-status ${status}`} role="status">
          {STATUS_TEXT[status]}
          {latest && ` · latest v${latest.version}, crew screen v${handoff.crewHasVersion ?? '–'}, acknowledged v${handoff.crewAckedVersion ?? '–'}`}
        </div>
      )}
      <h2 className="col-title">Location &amp; dispatch</h2>
      <MiniMap picture={picture} pin={latest} draft={draft} onPick={setDraft} />
      {(hasAnyPlace || draft) && <p className="map-hint">Area circle until confirmed · tap map for exact pin</p>}
      <ul className="claims">
        {picture.caller && <ClaimRow c={picture.caller} />}
        {picture.incident && <ClaimRow c={picture.incident} />}
        {picture.unassigned && <ClaimRow c={picture.unassigned} />}
        {!hasAnyPlace && <li className="claim muted-claim">Waiting for caller location…</li>}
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

      {!latest && plan && activeUnit && (
        <div className="dispatch-plan" aria-label="Ambulance and nearest hospital recommendation">
          <div className="plan-head">
            <span className={`tier-badge ${plan.recommendedTier.toLowerCase()}`}>
              {plan.recommendedTier} recommended · {plan.determinant}
            </span>
            <span className="plan-reason">{plan.reason}</span>
          </div>
          <div className="unit-choices" role="radiogroup" aria-label="Select ambulance tier">
            {(['ALS', 'BLS'] as const).map((tier) => {
              const u = tier === 'ALS' ? plan.alsUnit : plan.blsUnit;
              const selected = activeTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`unit-choice ${selected ? 'active' : ''} ${tier.toLowerCase()}`}
                  onClick={() => onSelectUnit?.(tier)}
                >
                  <b>
                    {tier} · ~{u.etaMin} min
                  </b>
                  <small>
                    {u.code} · {u.baseName} ({u.distanceKm.toFixed(1)} km)
                  </small>
                </button>
              );
            })}
          </div>
          <div className="er-hint">
            <b>Nearest ER:</b> {plan.hospital.name} ({plan.hospital.distanceKm.toFixed(1)} km · ~{plan.hospital.etaMin} min from scene)
            {multiVictim && (
              <div className="er-prep-sub">
                <b>Simultaneous ER pre-alert:</b> {multiVictim.hospitalPrepLine}
                {multiVictim.isMulti && multiVictim.tagLine ? ` (${multiVictim.total} patients: ${multiVictim.tagLine})` : ''}
              </div>
            )}
          </div>
          {plan.goldenHourNote && <div className="mci-hint">{plan.goldenHourNote}</div>}
          {multiVictim?.backupUnitAdvised && (
            <div className="mci-hint">
              Multi-victim alert ({multiVictim.total} people) — dispatch primary {activeTier} now &amp; stage backup BLS unit
            </div>
          )}
        </div>
      )}

      {latest?.unitType && (
        <p className="caller-eta-line">
          <b>Dispatched:</b> {latest.unitType} {latest.unitCode} ({latest.baseName}, ~{latest.etaMin} min ETA) · <b>Nearest ER:</b>{' '}
          {latest.hospitalName}
          {latest.hospitalPreAlert ? ` (${latest.hospitalPreAlert})` : ''}
        </p>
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
              Confirm pin: {pinLabel(a)} &amp; send {activeTier}
              {activeUnit ? ` (~${activeUnit.etaMin} min)` : ''}
            </button>
          ))}
        </div>
      )}

      {proposalBlock}

      <details className="crew-drawer" open={!handoff.crewOnline}>
        <summary>Simulated crew tablet &amp; log ({handoff.log.length})</summary>
        {crewBlock}
        {handoff.log.length > 0 && (
          <ol className="handoff-log-list">
            {handoff.log.map((l, i) => (
              <li key={i}>
                <time>{new Date(l.at).toLocaleTimeString()}</time> {l.text}
              </li>
            ))}
          </ol>
        )}
      </details>
    </section>
  );
}
