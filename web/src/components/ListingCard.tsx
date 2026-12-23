import type { ListingView } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { COPY, fill, km } from '../copy';

const Badge = ({ tone, children }: { tone: 'ok' | 'warn'; children: string }) => (
  <li className={`rounded px-2 py-0.5 text-xs ${tone === 'ok' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{children}</li>
);

/** Renders a listing exactly as the server sent it; phones arrive already masked for the current role. */
export function ListingCard({ listing: l }: { listing: ListingView }) {
  const { labels } = l;
  const range = labels.merged?.price_range;
  return (
    <article className="panel space-y-1">
      <div className="flex justify-between gap-2">
        <h4 className="font-semibold">{l.title}</h4>
        <span className="text-xs text-slate-400">{l.id}</span>
      </div>
      <p className="text-base font-semibold text-emerald-700">{formatVnd(l.price_vnd)}/tháng</p>
      <p className="text-sm">{l.bedrooms} PN · {l.size_m2} m² · {l.area}{l.address_hint && ` · ${l.address_hint}`}</p>
      {l.distance && <p className="text-sm">{km(l.distance.km)} · khoảng {l.distance.minutes} phút xe máy</p>}
      <ul className="flex flex-wrap gap-1">
        {/* a stale price is unconfirmed: it is never presented as within budget */}
        {labels.budget_status === 'within' && !labels.stale_price && <Badge tone="ok">Trong ngân sách</Badge>}
        {labels.budget_status === 'over' && <Badge tone="warn">Vượt ngân sách</Badge>}
        {labels.stale_price && <Badge tone="warn">{COPY.label_stale_price}</Badge>}
        {labels.merged && (
          <Badge tone="warn">
            {fill(COPY.label_merged, { n: labels.merged.count }) + (range ? ` (${formatVnd(range[0])} – ${formatVnd(range[1])})` : '')}
          </Badge>
        )}
        {labels.maybe_dup_of.map((id) => <Badge key={id} tone="warn">{fill(COPY.label_maybe_dup, { id })}</Badge>)}
        {labels.pet_unknown && <Badge tone="warn">{COPY.label_pet_unknown}</Badge>}
      </ul>
      {l.feat.length > 0 && <p className="text-xs text-slate-500">{l.feat.join(' · ')}</p>}
      <p className="text-sm">{l.contact.name} · {l.contact.phone}</p>
      {l.description && (
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer">Mô tả của chủ nhà</summary>
          <p className="whitespace-pre-wrap">{l.description}</p>
        </details>
      )}
    </article>
  );
}
