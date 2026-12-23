import { openDb } from './db/db';
import { createAppStateRepo } from './repos/appState';
import { createClock } from './clock';

let real = 1_000_000;
const mk = () => createClock(createAppStateRepo(openDb(':memory:')), () => real);

test('unset clock follows real time', () => { const c = mk(); expect(c.now().getTime()).toBe(real); expect(c.state()).toBeNull(); });
test('set clock = judge time + real elapsed time', () => {
  const c = mk();
  c.set('2026-12-17T10:00:00+07:00');
  real += 90_000;
  expect(c.now().toISOString()).toBe('2026-12-17T03:01:30.000Z');
});
test('survives restart (persisted in app_state)', () => {
  const app = createAppStateRepo(openDb(':memory:'));
  createClock(app, () => real).set('2026-12-20T10:00:00+07:00');
  expect(createClock(app, () => real).now().toISOString()).toBe('2026-12-20T03:00:00.000Z');
});
test('invalid or offset-less iso rejected; clear returns to real time', () => {
  const c = mk();
  expect(() => c.set('ngày mai')).toThrow(/invalid/);
  expect(() => c.set('2026-12-17T10:00:00')).toThrow(/offset/);
  c.set('2026-12-17T10:00:00+07:00'); c.clear();
  expect(c.now().getTime()).toBe(real);
});
test('state exposes the VN iso for display', () => {
  const c = mk(); c.set('2026-12-17T03:00:00Z');
  expect(c.state()).toMatchObject({ set_iso: '2026-12-17T03:00:00.000Z', now_vn: '2026-12-17T10:00:00+07:00' });
});
