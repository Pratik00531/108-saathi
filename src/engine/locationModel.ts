/**
 * Location picture for the live map — "no guessing" rules:
 *  1. Caller's own position and the incident position are separate claims.
 *     "Main Maninagar mein hoon, accident Isanpur mein hai" => caller=Maninagar, incident=Isanpur.
 *  2. A clause with no role cue is NOT silently assumed to be the incident; it stays "unassigned"
 *     and the dispatcher is asked whether the caller is at the scene.
 *  3. Ambiguity (two areas, confusable names, hedging, landmark without an area, unclear audio)
 *     never produces an area circle as if it were certain — precision becomes 'ambiguous'.
 *  4. The model never produces an exact pin. Only the dispatcher can confirm a pin.
 */
import type { TranscriptLine } from './types';
import { extractLandmarks, isUnclear, matchAreas } from './extractor';
import { collapseParentCities, matchContextualLocations } from './vocabulary';
import { HEDGE_RE, SELF_CORRECTION_RE, UNCERTAINTY_RETRACTION_RE } from './lexicon';
import { geoFor, matchIndiaPlaces, parentCityOf } from '../data/areaGeo';

export type LocationRole = 'caller' | 'incident' | 'unassigned';
export type LocationPrecision = 'area' | 'area+landmark' | 'ambiguous';

export interface LocationClaim {
  id: string;
  role: LocationRole;
  areas: string[];
  landmark: string | null;
  precision: LocationPrecision;
  reasons: string[];
  lineId: string;
  t: number;
  snippet: string;
  supersededBy: string | null;
  /** Set when the dispatcher (or the caller's answer) established that the caller is at the scene. */
  derivedFrom?: 'caller_at_scene' | 'dispatcher_confirmed';
  /** From a low-confidence / [unclear] line: never replaces a clear claim. */
  unclear?: boolean;
}

export interface LocationPicture {
  caller: LocationClaim | null;
  incident: LocationClaim | null;
  unassigned: LocationClaim | null;
  history: LocationClaim[];
  /** Questions the dispatcher should ask before trusting a pin. */
  asks: string[];
  /** A newer place was heard but it is unclear/ambiguous: show it, never act on it automatically. */
  uncertainChange: LocationClaim | null;
}

const CALLER_CUE =
  /\b(main|mai|mein|hum|ham)\b[^,.]{0,40}\b(hoon|hu|hun|hain|khada|khadi|baitha|baithi)\b|\bi\s*am\b|\bi'm\b|\bmera\s*ghar\b|\bmy\s*house\b|(मैं|हम)[^,.।]{0,40}(हूँ|हूं|हु|हैं)|(હું|અમે)[^,.]{0,40}(છું|છીએ)/i;
const INCIDENT_CUE =
  /\b(accident|hadsa|haadsa|ghatna|patient|papa|mummy|maa|dada|dadi|bhai|behen|wife|husband|beta|beti|woh|wo|unka|unki|gir|gire|gira|giri|takkar|aag|fire|ho\s*gaya|hua|pada|padi|incident|wahan|vahan)\b|दुर्घटना|हादसा|एक्सीडेंट|पापा|मम्मी|भाई|पेशेंट|मरीज|गिर|पड़ा|पड़े|पड़ी|हुआ|वो\s|अकस्मात|અકસ્માત|પપ્પા|પડ્યા|થયો/i;
const NEGATED_AREA = /([a-zऀ-૿]+(?:\s[a-zऀ-૿]+)?)\s+(nahi|nahin|nai|not|नहीं|નહીં|ના)\b/gi;

function splitClauses(text: string): string[] {
  return text
    .split(/[,.;!?।]|\s+(?:aur|lekin|par\s+(?=accident|patient|wo|woh)|but|and)\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function matchMapAreas(clause: string): string[] {
  return collapseParentCities([...new Set([...matchAreas(clause), ...matchIndiaPlaces(clause)])]);
}

function negatedAreas(clause: string): Set<string> {
  const out = new Set<string>();
  for (const m of clause.matchAll(NEGATED_AREA)) for (const a of matchMapAreas(m[1])) out.add(a);
  return out;
}

function roleOf(clause: string, fullLine: string): LocationRole {
  const callerCue = CALLER_CUE.test(clause);
  const incidentCue = INCIDENT_CUE.test(clause);
  if (callerCue && !incidentCue) return 'caller';
  if (incidentCue && !callerCue) return 'incident';
  if (callerCue && incidentCue) {
    // "main papa ke saath Isanpur mein hoon" -> caller is with patient: treat as incident (scene)
    return /\b(saath|sath|paas|pass|ke\s*saamne)\b|સાથે|साथ/i.test(clause) ? 'incident' : 'caller';
  }
  // No cue in this clause: inherit from whole utterance only if it is unambiguous there.
  const lineCaller = CALLER_CUE.test(fullLine);
  const lineIncident = INCIDENT_CUE.test(fullLine);
  if (lineIncident && !lineCaller) return 'incident';
  if (lineCaller && !lineIncident) return 'caller';
  return 'unassigned';
}

const WITH_PATIENT_Q = /(patient|mareez|unke|unki|uske|dard\w*)\s*(ke\s*)?(saath|sath|paas|pass)|with\s*(the\s*)?patient|at\s*the\s*scene|(દર્દી|એમની)\s*સાથે/i;
const YES_ANSWER = /^\s*(haan|han|ha|ji|jee|yes|yeah|haanji|હા|हाँ|हां)\b|\b(saath|sath)\s*(mein\s*)?(hi\s*)?(hoon|hu|hun|hain)\b|સાથે\s*(જ\s*)?છ/i;
/** When the caller says THEY had the accident ("मेरा accident हो गया", "मेरे साथ चार लोग थे", "we got into an accident"), their location IS the scene. */
const CALLER_IN_INCIDENT_RE =
  /\b(?:mera|humara|hamara|my|our)\s+accident\b|मेरा\s*(?:एक्सीडेंट|accident)|हमारा\s*(?:एक्सीडेंट|accident)|અમારો\s*અકસ્માત|મારો\s*અકસ્માત|\b(?:we\s+(?:got\s+into|had|met\s+with)|i\s+(?:have\s+)?(?:been\s+)?(?:got\s+into|had))\s+(?:an?\s+)?(?:accident|crash)\b|मेरे\s*साथ\s*(?:\S+\s+)?(?:लोग|दोस्त|पापा|मम्मी)/i;

export interface LocationOptions {
  /** Dispatcher confirmed (button or voice) that the caller is with the patient. */
  callerAtScene?: boolean;
  /** Location the dispatcher confirmed or typed on the incident tag; wins over anything heard. */
  dispatcherLocation?: { areas: string[]; landmark: string | null; text: string; afterT: number } | null;
}

export function deriveLocations(lines: TranscriptLine[], opts: LocationOptions = {}): LocationPicture {
  const history: LocationClaim[] = [];
  let n = 0;
  let pendingRole: LocationRole | null = null; // e.g. dispatcher asked "patient kahan hai?"
  let withPatientAsked = false;
  let callerAtScene = Boolean(opts.callerAtScene);

  for (const line of lines) {
    if (line.interim) continue;
    if (line.speaker === 'dispatcher') {
      withPatientAsked = WITH_PATIENT_Q.test(line.text);
      if (withPatientAsked) continue;
      if (/patient|mareez|accident|ghatna|kahan\s*hua|jagah\s*kaha|एक्सीडेंट|पेशेंट|मरीज|घटना|दर्दी|દર્દી|અકસ્માત|ક્યાં\s*થયું/i.test(line.text)) pendingRole = 'incident';
      else if (/aap\s*kahan|aap\s*kaha|tame\s*kya|आप\s*कहाँ|आप\s*कहां|તમે\s*ક્યાં|where\s*are\s*you/i.test(line.text)) pendingRole = 'caller';
      continue;
    }
    if (withPatientAsked && YES_ANSWER.test(line.text) && !isUnclear(line)) callerAtScene = true;
    if (!isUnclear(line) && CALLER_IN_INCIDENT_RE.test(line.text)) callerAtScene = true;
    withPatientAsked = false;
    const unclear = isUnclear(line);
      for (const clause of splitClauses(line.text)) {
      const neg = negatedAreas(clause);
      const areas = collapseParentCities(matchMapAreas(clause).filter((a) => !neg.has(a)));
      const landmarks = extractLandmarks(clause);
      if (!areas.length && !landmarks.length) continue;

      let role = roleOf(clause, line.text);
      if (role === 'unassigned' && pendingRole) role = pendingRole;

      // Same utterance: a follow-up parent city ("Koramangala, Bengaluru") confirms city context; never overwrite the specific locality.
      const prevSameLine = !unclear
        ? [...history].reverse().find((h) => h.lineId === line.id && h.role === role && !h.supersededBy)
        : undefined;
      if (prevSameLine && areas.length === 1 && prevSameLine.areas.some((a) => parentCityOf(a) === areas[0])) {
        if (landmarks.length && !prevSameLine.landmark) {
          prevSameLine.landmark = landmarks.join(' · ');
          prevSameLine.precision = prevSameLine.reasons.length ? 'ambiguous' : 'area+landmark';
        }
        continue;
      }

      const reasons: string[] = [];
      const ctx = matchContextualLocations(clause);
      if (ctx.ambiguous.length) reasons.push(`Sounds like ${ctx.ambiguous[0].candidates.join(' or ')}`);
      if (areas.length > 1) reasons.push(`More than one area named: ${areas.join(', ')}`);
      if (!areas.length) reasons.push('Landmark without an area');
      if (HEDGE_RE.test(clause) || UNCERTAINTY_RETRACTION_RE.test(clause)) reasons.push('Caller is not sure');
      if (unclear) reasons.push('Audio unclear');
      if (areas.some((a) => !geoFor(a))) reasons.push('Area is outside the demo map');

      const precision: LocationPrecision = reasons.length ? 'ambiguous' : landmarks.length ? 'area+landmark' : 'area';
      const claim: LocationClaim = {
        id: `loc-${++n}`,
        role,
        areas,
        landmark: landmarks.length ? landmarks.join(' · ') : null,
        precision,
        reasons,
        lineId: line.id,
        t: line.t,
        snippet: clause,
        supersededBy: null,
        unclear: unclear || undefined,
      };
      // A later CLEAR claim for the same role supersedes the earlier one (self-correction or update).
      // An unclear line never supersedes anything.
      if (!unclear) {
        for (const prev of history) {
          if (prev.role === role && !prev.supersededBy) prev.supersededBy = claim.id;
        }
      }
      // Landmark-only follow-up for the same role keeps the earlier area (e.g. "petrol pump ke saamne").
      if (!areas.length && !SELF_CORRECTION_RE.test(clause)) {
        const prevSame = [...history].reverse().find((h) => h.role === role && h.areas.length && !h.unclear);
        if (prevSame) {
          claim.areas = prevSame.areas;
          claim.reasons = claim.reasons.filter((r) => r !== 'Landmark without an area');
          claim.precision = claim.reasons.length ? 'ambiguous' : 'area+landmark';
        }
      }
      history.push(claim);
    }
    pendingRole = null;
  }

  const live = (role: LocationRole) => history.filter((h) => h.role === role && !h.supersededBy);
  // Prefer the newest clear claim; an unclear one is used only when nothing clear exists.
  const latest = (role: LocationRole) => {
    const c = live(role);
    return [...c].reverse().find((h) => !h.unclear) ?? c[c.length - 1] ?? null;
  };
  const caller = latest('caller');
  const unassigned = latest('unassigned');
  let incident = latest('incident');
  // Caller is confirmed to be at the scene and no separate incident place was given after that.
  const callerPlace = [caller, unassigned].filter(Boolean).sort((a, b) => b!.t - a!.t)[0] ?? null;
  if (callerAtScene && callerPlace && (!incident || callerPlace.t > incident.t)) {
    incident = { ...callerPlace, id: `${callerPlace.id}-scene`, role: 'incident', derivedFrom: 'caller_at_scene' };
  }
  const d = opts.dispatcherLocation;
  // Dispatcher's confirmed/typed location wins, unless the caller clearly gave a NEW incident place after it.
  const newerClear = incident && !incident.derivedFrom && !incident.unclear && incident.precision !== 'ambiguous' && d && incident.t > d.afterT;
  if (d && d.areas.length && !newerClear) {
    incident = {
      id: 'loc-dispatcher',
      role: 'incident',
      areas: d.areas,
      landmark: d.landmark,
      precision: d.landmark ? 'area+landmark' : 'area',
      reasons: [],
      lineId: 'dispatcher',
      t: Number.MAX_SAFE_INTEGER,
      snippet: d.text,
      supersededBy: null,
      derivedFrom: 'dispatcher_confirmed',
    };
  }
  // Newest incident-ish claim that is unclear/ambiguous and differs from what we trust.
  const newest = [...history].reverse().find((h) => h.role !== 'caller');
  const uncertainChange =
    newest && (newest.unclear || newest.precision === 'ambiguous') && newest !== incident && !sameLocation(newest, incident) ? newest : null;
  const asks: string[] = [];
  if (!incident && caller) asks.push('Ask: "Are you with the patient?" If yes, confirm "caller is at the scene".');
  if (!incident && unassigned) asks.push('Ask: "Is this your location or the incident location?"');
  if (incident?.precision === 'ambiguous') asks.push(`Check incident location: ${incident.reasons.join('; ')}`);
  if (incident && incident.precision === 'area') asks.push('Ask for a landmark near the incident.');
  return { caller, incident, unassigned, history, asks, uncertainChange };
}

export function sameLocation(a: { areas: string[]; landmark: string | null } | null, b: { areas: string[]; landmark: string | null } | null): boolean {
  if (!a || !b) return a === b;
  return a.areas.join('|') === b.areas.join('|') && (a.landmark ?? '') === (b.landmark ?? '');
}
