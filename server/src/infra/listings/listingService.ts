import type { Listing, ListingView, Place, Viewer } from '@gofind/shared/contracts';
import { canViewFullPhone, findPhones, maskPhone, maskPhonesInText, phoneHash } from '../../core/privacy/phone';
import { extractFeatures } from '../../core/search/features';
import { tx, type Db } from '../db/db';
import { createListingsRepo } from '../repos/listings';

/**
 * The ONLY place a listing is turned into something that leaves the server. Phones are masked here for
 * every viewer except the owner whose owner_id matches the listing, in contact, title, address_hint and description.
 */
export function createListingService(db: Db, secret: string) {
  const repo = createListingsRepo(db);

  const hashesFor = (l: Listing) => {
    const text = [l.contact.phone, l.title, l.address_hint, l.description].join('\n');
    return [...new Set(findPhones(text).map((p) => phoneHash(p.normalized, secret)))];
  };

  return {
    /** Internal only: raw records with full phones. Never return these over HTTP or to a model. */
    all: () => repo.all(),
    byId: (id: string) => repo.byId(id),
    hashesOf: (id: string) => repo.hashesOf(id),

    toView(l: Listing, viewer: Viewer, extra: Partial<ListingView> = {}): ListingView {
      const full = canViewFullPhone(viewer, l.contact.owner_id);
      const mask = (s: string) => (full ? s : maskPhonesInText(s));
      const contactPhone = (() => {
        if (full) return l.contact.phone;
        const p = findPhones(l.contact.phone)[0];
        return p ? maskPhone(p.normalized) : maskPhonesInText(l.contact.phone).replace(/\d(?=\d{3})/g, '*');
      })();
      const { labels: extraLabels, ...rest } = extra;
      return {
        ...l,
        feat: extractFeatures(l.description),
        ...rest,
        // masked text fields are applied after `extra` so a caller can never re-inject raw text
        title: mask(l.title),
        address_hint: mask(l.address_hint),
        description: mask(l.description),
        contact: { owner_id: l.contact.owner_id, name: l.contact.name, phone: contactPhone, phone_masked: !full },
        labels: {
          stale_price: false, budget_status: 'unconfirmed', pet_unknown: l.pet_policy === 'unknown', merged: null, maybe_dup_of: [],
          ...extraLabels,
        },
      };
    },

    upsertMany(ls: Listing[]) { tx(db, () => { for (const l of ls) repo.upsert(l, hashesFor(l)); }); },
    clear: () => repo.clear(),
    places: (): Place[] => repo.places(),
    upsertPlaces(ps: Place[]) { tx(db, () => { for (const p of ps) repo.upsertPlace(p); }); },
  };
}
export type ListingService = ReturnType<typeof createListingService>;
