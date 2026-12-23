import { useId, useState } from 'react';
import type { ListingView } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { COPY, fill, km } from '../copy';

const PETS: Record<ListingView['pet_policy'], string> = {
  none: 'Không nhận', cat_ok: 'Nhận mèo', dog_ok: 'Nhận chó', all_ok: 'Nhận chó và mèo', unknown: 'Chưa rõ',
};

/** "2026-01-31…" → "31/01/2026" */
const day = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

const Fact = ({ name, children }: { name: string; children: string }) => (
  <div className="min-w-0">
    <dt className="text-xs text-slate-500">{name}</dt>
    <dd className="text-sm font-semibold text-slate-900">{children}</dd>
  </div>
);

type Props = {
  listing: ListingView;
  /** place in the list on screen, so the user can say "căn 2" */
  position?: number;
  onBook?: () => void;
  disabled?: boolean;
};

/** Renders a listing exactly as the server sent it; phones arrive already masked for the current role. */
export function ListingCard({ listing: l, position, onBook, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  const { labels } = l;
  const range = labels.merged?.price_range;
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="flex items-center gap-2 text-xs text-slate-500">
            {position !== undefined && <span className="rounded-md bg-emerald-700 px-2 py-0.5 font-semibold text-white">{`Căn ${position}`}</span>}
            <span>{l.id}</span>
          </p>
          <h4 className="mt-1.5 font-semibold text-slate-900">{l.title}</h4>
          <p className="text-sm text-slate-600">{l.area}{l.address_hint && ` · ${l.address_hint}`}</p>
        </div>
        <div className="sm:text-right">
          <p className="text-lg font-bold text-emerald-800">{formatVnd(l.price_vnd)}/tháng</p>
          {/* a stale price is unconfirmed: it is never presented as within budget */}
          {labels.budget_status === 'within' && !labels.stale_price && <p className="text-xs font-medium text-emerald-800">Trong ngân sách</p>}
          {labels.budget_status === 'over' && <p className="text-xs font-semibold text-amber-800">Vượt ngân sách</p>}
          {labels.stale_price && <p className="text-xs text-slate-600">{`Cập nhật ${day(l.price_updated_at)}`}</p>}
        </div>
      </div>

      <dl className={`mt-3 grid gap-x-4 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5 ${l.distance ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        <Fact name="Phòng ngủ">{`${l.bedrooms} phòng`}</Fact>
        <Fact name="Diện tích">{`${l.size_m2} m²`}</Fact>
        <Fact name="Thú cưng">{PETS[l.pet_policy]}</Fact>
        {l.distance && <Fact name="Quãng đường">{`${km(l.distance.km)}, ${l.distance.minutes}\u00a0phút\u00a0xe\u00a0máy`}</Fact>}
      </dl>

      {l.feat.length > 0 && <p className="mt-2.5 text-sm text-slate-700"><span className="text-slate-500">Tiện ích: </span>{l.feat.join(', ')}</p>}

      <ul className="mt-2.5 flex flex-wrap gap-1.5 empty:hidden">
        {labels.stale_price && <li className="tag tag-warn">{COPY.label_stale_price}</li>}
        {labels.pet_unknown && <li className="tag tag-warn">{COPY.label_pet_unknown}</li>}
        {labels.maybe_dup_of.map((id) => <li key={id} className="tag tag-warn">{fill(COPY.label_maybe_dup, { id })}</li>)}
        {labels.merged && (
          <li className="tag tag-info">
            {fill(COPY.label_merged, { n: labels.merged.count }) + (range ? ` (${formatVnd(range[0])} – ${formatVnd(range[1])})` : '')}
          </li>
        )}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <p className="text-sm text-slate-700"><span className="text-slate-500">Chủ nhà: </span>{l.contact.name} · {l.contact.phone}</p>
        <div className="flex flex-wrap items-center gap-1">
          {l.description && (
            <button className="btn-quiet" aria-expanded={open} aria-controls={descriptionId} onClick={() => setOpen(!open)}>
              {open ? 'Ẩn mô tả' : 'Mô tả'}
            </button>
          )}
          {onBook && (
            <button className="btn border-emerald-700 text-emerald-800 hover:border-emerald-800 hover:bg-emerald-50"
              disabled={disabled} aria-label={`Đặt lịch xem ${l.title}`} onClick={onBook}>Đặt lịch xem</button>
          )}
        </div>
      </div>
      <div id={descriptionId}>
        {open && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{l.description}</p>}
      </div>
    </article>
  );
}
