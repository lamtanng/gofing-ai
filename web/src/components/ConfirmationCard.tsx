import { useState } from 'react';
import type { ConfirmationCard as Card, ExecuteFailure } from '@gofind/shared/contracts';
import { slotLabel } from '@gofind/shared/normalize/date';
import { ApiError, type ConfirmationPatch } from '../api/client';

const REASONS: Record<ExecuteFailure | 'text_empty', string> = {
  text_empty: 'Nội dung tin nhắn không được để trống.',
  not_found: 'Không tìm thấy thẻ xác nhận.',
  invalid_token: 'Thẻ đã thay đổi, hãy tải lại rồi xác nhận lại.',
  used: 'Thẻ này đã được thực hiện.',
  expired: 'Thẻ đã hết hạn. Bấm Tải lại thẻ để dùng tiếp.',
  hash_mismatch: 'Nội dung thẻ không khớp, hãy tải lại.',
  dependency_pending: 'Cần xác nhận đặt lịch trước khi gửi tin.',
  cancelled: 'Thẻ đã bị huỷ.',
  blocked: 'Hành động tài chính hoặc pháp lý bị chặn.',
  invalid_params: 'Tham số không hợp lệ.',
  listing_unavailable: 'Căn này không còn cho thuê.',
  slot_unavailable: 'Khung giờ này đã qua hoặc đã có người đặt. Bạn chọn giờ khác.',
  executor_failed: 'Không thực hiện được (khung giờ có thể đã có người đặt).',
};

const TITLES: Record<Card['action'], string> = {
  book_viewing: 'Đặt lịch xem nhà', send_message: 'Gửi tin nhắn cho chủ nhà', deposit: 'Đặt cọc', price_offer: 'Đề nghị giá',
};

type Props = {
  card: Card;
  /** the linked booking has not been executed yet */
  waitingOnBooking?: boolean;
  onSave: (patch: ConfirmationPatch) => Promise<unknown>;
  onExecute: () => Promise<unknown>;
  onReload: () => Promise<unknown>;
  onDismiss: () => void;
};

export function ConfirmationCard(props: Props) {
  // A new token means new server-side params: start over from them.
  return <CardBody key={`${props.card.id}:${props.card.token}`} {...props} />;
}

function CardBody({ card, waitingOnBooking, onSave, onExecute, onReload, onDismiss }: Props) {
  const [draft, setDraft] = useState<ConfirmationPatch>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const value = (k: keyof ConfirmationPatch) => draft[k] ?? (card.params[k] as string | undefined) ?? '';
  const changes = Object.fromEntries(
    Object.entries(draft).filter(([k, v]) => v !== (card.params[k] ?? '')),
  ) as ConfirmationPatch;
  const dirty = Object.keys(changes).length > 0;
  const editable = (k: string) => card.editable.includes(k);
  const slots = [...new Set([card.params.slot as string | undefined, ...(card.options?.slots ?? [])].filter((s): s is string => !!s))];

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      const code = (e instanceof ApiError && e.reason) || (e as Error).message; // a refused edit carries its code as the message
      setError((REASONS as Record<string, string>)[code] ?? code);
    } finally {
      setBusy(false);
    }
  }

  const pending = card.status === 'pending';
  return (
    <div className="panel space-y-2 border-emerald-300" data-testid={card.id}>
      <h4 className="font-semibold">{TITLES[card.action]}</h4>
      <p className="text-xs text-slate-500">Tin {String(card.params.listing_id)}</p>

      {card.action === 'book_viewing' && (
        <>
          <label className="block text-sm">
            <span className="mr-2">Khung giờ</span>
            <select aria-label="Khung giờ" className="field" value={value('slot')} disabled={!pending || busy || !editable('slot')}
              onChange={(e) => setDraft({ ...draft, slot: e.target.value })}>
              {slots.map((s) => <option key={s} value={s}>{slotLabel(s)}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            Ghi chú
            <input aria-label="Ghi chú" className="field w-full" maxLength={200} value={value('note')} disabled={!pending || busy || !editable('note')}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </label>
        </>
      )}
      {card.action === 'send_message' && (
        <textarea aria-label="Nội dung tin nhắn" className="field w-full" rows={4} maxLength={1000} value={value('text')}
          disabled={!pending || busy || !editable('text')} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
      )}

      {card.status === 'used' && <p className="text-sm font-medium text-emerald-700">Đã thực hiện</p>}
      {card.status === 'cancelled' && <p className="text-sm text-slate-500">Đã bỏ qua, không thực hiện.</p>}
      {pending && (
        <>
          {waitingOnBooking && <p className="text-xs text-amber-800">Cần xác nhận đặt lịch trước khi gửi tin.</p>}
          {dirty && <p className="text-xs text-amber-800">Lưu thay đổi trước khi xác nhận.</p>}
          <div className="flex gap-2">
            <button className="btn" disabled={busy || !dirty} onClick={() => run(() => onSave(changes))}>Lưu thay đổi</button>
            <button className="btn-primary" disabled={busy || dirty} onClick={() => run(onExecute)}>Xác nhận</button>
            <button className="btn" disabled={busy} onClick={onDismiss}>Bỏ qua</button>
          </div>
        </>
      )}
      {error && (
        <div className="flex items-center gap-2 text-sm text-red-700">
          <p role="alert">{error}</p>
          {pending && <button className="btn" disabled={busy} onClick={() => run(onReload)}>Tải lại thẻ</button>}
        </div>
      )}
    </div>
  );
}
