export type LatLng = { lat: number; lng: number };
export type Route = { km: number; minutes: number };

const EARTH_RADIUS_KM = 6371;
/** Straight line × 1.3 approximates city road distance. */
export const ROUTE_FACTOR = 1.3;
export const MOTORBIKE_KMH = 20;

/** User-facing copy (move to reply/copy.ts when it exists). */
export const PLACE_NO_DATA = 'chưa có dữ liệu địa điểm này';

const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Estimated road distance (km, 1 decimal) and motorbike minutes computed from the rounded km. */
export function estimateRoute(a: LatLng, b: LatLng): Route {
  const km = Math.round(haversineKm(a, b) * ROUTE_FACTOR * 10) / 10;
  return { km, minutes: Math.round((km / MOTORBIKE_KMH) * 60) };
}

/** "≈ 4.2 km (ước tính), ~13 phút xe máy" */
export function routeLabel(r: Route): string {
  return `≈ ${r.km.toFixed(1)} km (ước tính), ~${r.minutes} phút xe máy`;
}
