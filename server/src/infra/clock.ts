import { vnParts } from '@gofind/shared/normalize/date';
import type { AppStateRepo } from './repos/appState';

type Stored = { set_iso: string; set_at_real: number };
const KEY = 'clock';
const pad = (n: number) => String(n).padStart(2, '0');
const vnIso = (d: Date) => {
  const p = vnParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}:${pad(new Date(d.getTime()).getUTCSeconds())}+07:00`;
};

/** Judge-settable clock: now = set time + real time elapsed since it was set. Persisted, so restarts keep it. */
export function createClock(app: AppStateRepo, realNow: () => number = Date.now) {
  return {
    now(): Date {
      const s = app.get<Stored>(KEY);
      return new Date(s ? Date.parse(s.set_iso) + (realNow() - s.set_at_real) : realNow());
    },
    set(iso: string) {
      const t = Date.parse(iso);
      if (Number.isNaN(t)) throw new Error('invalid clock iso');
      if (!/(Z|[+-]\d{2}:?\d{2})$/.test(iso.trim())) throw new Error('clock iso needs a timezone offset, e.g. +07:00');
      app.set(KEY, { set_iso: new Date(t).toISOString(), set_at_real: realNow() } satisfies Stored);
    },
    clear() { app.del(KEY); },
    state() {
      const s = app.get<Stored>(KEY);
      return s ? { set_iso: s.set_iso, now_vn: vnIso(this.now()) } : null;
    },
  };
}
export type Clock = ReturnType<typeof createClock>;
