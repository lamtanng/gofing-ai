import type { Listing, Place } from '@gofind/shared/contracts';
import type { Db } from '../db/db';

/** Owns tables `listings` and `places`. Stores the raw record as JSON plus indexed columns for filtering. */
export function createListingsRepo(db: Db) {
  const up = db.prepare(`INSERT INTO listings(id, owner_id, area, lat, lng, price_vnd, price_updated_at, bedrooms, size_m2,
      pet_policy, status, posted_at, phone_hashes_json, raw_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id, area=excluded.area, lat=excluded.lat, lng=excluded.lng,
      price_vnd=excluded.price_vnd, price_updated_at=excluded.price_updated_at, bedrooms=excluded.bedrooms,
      size_m2=excluded.size_m2, pet_policy=excluded.pet_policy, status=excluded.status, posted_at=excluded.posted_at,
      phone_hashes_json=excluded.phone_hashes_json, raw_json=excluded.raw_json`);
  const all = db.prepare(`SELECT raw_json FROM listings ORDER BY id`);
  const one = db.prepare(`SELECT raw_json FROM listings WHERE id = ?`);
  const hashes = db.prepare(`SELECT phone_hashes_json FROM listings WHERE id = ?`);
  const upPlace = db.prepare(`INSERT INTO places(id, raw_json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET raw_json = excluded.raw_json`);
  const allPlaces = db.prepare(`SELECT raw_json FROM places ORDER BY id`);
  return {
    upsert(l: Listing, phoneHashes: string[]) {
      up.run(l.id, l.contact.owner_id, l.area, l.lat, l.lng, l.price_vnd, l.price_updated_at, l.bedrooms, l.size_m2,
        l.pet_policy, l.status, l.posted_at, JSON.stringify(phoneHashes), JSON.stringify(l));
    },
    all: () => (all.all() as { raw_json: string }[]).map((r) => JSON.parse(r.raw_json) as Listing),
    byId(id: string) { const r = one.get(id) as { raw_json: string } | undefined; return r ? (JSON.parse(r.raw_json) as Listing) : undefined; },
    hashesOf(id: string) { const r = hashes.get(id) as { phone_hashes_json: string } | undefined; return r ? (JSON.parse(r.phone_hashes_json) as string[]) : []; },
    upsertPlace(p: Place) { upPlace.run(p.id, JSON.stringify(p)); },
    places: () => (allPlaces.all() as { raw_json: string }[]).map((r) => JSON.parse(r.raw_json) as Place),
    clear() { db.exec(`DELETE FROM listings; DELETE FROM places;`); },
  };
}
export type ListingsRepo = ReturnType<typeof createListingsRepo>;
