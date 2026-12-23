import { estimateRoute, haversineKm, routeLabel, ROUTE_FACTOR, MOTORBIKE_KMH } from './distance';

// ---- plan case (verbatim) ----
test('route estimate: haversine ×1.3, xe máy 20 km/h', () => {
  const r = estimateRoute({ lat: 10.8012, lng: 106.7003 }, { lat: 10.7725, lng: 106.6980 });
  expect(r.km).toBeGreaterThanOrEqual(4.0); expect(r.km).toBeLessThanOrEqual(4.4);
  expect(r.minutes).toBe(Math.round(r.km / 20 * 60));
});

// ---- edge cases ----
test('constants match the spec', () => {
  expect(ROUTE_FACTOR).toBe(1.3);
  expect(MOTORBIKE_KMH).toBe(20);
});

test('haversine: one degree of latitude ≈ 111.19 km (R = 6371)', () =>
  expect(haversineKm({ lat: 10, lng: 106 }, { lat: 11, lng: 106 })).toBeCloseTo(111.195, 2));

test('km is rounded to 1 decimal and is symmetric', () => {
  const a = { lat: 10.8012, lng: 106.7003 }, b = { lat: 10.7725, lng: 106.698 };
  const r = estimateRoute(a, b);
  expect(r.km).toBe(Math.round(haversineKm(a, b) * 1.3 * 10) / 10);
  expect(estimateRoute(b, a)).toEqual(r);
});

test('same point → 0 km, 0 minutes', () => expect(estimateRoute({ lat: 10.8, lng: 106.7 }, { lat: 10.8, lng: 106.7 })).toEqual({ km: 0, minutes: 0 }));

test('label says it is an estimate', () => {
  expect(routeLabel({ km: 4.2, minutes: 13 })).toBe('≈ 4.2 km (ước tính), ~13 phút xe máy');
  expect(routeLabel({ km: 3, minutes: 9 })).toBe('≈ 3.0 km (ước tính), ~9 phút xe máy');
});
