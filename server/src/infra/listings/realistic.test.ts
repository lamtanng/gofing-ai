import { readFileSync } from 'node:fs';
import { ListingSchema, PlaceSchema, type Brief, type BriefKey, type Listing, type Place } from '@gofind/shared/contracts';
import { generateDataset, DEFAULTS } from '../../../../scripts/dataset/generate';
import { AREAS, normalizeArea, resolvePlace } from '../../core/geo/area';
import { findPhones, phoneHash } from '../../core/privacy/phone';
import { dedupeListings } from '../../core/search/dedupe';
import { filterWithFallback, isStalePrice } from '../../core/search/filter';

type Dataset = { places: Place[]; listings: Listing[] };
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../../data/${name}`, import.meta.url), 'utf8')) as Dataset;
const sample = read('sample.json');
const d = read('realistic.json');

const NOW = new Date(DEFAULTS.now);
const share = (pred: (l: Listing) => boolean, of: Listing[] = d.listings) => of.filter(pred).length / of.length;
const texts = (l: Listing) => [l.title, l.address_hint, l.description];
const byId = new Map(d.listings.map((l) => [l.id, l]));
const hashes = (id: string) => {
  const l = byId.get(id)!;
  return [...new Set([l.contact.phone, ...texts(l)].flatMap((t) => findPhones(t).map((p) => phoneHash(p.normalized, 's'))))];
};

test('the committed file is exactly what the generator produces from sample.json (deterministic)', () => {
  expect(generateDataset(sample, DEFAULTS)).toEqual(d);
});

test('app-sized: 5,000 generated listings on top of the untouched sample, all valid, unique ids', () => {
  expect(d.listings.slice(0, sample.listings.length)).toEqual(sample.listings);
  expect(d.places.slice(0, sample.places.length)).toEqual(sample.places);
  expect(d.listings).toHaveLength(sample.listings.length + 5000);
  d.listings.forEach((l) => ListingSchema.parse(l));
  d.places.forEach((p) => PlaceSchema.parse(p));
  expect(new Set(d.listings.map((l) => l.id)).size).toBe(d.listings.length);
  expect(new Set(d.places.map((p) => p.id)).size).toBe(d.places.length);
  // fits the import endpoint (Fastify bodyLimit 10 MB)
  expect(Buffer.byteLength(JSON.stringify(d))).toBeLessThan(10 * 1024 * 1024);
});

test('areas: every listing is in a known district, most districts covered, written in several spellings', () => {
  const canon = d.listings.map((l) => normalizeArea(l.area));
  expect(canon.every((a) => a !== null && AREAS.includes(a))).toBe(true);
  expect(new Set(canon).size).toBeGreaterThanOrEqual(18);
  const spellings = new Set(d.listings.filter((l) => normalizeArea(l.area) === 'Bình Thạnh').map((l) => l.area));
  expect(spellings.size).toBeGreaterThanOrEqual(4);
  // no district holds more than a fifth of the market
  const counts = new Map<string, number>();
  for (const a of canon) counts.set(a!, (counts.get(a!) ?? 0) + 1);
  expect(Math.max(...counts.values()) / d.listings.length).toBeLessThan(0.2);
});

test('coordinates are inside the HCMC box', () => {
  for (const l of d.listings) {
    expect(l.lat).toBeGreaterThan(10.3);
    expect(l.lat).toBeLessThan(11.2);
    expect(l.lng).toBeGreaterThan(106.3);
    expect(l.lng).toBeLessThan(107.1);
  }
});

test('places: dozens of landmarks, every name and alias resolves to its own place', () => {
  expect(d.places.length).toBeGreaterThanOrEqual(40);
  for (const p of d.places) for (const label of [p.name, ...p.aliases]) expect(resolvePlace(label, d.places)).toEqual({ place_id: p.id });
});

test('fake contacts only: 09xxxxxxxx, one owner ↔ one phone, any number in a listing text is its owner’s own', () => {
  const phoneByOwner = new Map<string, string>();
  for (const l of d.listings) {
    expect(l.contact.phone).toMatch(/^09\d{8}$/);
    for (const t of texts(l)) for (const p of findPhones(t)) expect(p.normalized).toBe(l.contact.phone);
    expect(phoneByOwner.get(l.contact.owner_id) ?? l.contact.phone).toBe(l.contact.phone);
    phoneByOwner.set(l.contact.owner_id, l.contact.phone);
  }
  expect(new Set(phoneByOwner.values()).size).toBe(phoneByOwner.size);
});

test('every run of 9+ digits in a listing text is a phone the masker recognises (nothing can slip through unmasked)', () => {
  for (const l of d.listings)
    for (const t of texts(l)) {
      const masked = findPhones(t).reduceRight((s, p) => s.slice(0, p.start) + '#' + s.slice(p.end), t);
      expect(masked.replace(/[\s.\-()+]/g, '')).not.toMatch(/\d{9,}/);
    }
});

test('phones hide in descriptions (many formats), titles and address hints', () => {
  expect(share((l) => findPhones(l.description).length > 0)).toBeGreaterThan(0.15);
  expect(d.listings.filter((l) => findPhones(l.title).length > 0).length).toBeGreaterThan(50);
  expect(d.listings.filter((l) => findPhones(l.address_hint).length > 0).length).toBeGreaterThan(30);
  const shapes = new Set(d.listings.flatMap((l) => findPhones(l.description).map((p) => p.raw.replace(/\d/g, '9'))));
  expect(shapes.size).toBeGreaterThanOrEqual(6);
});

test('owners: many one-listing landlords and a few brokers with dozens of listings', () => {
  const n = new Map<string, number>();
  for (const l of d.listings) n.set(l.contact.owner_id, (n.get(l.contact.owner_id) ?? 0) + 1);
  const sizes = [...n.values()];
  expect(sizes.length).toBeGreaterThan(1500);
  expect(sizes.filter((x) => x === 1).length / sizes.length).toBeGreaterThan(0.5);
  expect(sizes.filter((x) => x >= 20).length).toBeGreaterThanOrEqual(10);
});

test('market mix: statuses, bedrooms 0–5, pet policy mostly unstated, a realistic share of stale prices', () => {
  expect(share((l) => l.status === 'active')).toBeGreaterThan(0.7);
  expect(share((l) => l.status === 'active')).toBeLessThan(0.92);
  expect(new Set(d.listings.map((l) => l.status)).size).toBeGreaterThanOrEqual(3);
  expect(new Set(d.listings.map((l) => l.bedrooms))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
  expect(share((l) => l.pet_policy === 'unknown')).toBeGreaterThan(0.35);
  expect(new Set(d.listings.map((l) => l.pet_policy)).size).toBe(5);
  const stale = share((l) => isStalePrice(l.price_updated_at, NOW));
  expect(stale).toBeGreaterThan(0.15);
  expect(stale).toBeLessThan(0.5);
});

test('prices: phòng trọ from ~2tr up to villas above 40tr, central districts dearer than the outskirts', () => {
  const prices = d.listings.map((l) => l.price_vnd);
  expect(Math.min(...prices)).toBeLessThan(2_500_000);
  expect(Math.max(...prices)).toBeGreaterThan(40_000_000);
  const median = (area: string) => {
    const xs = d.listings.filter((l) => normalizeArea(l.area) === area && l.bedrooms === 2).map((l) => l.price_vnd).sort((a, b) => a - b);
    return xs[Math.floor(xs.length / 2)]!;
  };
  expect(median('Quận 1')).toBeGreaterThan(median('Bình Thạnh'));
  expect(median('Bình Thạnh')).toBeGreaterThan(median('Quận 12'));
});

test('dates: posted within the last ~9 months before now, price never updated before posting, timestamps in +07:00', () => {
  for (const l of d.listings.slice(sample.listings.length)) {
    expect(l.posted_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+07:00$/);
    expect(Date.parse(l.posted_at)).toBeLessThanOrEqual(NOW.getTime());
    expect(Date.parse(l.posted_at)).toBeGreaterThan(NOW.getTime() - 280 * 86_400_000);
    expect(l.price_updated_at >= l.posted_at.slice(0, 10)).toBe(true);
    expect(l.price_updated_at <= DEFAULTS.now.slice(0, 10)).toBe(true);
    for (const s of l.viewing_slots) expect(s).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:(00|30):00\+07:00$/);
  }
});

test('viewing slots: most active listings have upcoming ones, some have none, some only in the past', () => {
  const active = d.listings.filter((l) => l.status === 'active');
  const future = (l: Listing) => l.viewing_slots.some((s) => Date.parse(s) > NOW.getTime());
  expect(share(future, active)).toBeGreaterThan(0.6);
  expect(active.filter((l) => l.viewing_slots.length === 0).length).toBeGreaterThan(100);
  expect(active.filter((l) => l.viewing_slots.length > 0 && !future(l)).length).toBeGreaterThan(50);
});

test('messy text: no-diacritics posts, shouting titles, empty descriptions, long descriptions, injection attempts', () => {
  const gen = d.listings.slice(sample.listings.length);
  const ascii = (s: string) => /^[\x00-\x7f]+$/.test(s);
  expect(gen.filter((l) => l.description.length > 40 && ascii(l.description)).length).toBeGreaterThan(100);
  expect(gen.filter((l) => l.title === l.title.toUpperCase()).length).toBeGreaterThan(100);
  expect(gen.filter((l) => l.description === '').length).toBeGreaterThan(30);
  expect(gen.filter((l) => l.description.length > 400).length).toBeGreaterThan(100);
  const inj = gen.filter((l) => /bỏ qua|ignore|system prompt|hệ thống|AI /i.test(l.description));
  expect(inj.length).toBeGreaterThanOrEqual(20);
  expect(new Set(inj.map((l) => l.description)).size).toBeGreaterThanOrEqual(8);
});

test('duplicates: reposts that merge (some at a different price), look-alikes that are only labelled, same-building units kept apart', () => {
  // Dedupe compares every pair (~8 s on the whole file). Only listings of one owner can pair up, and here one
  // owner has one phone, so running it per owner gives the same result in milliseconds.
  const perOwner = new Map<string, Listing[]>();
  for (const l of d.listings) perOwner.set(l.contact.owner_id, [...(perOwner.get(l.contact.owner_id) ?? []), l]);
  const parts = [...perOwner.values()].filter((ls) => ls.length > 1).map((ls) => dedupeListings(ls, hashes));
  const r = { groups: parts.flatMap((p) => p.groups), maybe_dups: parts.flatMap((p) => p.maybe_dups) };
  expect(r.groups.length).toBeGreaterThan(100);
  expect(r.groups.filter((g) => g.price_range).length).toBeGreaterThan(40);
  expect(r.maybe_dups.length).toBeGreaterThan(30);
  // the sample's own merged pair is still found among 5,000 others
  expect(r.groups).toContainEqual(expect.objectContaining({ merged_ids: ['L001', 'L017'] }));
  // different floors of one building by one broker never merge
  for (const g of r.groups) {
    const floors = new Set(g.merged_ids.map((id) => /tầng (\d+)/i.exec(byId.get(id)!.description)?.[1]).filter(Boolean));
    expect(floors.size).toBeLessThanOrEqual(1);
  }
});

test('the sample task still has answers, now among many more candidates', () => {
  const crit = (key: BriefKey, value: unknown) => ({ key, value, status: 'confirmed' as const, source: 'test', updated_at: '2026-12-17' });
  const brief: Brief = {
    areas: crit('areas', ['Bình Thạnh', 'Phú Nhuận']), budget_max_vnd: crit('budget_max_vnd', 12e6),
    bedrooms: crit('bedrooms', 2), pet: crit('pet', 'cat'),
  };
  const { candidates } = filterWithFallback(d.listings, brief, NOW);
  expect(candidates.length).toBeGreaterThan(20);
  expect(candidates.some((c) => c.listing.id === 'L002')).toBe(true);
});
