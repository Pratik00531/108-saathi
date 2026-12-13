import { usable } from '../engine/caseState';
import type { MultiVictimSummary } from '../engine/multiVictim';
import type { CaseFields, Urgency } from '../engine/types';
import { geoFor } from './areaGeo';

export type UnitTier = 'ALS' | 'BLS';
export type ErSpecialty = 'trauma' | 'cardiac' | 'maternity' | 'burns' | 'general';

export interface EmergencyHospital {
  name: string;
  city: string;
  lat: number;
  lng: number;
  govt: boolean;
  specialties: ErSpecialty[];
}

export interface AmbulanceStandbyBase {
  code: string;
  tier: UnitTier;
  baseName: string;
  city: string;
  lat: number;
  lng: number;
}

export interface RecommendedUnit {
  code: string;
  tier: UnitTier;
  baseName: string;
  distanceKm: number;
  etaMin: number;
  estimatedDistrictFallback?: boolean;
}

export interface RecommendedHospital {
  name: string;
  distanceKm: number;
  etaMin: number;
  specialtyMatch: boolean;
  estimatedDistrictFallback?: boolean;
}

export interface DispatchPlan {
  recommendedTier: UnitTier;
  /** MPDS / 108 EMRI CAD determinant tier (Echo, Delta, Charlie, Bravo, Alpha) */
  determinant: string;
  reason: string;
  /** Real 108 golden-hour rule: shown when ALS is recommended but BLS is >=5 min closer for immediate first response */
  goldenHourNote?: string;
  alsUnit: RecommendedUnit;
  blsUnit: RecommendedUnit;
  hospital: RecommendedHospital;
}

/**
 * Real public medical-college, municipal, and tertiary emergency receiving hospitals across Gujarat & major Indian cities.
 * Coordinates align with real hospital campuses (reference / decision-support demo dataset).
 */
export const EMERGENCY_HOSPITALS: EmergencyHospital[] = [
  // Ahmedabad (108 Gujarat nodal network)
  { name: 'Civil Hospital Asarwa', city: 'Ahmedabad', lat: 23.0525, lng: 72.6027, govt: true, specialties: ['trauma', 'burns', 'maternity', 'general'] },
  { name: 'UN Mehta Institute of Cardiology', city: 'Ahmedabad', lat: 23.054, lng: 72.6042, govt: true, specialties: ['cardiac'] },
  { name: 'SVP Hospital (Ellisbridge)', city: 'Ahmedabad', lat: 23.0216, lng: 72.5714, govt: true, specialties: ['trauma', 'cardiac', 'maternity', 'burns', 'general'] },
  { name: 'GMERS Civil Hospital Sola', city: 'Ahmedabad', lat: 23.0742, lng: 72.5236, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'LG Hospital (Maninagar)', city: 'Ahmedabad', lat: 22.9978, lng: 72.6025, govt: true, specialties: ['trauma', 'maternity', 'burns', 'general'] },
  { name: 'Shardaben Hospital (Saraspur)', city: 'Ahmedabad', lat: 23.0338, lng: 72.6115, govt: true, specialties: ['maternity', 'trauma', 'general'] },
  { name: 'VS Hospital (Paldi)', city: 'Ahmedabad', lat: 23.0186, lng: 72.5688, govt: true, specialties: ['trauma', 'general'] },
  { name: 'Zydus Hospital (Thaltej)', city: 'Ahmedabad', lat: 23.0568, lng: 72.5153, govt: false, specialties: ['cardiac', 'trauma', 'general'] },
  { name: 'Apollo Hospital (Bhat)', city: 'Ahmedabad', lat: 23.1116, lng: 72.6285, govt: false, specialties: ['trauma', 'cardiac', 'burns', 'general'] },
  { name: 'Sterling Hospital (Memnagar)', city: 'Ahmedabad', lat: 23.0472, lng: 72.5335, govt: false, specialties: ['cardiac', 'trauma', 'general'] },
  { name: 'SAL Hospital (Drive-In Rd)', city: 'Ahmedabad', lat: 23.0486, lng: 72.5228, govt: false, specialties: ['cardiac', 'general'] },

  // Other Gujarat 108 hubs
  { name: 'GMERS Civil Hospital Gandhinagar', city: 'Gandhinagar', lat: 23.223, lng: 72.6495, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'New Civil Hospital Surat', city: 'Surat', lat: 21.1835, lng: 72.8258, govt: true, specialties: ['trauma', 'burns', 'maternity', 'cardiac', 'general'] },
  { name: 'SMIMER Municipal Hospital Surat', city: 'Surat', lat: 21.1926, lng: 72.8465, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'SSG Hospital Vadodara', city: 'Vadodara', lat: 22.3045, lng: 73.1916, govt: true, specialties: ['trauma', 'cardiac', 'maternity', 'burns', 'general'] },
  { name: 'PDU Civil Hospital Rajkot', city: 'Rajkot', lat: 22.3082, lng: 70.8035, govt: true, specialties: ['trauma', 'maternity', 'cardiac', 'general'] },
  { name: 'GG Government Hospital Jamnagar', city: 'Jamnagar', lat: 22.4775, lng: 70.0652, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'Sir T Hospital Bhavnagar', city: 'Bhavnagar', lat: 21.7695, lng: 72.1418, govt: true, specialties: ['trauma', 'maternity', 'general'] },

  // Pan-India major metro tertiary emergency centres
  { name: 'Victoria Hospital (BMCRI) ER', city: 'Bengaluru', lat: 12.9635, lng: 77.5739, govt: true, specialties: ['trauma', 'burns', 'maternity', 'general'] },
  { name: 'Bowring & Lady Curzon Hospital', city: 'Bengaluru', lat: 12.9822, lng: 77.6042, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'Sri Jayadeva Institute of Cardiology', city: 'Bengaluru', lat: 12.9216, lng: 77.5936, govt: true, specialties: ['cardiac'] },
  { name: 'NIMHANS Emergency & Neuro Trauma', city: 'Bengaluru', lat: 12.9431, lng: 77.5963, govt: true, specialties: ['trauma'] },
  { name: 'Manipal Hospital (Old Airport Rd)', city: 'Bengaluru', lat: 12.9592, lng: 77.6489, govt: false, specialties: ['cardiac', 'trauma', 'general'] },
  { name: 'Narayana Health City ER (Electronic City)', city: 'Bengaluru', lat: 12.8096, lng: 77.6958, govt: false, specialties: ['cardiac', 'trauma', 'general'] },
  { name: 'St. John’s Medical College ER (Koramangala)', city: 'Bengaluru', lat: 12.9304, lng: 77.6206, govt: false, specialties: ['trauma', 'burns', 'maternity', 'cardiac', 'general'] },

  { name: 'KEM Hospital (Parel) ER', city: 'Mumbai', lat: 19.0024, lng: 72.8415, govt: true, specialties: ['trauma', 'cardiac', 'burns', 'maternity', 'general'] },
  { name: 'Lokmanya Tilak Sion Hospital', city: 'Mumbai', lat: 19.039, lng: 72.8619, govt: true, specialties: ['trauma', 'maternity', 'burns', 'general'] },
  { name: 'JJ Hospital (Byculla)', city: 'Mumbai', lat: 18.9633, lng: 72.8336, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'Cooper Municipal Hospital (Juhu)', city: 'Mumbai', lat: 19.1079, lng: 72.8365, govt: true, specialties: ['trauma', 'cardiac', 'maternity', 'general'] },

  { name: 'AIIMS Trauma & Emergency', city: 'Delhi', lat: 28.5672, lng: 77.21, govt: true, specialties: ['trauma', 'cardiac', 'burns', 'general'] },
  { name: 'Safdarjung Hospital ER', city: 'Delhi', lat: 28.5681, lng: 77.2058, govt: true, specialties: ['burns', 'maternity', 'trauma', 'general'] },
  { name: 'Lok Nayak (LNJP) Hospital', city: 'Delhi', lat: 28.6384, lng: 77.2375, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'RML Hospital Emergency', city: 'Delhi', lat: 28.6256, lng: 77.2014, govt: true, specialties: ['cardiac', 'trauma', 'general'] },

  { name: 'Osmania General Hospital ER', city: 'Hyderabad', lat: 17.3753, lng: 78.4744, govt: true, specialties: ['trauma', 'burns', 'general'] },
  { name: 'NIMS Emergency (Punjagutta)', city: 'Hyderabad', lat: 17.4226, lng: 78.4526, govt: true, specialties: ['cardiac', 'trauma', 'general'] },
  { name: 'Gandhi Hospital (Secunderabad)', city: 'Hyderabad', lat: 17.4239, lng: 78.5042, govt: true, specialties: ['maternity', 'trauma', 'general'] },

  { name: 'Sassoon General Hospital ER', city: 'Pune', lat: 18.5284, lng: 73.8712, govt: true, specialties: ['trauma', 'burns', 'maternity', 'general'] },
  { name: 'Rajiv Gandhi Govt General Hospital', city: 'Chennai', lat: 13.0818, lng: 80.2764, govt: true, specialties: ['trauma', 'cardiac', 'burns', 'general'] },
  { name: 'Stanley Medical College ER', city: 'Chennai', lat: 13.1067, lng: 80.2872, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'SSKM (PG) Hospital Emergency', city: 'Kolkata', lat: 22.5393, lng: 88.3426, govt: true, specialties: ['trauma', 'cardiac', 'burns', 'general'] },
  { name: 'SMS Hospital Trauma Centre', city: 'Jaipur', lat: 26.9056, lng: 75.8156, govt: true, specialties: ['trauma', 'cardiac', 'maternity', 'general'] },
  { name: 'KGMU Trauma Centre', city: 'Lucknow', lat: 26.8692, lng: 80.9165, govt: true, specialties: ['trauma', 'cardiac', 'maternity', 'general'] },
  { name: 'Hamidia Hospital Emergency', city: 'Bhopal', lat: 23.2584, lng: 77.3926, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'MY Hospital Emergency', city: 'Indore', lat: 22.7124, lng: 75.8794, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'PMCH Emergency', city: 'Patna', lat: 25.6207, lng: 85.1597, govt: true, specialties: ['trauma', 'maternity', 'general'] },
  { name: 'PGIMER Emergency', city: 'Chandigarh', lat: 30.7649, lng: 76.775, govt: true, specialties: ['trauma', 'cardiac', 'general'] },
  { name: 'Ernakulam General Hospital', city: 'Kochi', lat: 9.9734, lng: 76.2818, govt: true, specialties: ['trauma', 'cardiac', 'maternity', 'general'] },
];

/**
 * Representative 108 EMS standby locations (hospital hubs, highway intersections, BRTS/GIDC/railway nodes).
 * ALS units carry ventilator/defibrillator/cardiac monitor; BLS units carry oxygen, stretcher, trauma splints & delivery kit.
 */
export const AMBULANCE_STANDBY_BASES: AmbulanceStandbyBase[] = [
  // Ahmedabad ALS + BLS fleet points
  { code: 'GJ01-ALS-01', tier: 'ALS', baseName: 'Asarwa Civil 108 Hub', city: 'Ahmedabad', lat: 23.0528, lng: 72.603 },
  { code: 'GJ01-BLS-01', tier: 'BLS', baseName: 'Asarwa Civil 108 Hub', city: 'Ahmedabad', lat: 23.0522, lng: 72.6022 },
  { code: 'GJ01-BLS-02', tier: 'BLS', baseName: 'Naroda GIDC Cross Rd', city: 'Ahmedabad', lat: 23.0765, lng: 72.6545 },
  { code: 'GJ01-ALS-02', tier: 'ALS', baseName: 'Odhav Ring Road Hub', city: 'Ahmedabad', lat: 23.0272, lng: 72.6625 },
  { code: 'GJ01-BLS-03', tier: 'BLS', baseName: 'Nikol-Naroda Point', city: 'Ahmedabad', lat: 23.0485, lng: 72.663 },
  { code: 'GJ01-BLS-04', tier: 'BLS', baseName: 'Bapunagar Char Rasta', city: 'Ahmedabad', lat: 23.0385, lng: 72.6295 },
  { code: 'GJ01-ALS-03', tier: 'ALS', baseName: 'Maninagar LG Hub', city: 'Ahmedabad', lat: 22.9982, lng: 72.603 },
  { code: 'GJ01-BLS-05', tier: 'BLS', baseName: 'Isanpur BRTS Point', city: 'Ahmedabad', lat: 22.9795, lng: 72.5998 },
  { code: 'GJ01-BLS-06', tier: 'BLS', baseName: 'Vatva GIDC Overbridge', city: 'Ahmedabad', lat: 22.9565, lng: 72.634 },
  { code: 'GJ01-ALS-04', tier: 'ALS', baseName: 'SVP Ellisbridge Hub', city: 'Ahmedabad', lat: 23.0218, lng: 72.5718 },
  { code: 'GJ01-BLS-07', tier: 'BLS', baseName: 'Paldi Crossroads', city: 'Ahmedabad', lat: 23.013, lng: 72.563 },
  { code: 'GJ01-BLS-08', tier: 'BLS', baseName: 'Kalupur Railway Point', city: 'Ahmedabad', lat: 23.0295, lng: 72.601 },
  { code: 'GJ01-ALS-05', tier: 'ALS', baseName: 'Sola Civil SG Highway', city: 'Ahmedabad', lat: 23.074, lng: 72.524 },
  { code: 'GJ01-BLS-09', tier: 'BLS', baseName: 'Thaltej Cross Rd', city: 'Ahmedabad', lat: 23.0502, lng: 72.517 },
  { code: 'GJ01-BLS-10', tier: 'BLS', baseName: 'Vastrapur-Satellite Point', city: 'Ahmedabad', lat: 23.0358, lng: 72.5295 },
  { code: 'GJ01-BLS-11', tier: 'BLS', baseName: 'Bopal Circle Standby', city: 'Ahmedabad', lat: 23.0332, lng: 72.4665 },
  { code: 'GJ01-ALS-06', tier: 'ALS', baseName: 'Sarkhej Highway Chowkdi', city: 'Ahmedabad', lat: 22.9825, lng: 72.499 },
  { code: 'GJ01-BLS-12', tier: 'BLS', baseName: 'Gota Flyover Point', city: 'Ahmedabad', lat: 23.1005, lng: 72.541 },
  { code: 'GJ01-BLS-13', tier: 'BLS', baseName: 'Chandkheda ONGC Circle', city: 'Ahmedabad', lat: 23.1095, lng: 72.5855 },

  // Gujarat regional hubs
  { code: 'GJ18-ALS-01', tier: 'ALS', baseName: 'Gandhinagar Sector-12 Hub', city: 'Gandhinagar', lat: 23.2225, lng: 72.649 },
  { code: 'GJ18-BLS-02', tier: 'BLS', baseName: 'Gandhinagar Sargasan Circle', city: 'Gandhinagar', lat: 23.191, lng: 72.628 },
  { code: 'GJ05-ALS-01', tier: 'ALS', baseName: 'Surat Majura Gate 108', city: 'Surat', lat: 21.1838, lng: 72.8255 },
  { code: 'GJ05-BLS-02', tier: 'BLS', baseName: 'Surat Station 108 Point', city: 'Surat', lat: 21.205, lng: 72.841 },
  { code: 'GJ06-ALS-01', tier: 'ALS', baseName: 'Vadodara Sayajigunj Hub', city: 'Vadodara', lat: 22.305, lng: 73.191 },
  { code: 'GJ06-BLS-02', tier: 'BLS', baseName: 'Vadodara Alkapuri Point', city: 'Vadodara', lat: 22.311, lng: 73.172 },
  { code: 'GJ03-ALS-01', tier: 'ALS', baseName: 'Rajkot Civil Chowk Hub', city: 'Rajkot', lat: 22.308, lng: 70.803 },
  { code: 'GJ03-BLS-02', tier: 'BLS', baseName: 'Rajkot Kalawad Rd Point', city: 'Rajkot', lat: 22.288, lng: 70.775 },

  // Metro 108 hubs
  { code: 'KA01-ALS-01', tier: 'ALS', baseName: 'Bengaluru City Market 108', city: 'Bengaluru', lat: 12.964, lng: 77.575 },
  { code: 'KA01-BLS-02', tier: 'BLS', baseName: 'Koramangala Sony Signal 108', city: 'Bengaluru', lat: 12.936, lng: 77.626 },
  { code: 'KA01-BLS-03', tier: 'BLS', baseName: 'Indiranagar 100ft Rd 108', city: 'Bengaluru', lat: 12.978, lng: 77.641 },
  { code: 'KA01-ALS-04', tier: 'ALS', baseName: 'Electronic City Phase-1 108', city: 'Bengaluru', lat: 12.8458, lng: 77.6615 },
  { code: 'KA01-BLS-04', tier: 'BLS', baseName: 'Electronic City Toll 108', city: 'Bengaluru', lat: 12.8475, lng: 77.6632 },
  { code: 'MH01-ALS-01', tier: 'ALS', baseName: 'Parel KEM 108 Hub', city: 'Mumbai', lat: 19.003, lng: 72.842 },
  { code: 'MH01-BLS-02', tier: 'BLS', baseName: 'Andheri West Station 108', city: 'Mumbai', lat: 19.119, lng: 72.846 },
  { code: 'DL01-ALS-01', tier: 'ALS', baseName: 'AIIMS Ring Road CATS/102', city: 'Delhi', lat: 28.568, lng: 77.211 },
  { code: 'DL01-BLS-02', tier: 'BLS', baseName: 'Connaught Place Standby', city: 'Delhi', lat: 28.632, lng: 77.219 },
  { code: 'TS09-ALS-01', tier: 'ALS', baseName: 'Punjagutta NIMS 108 Hub', city: 'Hyderabad', lat: 17.423, lng: 78.453 },
  { code: 'TS09-BLS-02', tier: 'BLS', baseName: 'HITEC City Cyber Towers 108', city: 'Hyderabad', lat: 17.45, lng: 78.381 },
  { code: 'MH12-ALS-01', tier: 'ALS', baseName: 'Pune Station Sassoon 108', city: 'Pune', lat: 18.529, lng: 73.872 },
  { code: 'MH12-BLS-02', tier: 'BLS', baseName: 'Kothrud Depot 108', city: 'Pune', lat: 18.507, lng: 73.807 },
  { code: 'TN01-ALS-01', tier: 'ALS', baseName: 'Park Town RGGGH 108', city: 'Chennai', lat: 13.082, lng: 80.276 },
  { code: 'TN01-BLS-02', tier: 'BLS', baseName: 'T Nagar Panagal Park 108', city: 'Chennai', lat: 13.041, lng: 80.234 },
  { code: 'WB01-ALS-01', tier: 'ALS', baseName: 'SSKM Exide Crossing 108', city: 'Kolkata', lat: 22.54, lng: 88.344 },
  { code: 'WB01-BLS-02', tier: 'BLS', baseName: 'Salt Lake Sector-V 108', city: 'Kolkata', lat: 22.576, lng: 88.432 },
];

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Realistic Indian urban/semi-urban emergency road ETA:
 * 1.32× road-winding factor over straight-line distance at ~30 km/h siren speed + 1.5 min crew turnout.
 */
export function estimateRoadEtaMin(straightKm: number): number {
  const roadKm = Math.max(0.4, straightKm * 1.32);
  return Math.max(3, Math.round(1.5 + (roadKm / 30) * 60));
}

/**
 * Deterministic 108 EMRI CAD + MPDS (Echo / Delta / Charlie / Bravo / Alpha) ALS vs BLS recommendation
 * strictly from USABLE (heard or dispatcher-confirmed) facts and multi-casualty triage counts.
 * Never escalates on single-patient guesses or conflicting statements.
 */
export function recommendUnitTier(
  fields?: CaseFields,
  effectiveUrgency?: Urgency,
  multiVictim?: MultiVictimSummary,
): { tier: UnitTier; determinant: string; reason: string; desiredSpecialty: ErSpecialty } {
  if (!fields) {
    return { tier: 'BLS', determinant: 'MPDS Alpha', reason: 'Standard 108 response — stretcher & oxygen', desiredSpecialty: 'general' };
  }

  const incident = usable(fields.incident);
  const breathing = usable(fields.breathing);
  const conscious = usable(fields.conscious);
  const bleeding = usable(fields.bleeding);

  const desiredSpecialty: ErSpecialty =
    incident === 'cardiac'
      ? 'cardiac'
      : incident === 'labour'
        ? 'maternity'
        : incident === 'burn'
          ? 'burns'
          : incident === 'accident' || incident === 'fall' || bleeding === 'heavy' || (multiVictim?.bleeding.heavy ?? 0) > 0
            ? 'trauma'
            : 'general';

  // MPDS Echo: Absent / ineffective breathing or airway obstruction
  if (breathing === 'no' || (multiVictim && multiVictim.breathing.critical > 0 && breathing !== 'difficult')) {
    return { tier: 'ALS', determinant: 'MPDS Echo', reason: 'Not breathing — ALS ventilator, airway & CPR kit', desiredSpecialty };
  }
  if (incident === 'choking') {
    return { tier: 'ALS', determinant: 'MPDS Echo', reason: 'Airway obstruction — ALS airway intervention', desiredSpecialty };
  }

  // MPDS Delta: Severe respiratory distress, unconsciousness, major hemorrhage/amputation, cardiac, stroke, MCI
  if (breathing === 'difficult') {
    return { tier: 'ALS', determinant: 'MPDS Delta', reason: 'Respiratory distress — ALS airway & high-flow oxygen', desiredSpecialty };
  }
  if (conscious === 'no' || (multiVictim && multiVictim.conscious.unconscious > 0)) {
    return { tier: 'ALS', determinant: 'MPDS Delta', reason: 'Unconscious victim — ALS airway & neuro monitoring', desiredSpecialty };
  }
  if (bleeding === 'heavy' || (multiVictim && multiVictim.bleeding.heavy > 0)) {
    return { tier: 'ALS', determinant: 'MPDS Delta', reason: 'Heavy bleeding / major trauma — ALS IV fluids & shock care', desiredSpecialty: 'trauma' };
  }
  if (incident === 'cardiac') {
    return { tier: 'ALS', determinant: 'MPDS Delta', reason: 'Cardiac emergency — 12-lead ECG & biphasic defibrillator', desiredSpecialty: 'cardiac' };
  }
  if (incident === 'stroke' || incident === 'poisoning' || incident === 'electrocution' || incident === 'drowning' || incident === 'seizure') {
    return { tier: 'ALS', determinant: 'MPDS Delta', reason: `${incident[0].toUpperCase()}${incident.slice(1)} emergency — ALS paramedic care`, desiredSpecialty };
  }
  // MPDS Protocol 29/30 Multi-Casualty / Polytrauma Modifier: >=3 trauma casualties with active bleeding or unassessed victims
  if (
    multiVictim &&
    multiVictim.total >= 3 &&
    (multiVictim.criticalCount > 0 || multiVictim.seriousCount > 0 || (incident === 'accident' && multiVictim.unassessedCount >= 2))
  ) {
    return {
      tier: 'ALS',
      determinant: 'MPDS Delta-MCI',
      reason: `Multi-casualty trauma (${multiVictim.total} patients) — primary ALS + backup BLS`,
      desiredSpecialty: 'trauma',
    };
  }
  if (effectiveUrgency === 'CRITICAL') {
    return { tier: 'ALS', determinant: 'MPDS Delta', reason: 'Critical triage priority — ALS life support', desiredSpecialty };
  }

  // MPDS Bravo / Alpha -> BLS
  if (incident === 'labour') {
    return { tier: 'BLS', determinant: 'MPDS Bravo', reason: 'Maternity delivery kit & EMT transport (ALS if fetal/maternal distress)', desiredSpecialty: 'maternity' };
  }
  if (incident === 'burn') {
    return { tier: 'BLS', determinant: 'MPDS Bravo', reason: 'Burn dressings, oxygen & sterile transport', desiredSpecialty: 'burns' };
  }
  if (incident === 'accident' || incident === 'fall' || bleeding === 'yes') {
    return { tier: 'BLS', determinant: 'MPDS Bravo', reason: 'Conscious & breathing — BLS scoop stretcher, splints & oxygen', desiredSpecialty: 'trauma' };
  }

  return { tier: 'BLS', determinant: 'MPDS Alpha', reason: 'Conscious & stable — BLS observation, oxygen & transport', desiredSpecialty };
}

function closestUnitForTier(lat: number, lng: number, tier: UnitTier, areaName: string): RecommendedUnit {
  let best: AmbulanceStandbyBase | null = null;
  let bestKm = Infinity;
  for (const b of AMBULANCE_STANDBY_BASES) {
    if (b.tier !== tier) continue;
    const km = haversineKm(lat, lng, b.lat, b.lng);
    if (km < bestKm) {
      bestKm = km;
      best = b;
    }
  }
  // If incident is in a district/town >30 km from mapped metro hubs, synthesize realistic local district 108 coverage
  if (!best || bestKm > 30) {
    const fallbackKm = tier === 'BLS' ? 2.4 : 4.6;
    return {
      code: `108-${tier}-LOCAL`,
      tier,
      baseName: `${areaName} District 108 Standby`,
      distanceKm: fallbackKm,
      etaMin: estimateRoadEtaMin(fallbackKm),
      estimatedDistrictFallback: true,
    };
  }
  const roundedKm = Math.max(0.4, Math.round(bestKm * 10) / 10);
  return {
    code: best.code,
    tier,
    baseName: best.baseName,
    distanceKm: roundedKm,
    etaMin: estimateRoadEtaMin(roundedKm),
  };
}

function closestHospital(lat: number, lng: number, desired: ErSpecialty, areaName: string): RecommendedHospital {
  let nearestAny: { h: EmergencyHospital; km: number } | null = null;
  let nearestSpec: { h: EmergencyHospital; km: number } | null = null;

  for (const h of EMERGENCY_HOSPITALS) {
    const km = haversineKm(lat, lng, h.lat, h.lng);
    if (!nearestAny || km < nearestAny.km) nearestAny = { h, km };
    if (h.specialties.includes(desired)) {
      if (!nearestSpec || km < nearestSpec.km) nearestSpec = { h, km };
    }
  }

  // Prefer specialty-capable tertiary hospital when within +3.5 km of the closest general ER
  const pick =
    nearestSpec && nearestAny && nearestSpec.km <= nearestAny.km + 3.5
      ? { ...nearestSpec, match: true }
      : nearestAny
        ? { ...nearestAny, match: Boolean(nearestAny.h.specialties.includes(desired)) }
        : null;

  if (!pick || pick.km > 35) {
    const fallbackKm = 3.8;
    return {
      name: `${areaName} District Civil Hospital`,
      distanceKm: fallbackKm,
      etaMin: estimateRoadEtaMin(fallbackKm),
      specialtyMatch: false,
      estimatedDistrictFallback: true,
    };
  }

  const roundedKm = Math.max(0.3, Math.round(pick.km * 10) / 10);
  return {
    name: pick.h.name,
    distanceKm: roundedKm,
    etaMin: estimateRoadEtaMin(roundedKm),
    specialtyMatch: pick.match,
  };
}

export function buildDispatchPlan(
  areaName: string,
  coords?: { lat: number; lng: number } | null,
  fields?: CaseFields,
  effectiveUrgency?: Urgency,
  multiVictim?: MultiVictimSummary,
): DispatchPlan {
  const rec = recommendUnitTier(fields, effectiveUrgency, multiVictim);
  const g = coords ?? geoFor(areaName);
  if (!g) {
    return {
      recommendedTier: rec.tier,
      determinant: rec.determinant,
      reason: rec.reason,
      alsUnit: {
        code: '108-ALS-LOCAL',
        tier: 'ALS',
        baseName: `${areaName} District ALS Hub`,
        distanceKm: 4.5,
        etaMin: 11,
        estimatedDistrictFallback: true,
      },
      blsUnit: {
        code: '108-BLS-LOCAL',
        tier: 'BLS',
        baseName: `${areaName} Sector 108 Point`,
        distanceKm: 2.3,
        etaMin: 6,
        estimatedDistrictFallback: true,
      },
      hospital: {
        name: `${areaName} Civil / Govt ER`,
        distanceKm: 3.6,
        etaMin: 9,
        specialtyMatch: false,
        estimatedDistrictFallback: true,
      },
    };
  }

  const alsUnit = closestUnitForTier(g.lat, g.lng, 'ALS', areaName);
  const blsUnit = closestUnitForTier(g.lat, g.lng, 'BLS', areaName);
  const goldenHourNote =
    rec.tier === 'ALS' && alsUnit.etaMin - blsUnit.etaMin >= 5
      ? `108 Golden-Hour rule: BLS (${blsUnit.code}) is ${alsUnit.etaMin - blsUnit.etaMin} min closer for immediate stabilization while ALS intercepts.`
      : undefined;

  return {
    recommendedTier: rec.tier,
    determinant: rec.determinant,
    reason: rec.reason,
    goldenHourNote,
    alsUnit,
    blsUnit,
    hospital: closestHospital(g.lat, g.lng, rec.desiredSpecialty, areaName),
  };
}
