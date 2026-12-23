import type { ListingView } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { COPY, fill, km } from '../copy';

const Badge = ({ tone, children }: { tone: 'ok' | 'warn' | 'info'; children: string }) => <li className={`tag tag-${tone}`}>{children}</li>;

type Props = {
  listing: ListingView;
  /** place in the list on screen, so the user can say "căn 2" */
  position?: number;
  onBook?: () => void;
  disabled?: boolean;
};

/** Renders a listing exactly as the server sent it; phones arrive already masked for the current role. */
export function ListingCard({ listing: l, position, onBook, disabled }: Props) {
  const { labels } = l;
  const range = labels.merged?.price_range;
  return (
    <article className="p-3 sm:p-4">
      <p className="flex items-baseline gap-2 text-xs text-slate-500">
        {position !== undefined && <span className="font-semibold text-emerald-800">{`Căn ${position}`}</span>}
        <span>{l.id}</span>
      </p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h4 className="font-semibold">{l.title}</h4>
        <p className="font-semibold text-emerald-800">{formatVnd(l.price_vnd)}/tháng</p>
      </div>
      <p className="mt-0.5 text-sm text-slate-700">{l.bedrooms} PN · {l.size_m2} m² · {l.area}{l.address_hint && ` · ${l.address_hint}`}</p>
      {l.distance && <p className="text-sm text-slate-700">{km(l.distance.km)} · khoảng {l.distance.minutes} phút xe máy</p>}
      {l.feat.length > 0 && <p className="text-sm text-slate-500">Có {l.feat.join(', ')}</p>}
      <ul className="mt-1.5 flex flex-wrap gap-1 empty:hidden">
        {/* a stale price is unconfirmed: it is never presented as within budget */}
        {labels.budget_status === 'within' && !labels.stale_price && <Badge tone="ok">Trong ngân sách</Badge>}
        {labels.budget_status === 'over' && <Badge tone="warn">Vượt ngân sách</Badge>}
        {labels.stale_price && <Badge tone="warn">{COPY.label_stale_price}</Badge>}
        {labels.pet_unknown && <Badge tone="warn">{COPY.label_pet_unknown}</Badge>}
        {labels.maybe_dup_of.map((id) => <Badge key={id} tone="warn">{fill(COPY.label_maybe_dup, { id })}</Badge>)}
        {labels.merged && (
          <Badge tone="info">
            {fill(COPY.label_merged, { n: labels.merged.count }) + (range ? ` (${formatVnd(range[0])} – ${formatVnd(range[1])})` : '')}
          </Badge>
        )}
      </ul>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{l.contact.name} · {l.contact.phone}</p>
        {onBook && <button className="btn" disabled={disabled} aria-label={`Đặt lịch xem ${l.title}`} onClick={onBook}>Đặt lịch xem</button>}
      </div>
      {l.description && (
        <details className="text-sm text-slate-600">
          <summary className="w-fit cursor-pointer py-1 hover:text-slate-900">Mô tả của chủ nhà</summary>
          <p className="whitespace-pre-wrap break-words">{l.description}</p>
        </details>
      )}
    </article>
  );
}
