/**
 * APPROXIMATE area centroids for the offline demo map (Ahmedabad).
 * These are rough neighbourhood centres, NOT addresses. They are used only to draw an
 * "area" circle. 108 Saathi never turns them into an exact pin on its own: an exact pin
 * exists only after the dispatcher confirms it.
 */
export interface AreaGeo {
  lat: number;
  lng: number;
  radiusKm: number;
}

export const AREA_GEO: Record<string, AreaGeo> = {
  Naroda: { lat: 23.07, lng: 72.656, radiusKm: 1.6 },
  Naranpura: { lat: 23.059, lng: 72.556, radiusKm: 1.1 },
  Nikol: { lat: 23.044, lng: 72.669, radiusKm: 1.3 },
  Bapunagar: { lat: 23.038, lng: 72.628, radiusKm: 1.0 },
  Odhav: { lat: 23.025, lng: 72.665, radiusKm: 1.4 },
  Vastral: { lat: 23.0, lng: 72.662, radiusKm: 1.3 },
  Maninagar: { lat: 22.996, lng: 72.602, radiusKm: 1.2 },
  Isanpur: { lat: 22.979, lng: 72.599, radiusKm: 1.1 },
  Iscon: { lat: 23.025, lng: 72.507, radiusKm: 0.9 },
  Khanpur: { lat: 23.035, lng: 72.576, radiusKm: 0.7 },
  Vatva: { lat: 22.955, lng: 72.623, radiusKm: 1.6 },
  Satellite: { lat: 23.027, lng: 72.517, radiusKm: 1.1 },
  Bopal: { lat: 23.033, lng: 72.465, radiusKm: 1.5 },
  Gota: { lat: 23.1, lng: 72.54, radiusKm: 1.3 },
  Chandkheda: { lat: 23.11, lng: 72.585, radiusKm: 1.4 },
  Sabarmati: { lat: 23.085, lng: 72.587, radiusKm: 1.2 },
  Ranip: { lat: 23.08, lng: 72.572, radiusKm: 1.0 },
  Vastrapur: { lat: 23.039, lng: 72.529, radiusKm: 0.9 },
  Navrangpura: { lat: 23.037, lng: 72.56, radiusKm: 1.0 },
  Paldi: { lat: 23.011, lng: 72.56, radiusKm: 1.0 },
  Juhapura: { lat: 22.997, lng: 72.518, radiusKm: 1.1 },
  Sarkhej: { lat: 22.99, lng: 72.501, radiusKm: 1.3 },
  Thaltej: { lat: 23.05, lng: 72.5, radiusKm: 1.1 },
  Ghatlodia: { lat: 23.07, lng: 72.54, radiusKm: 1.1 },
  Kalupur: { lat: 23.03, lng: 72.597, radiusKm: 0.7 },
  Dariyapur: { lat: 23.039, lng: 72.59, radiusKm: 0.7 },
  Asarwa: { lat: 23.048, lng: 72.604, radiusKm: 0.9 },
  Vasna: { lat: 23.0, lng: 72.55, radiusKm: 1.1 },
  Memnagar: { lat: 23.05, lng: 72.535, radiusKm: 0.9 },
  Bhadaj: { lat: 23.108, lng: 72.497, radiusKm: 1.2 },
  'Civil Hospital Asarwa': { lat: 23.052, lng: 72.603, radiusKm: 0.4 },
  'LG Hospital': { lat: 22.998, lng: 72.606, radiusKm: 0.4 },
  'VS Hospital': { lat: 23.023, lng: 72.57, radiusKm: 0.4 },
  'Zydus Hospital': { lat: 23.058, lng: 72.512, radiusKm: 0.4 },
  'GMERS Sola': { lat: 23.075, lng: 72.515, radiusKm: 0.4 },
};

export const MAP_BOUNDS = { minLat: 22.93, maxLat: 23.13, minLng: 72.44, maxLng: 72.69 };

export function geoFor(area: string): AreaGeo | null {
  return AREA_GEO[area] ?? null;
}
