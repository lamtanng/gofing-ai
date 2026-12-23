import { ACTION_RISK, type ActionType, type Brief, type BriefPatchItem, type Listing, type Place, type RiskTier } from '@gofind/shared/contracts';
import { resolveDateTime } from '@gofind/shared/normalize/date';
import { parseMoney } from '@gofind/shared/normalize/money';
import { applyPatch } from '../../core/brief/stateMachine';
import { normalizeArea, resolvePlace } from '../../core/geo/area';
import { estimateRoute, type LatLng } from '../../core/geo/distance';
import { dedupeListings } from '../../core/search/dedupe';
import { filterWithFallback, isStalePrice, type Candidate } from '../../core/search/filter';
import { rankCandidates } from '../../core/search/rank';
import { availableSlots, slotsOnFirstDate } from '../../core/search/slots';
import type { ActionGate } from '../../infra/gate/actionGate';
import type { ListingService } from '../../infra/listings/listingService';

export type Tool = { risk: RiskTier; run: (args: any) => unknown };
export type Tools = Record<string, Tool>;
export type ToolDeps = { svc: ListingService; gate: ActionGate; now: () => Date; bookedKeys: () => Set<string> };

const COMMIT_ERROR = 'commit actions must go through actionGate';

/**
 * Every tool a plan may name, with its risk tier. read/draft tools run directly; commit and financial/legal
 * actions are listed (so plans can be checked against them) but their run() always throws: the only path to
 * a commit is a confirmation card executed through actionGate.execute(id, token).
 */
export function createTools(d: ToolDeps): Tools {
  const read = (run: (a: any) => unknown): Tool => ({ risk: 'read', run });
  const tools: Tools = {
    'normalize.money': read((a: { text: string }) => parseMoney(a.text)),
    'normalize.date': read((a: { text: string }) => resolveDateTime(a.text, d.now())),
    'normalize.area': read((a: { text: string }) => normalizeArea(a.text)),
    'places.resolve': read((a: { raw: string }) => resolvePlace(a.raw, d.svc.places())),
    'brief.apply': read((a: { brief: Brief; items: BriefPatchItem[] }) => applyPatch(a.brief, a.items, d.now())),
    'listings.query': read((a: { brief: Brief }) => filterWithFallback(d.svc.all(), a.brief, d.now())),
    'dedupe.run': read((a: { listings: Listing[] }) => dedupeListings(a.listings, d.svc.hashesOf)),
    'staleness.tag': read((a: { listings: Listing[] }) => Object.fromEntries(a.listings.map((l) => [l.id, isStalePrice(l.price_updated_at, d.now())]))),
    'rank.score': read((a: { candidates: Candidate[]; landmark?: Place }) => rankCandidates(a.candidates, a.landmark)),
    'geo.distance': read((a: { from: LatLng; to: LatLng }) => estimateRoute(a.from, a.to)),
    'slots.available': read((a: { ids: string[]; date: string | null }) => {
      const booked = d.bookedKeys();
      return Object.fromEntries(a.ids.map((id) => {
        const l = d.svc.byId(id);
        return [id, l ? availableSlots(l, a.date, d.now(), booked) : []];
      }));
    }),
    'rank.pickBestWithSlot': read((a: { ids: string[]; dates: (string | null)[] }) => {
      const booked = d.bookedKeys();
      for (const id of a.ids) {
        const l = d.svc.byId(id);
        const hit = l && slotsOnFirstDate(l, a.dates, d.now(), booked);
        if (hit) return { id, ...hit };
      }
      return null;
    }),
    'gate.createConfirmation': {
      risk: 'draft',
      run: (a: { action: ActionType; params: Record<string, unknown>; linked_to?: string; options?: { slots?: string[] } }) =>
        d.gate.create(a.action, a.params, { linked_to: a.linked_to, options: a.options }),
    },
  };
  for (const action of Object.keys(ACTION_RISK) as ActionType[]) {
    tools[action] = { risk: ACTION_RISK[action], run: () => { throw new Error(COMMIT_ERROR); } };
  }
  return tools;
}
