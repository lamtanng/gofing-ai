import { BRIEF_KEYS, type Brief, type BriefCriterion, type BriefKey, type CriterionStatus } from '@gofind/shared/contracts';
import type { Db } from '../db/db';

type CriterionRow = {
  key: string; value_json: string; status: string; source: string; confirmed_at: string | null;
  updated_at: string; raw: string | null; pending_json: string | null;
};
export type UserState = { seen_ids: string[]; last_search_at: string | null };

const KEYS = new Set<string>(BRIEF_KEYS);

function toCriterion(r: CriterionRow): BriefCriterion {
  const c: BriefCriterion = {
    key: r.key as BriefKey, value: JSON.parse(r.value_json), status: r.status as CriterionStatus, source: r.source, updated_at: r.updated_at,
  };
  if (r.confirmed_at !== null) c.confirmed_at = r.confirmed_at;
  if (r.raw !== null) c.raw = r.raw;
  if (r.pending_json !== null) c.pending_conflict = JSON.parse(r.pending_json);
  return c;
}

/** Savepoint instead of BEGIN so `save` is atomic and still safe inside a caller's transaction. */
function atomically<T>(db: Db, name: string, fn: () => T): T {
  db.exec(`SAVEPOINT ${name}`);
  try {
    const out = fn();
    db.exec(`RELEASE ${name}`);
    return out;
  } catch (e) {
    db.exec(`ROLLBACK TO ${name}`);
    db.exec(`RELEASE ${name}`);
    throw e;
  }
}

/** Owns tables `brief_criteria` (Search Brief), `user_state` (seen_ids, last_search_at) and `user_known_listings`. */
export function createBriefRepo(db: Db) {
  const selAll = db.prepare(`SELECT * FROM brief_criteria WHERE user_id = ? ORDER BY key`);
  const delAll = db.prepare(`DELETE FROM brief_criteria WHERE user_id = ?`);
  const ins = db.prepare(`INSERT INTO brief_criteria(user_id, key, value_json, status, source, confirmed_at, updated_at, raw, pending_json)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const selState = db.prepare(`SELECT seen_ids_json, last_search_at FROM user_state WHERE user_id = ?`);
  const upState = db.prepare(`INSERT INTO user_state(user_id, seen_ids_json, last_search_at) VALUES (?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET seen_ids_json = excluded.seen_ids_json, last_search_at = excluded.last_search_at`);
  const delState = db.prepare(`DELETE FROM user_state WHERE user_id = ?`);
  const clearSeen = db.prepare(`UPDATE user_state SET seen_ids_json = '[]'`);
  const selKnown = db.prepare(`SELECT ids_json FROM user_known_listings WHERE user_id = ?`);
  const upKnown = db.prepare(`INSERT INTO user_known_listings(user_id, ids_json) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET ids_json = excluded.ids_json`);
  const delKnown = db.prepare(`DELETE FROM user_known_listings WHERE user_id = ?`);
  const clearKnown = db.prepare(`UPDATE user_known_listings SET ids_json = '[]'`);

  function getState(user_id: string): UserState {
    const r = selState.get(user_id) as { seen_ids_json: string; last_search_at: string | null } | undefined;
    return r ? { seen_ids: JSON.parse(r.seen_ids_json), last_search_at: r.last_search_at } : { seen_ids: [], last_search_at: null };
  }

  return {
    load(user_id: string): Brief {
      const out: Brief = {};
      for (const r of selAll.all(user_id) as CriterionRow[]) if (KEYS.has(r.key)) out[r.key as BriefKey] = toCriterion(r);
      return out;
    },
    /** Replace the whole brief of `user_id` atomically. */
    save(user_id: string, brief: Brief) {
      atomically(db, 'brief_save', () => {
        delAll.run(user_id);
        for (const c of Object.values(brief)) {
          if (!c) continue;
          ins.run(user_id, c.key, JSON.stringify(c.value ?? null), c.status, c.source, c.confirmed_at ?? null, c.updated_at,
            c.raw ?? null, c.pending_conflict ? JSON.stringify(c.pending_conflict) : null);
        }
      });
    },
    /** "Xoá toàn bộ trí nhớ" of one user: brief + seen_ids + last_search_at. */
    clear(user_id: string) {
      atomically(db, 'brief_clear', () => { delAll.run(user_id); delState.run(user_id); delKnown.run(user_id); });
    },
    getState,
    /** Ids of the listings that existed at the user's last search; null when there was none. Anything else is new to them. */
    knownIds(user_id: string): string[] | null {
      const r = selKnown.get(user_id) as { ids_json: string } | undefined;
      return r ? JSON.parse(r.ids_json) : null;
    },
    /** After a search: union the shown ids into seen_ids (sorted), set last_search_at and remember what existed. */
    recordSearch(user_id: string, shown_ids: string[], at: string, existing_ids?: string[]) {
      const seen = [...new Set([...getState(user_id).seen_ids, ...shown_ids])].sort();
      upState.run(user_id, JSON.stringify(seen), at);
      if (existing_ids) upKnown.run(user_id, JSON.stringify(existing_ids));
    },
    /** Import `replace` (spec §17.7): seen and known ids of every user are dropped, briefs kept. */
    clearSeenAll() { clearSeen.run(); clearKnown.run(); },
  };
}
export type BriefRepo = ReturnType<typeof createBriefRepo>;
