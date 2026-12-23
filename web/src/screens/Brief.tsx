import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { BRIEF_KEYS, type BriefCriterion, type BriefKey, type CriterionStatus } from '@gofind/shared/contracts';
import { formatVnd, parseMoney } from '@gofind/shared/normalize/money';
import { useApi } from '../api/context';
import { vnDateTime, vnDay } from '../format';

const LABELS: Record<BriefKey, string> = {
  areas: 'Khu vực', budget_max_vnd: 'Ngân sách tối đa', budget_min_vnd: 'Ngân sách tối thiểu', bedrooms: 'Phòng ngủ',
  pet: 'Thú cưng', landmark: 'Mốc địa điểm', size_min_m2: 'Diện tích tối thiểu', viewing_date: 'Ngày xem', viewing_time: 'Giờ xem',
};
const STATUS: Record<CriterionStatus, string> = { confirmed: 'Đã chốt', inferred: 'Suy đoán', missing: 'Chưa có', stale: 'Cần xác nhận lại' };
const TONE: Record<CriterionStatus, string> = { confirmed: 'tag-ok', inferred: 'tag-warn', missing: 'tag-info', stale: 'tag-warn' };
const SOURCES: Record<string, string> = { user_message: 'Bạn nói trong chat', quick_reply: 'Bạn bấm chọn', brief_editor: 'Bạn sửa ở đây' };
const sourceText = (s?: string) => (!s ? '—' : s.startsWith('inferred_from') ? 'Suy từ câu của bạn' : SOURCES[s] ?? s);
const PETS: Record<string, string> = { cat: 'Mèo', dog: 'Chó', both: 'Chó và mèo', none: 'Không nuôi' };

function show(key: BriefKey, value: unknown, raw?: string): string {
  if (value === undefined || value === null) return '—';
  if ((key === 'budget_max_vnd' || key === 'budget_min_vnd') && typeof value === 'number') return formatVnd(value);
  if (key === 'pet') return PETS[String(value)] ?? String(value);
  if (key === 'size_min_m2') return `${String(value)} m²`;
  // the place as the user called it; an edit made here stores a quoted id, which says nothing more than the id
  if (key === 'landmark' && raw && !raw.startsWith('"')) return raw;
  if (key === 'viewing_date') return vnDay(String(value));
  return Array.isArray(value) ? value.join(', ') : String(value);
}

/** Typed text → the value type of the key; undefined when it cannot be read. */
function parse(key: BriefKey, text: string): unknown {
  const t = text.trim();
  if (!t) return undefined;
  switch (key) {
    case 'areas': {
      const list = t.split(',').map((s) => s.trim()).filter(Boolean);
      return list.length ? list : undefined;
    }
    case 'budget_max_vnd': { const m = parseMoney(t); return m?.max ?? m?.min; }
    case 'budget_min_vnd': { const m = parseMoney(t); return m?.min ?? m?.max; }
    case 'bedrooms': { const n = Number(t); return Number.isInteger(n) && n >= 0 ? n : undefined; }
    case 'size_min_m2': { const n = Number(t.replace(',', '.')); return n > 0 ? n : undefined; }
    default: return t;
  }
}

export function Brief() {
  const api = useApi();
  const brief = useQuery({ queryKey: ['brief'], queryFn: api.getBrief });
  const [editing, setEditing] = useState<BriefKey>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      setEditing(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await brief.refetch();
      setBusy(false);
    }
  }

  function startEdit(key: BriefKey, c?: BriefCriterion) {
    const v = c?.value;
    setError(undefined);
    setEditing(key);
    setText(v === undefined || v === null ? '' : key === 'pet' || key === 'viewing_date' ? String(v)
      : key === 'landmark' ? c?.raw ?? String(v) : show(key, v).replace(' m²', ''));
  }

  function save(e: FormEvent, key: BriefKey) {
    e.preventDefault();
    const value = parse(key, text);
    if (value === undefined) return setError('Chưa hiểu giá trị này, bạn nhập lại nhé.');
    void run(() => api.patchBrief(key, value));
  }

  function editor(key: BriefKey) {
    const common = { 'aria-label': `Giá trị ${LABELS[key]}`, className: 'field', value: text, autoFocus: true };
    return (
      <form onSubmit={(e) => save(e, key)} className="flex flex-wrap gap-1">
        {key === 'pet' ? (
          <select {...common} onChange={(e) => setText(e.target.value)}>
            <option value="">Chọn…</option>
            {Object.entries(PETS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        ) : (
          <input {...common} type={key === 'viewing_date' ? 'date' : 'text'} onChange={(e) => setText(e.target.value)} />
        )}
        <button type="submit" className="btn-primary" disabled={busy}>Lưu</button>
        <button type="button" className="btn" onClick={() => setEditing(undefined)}>Thôi</button>
      </form>
    );
  }

  if (brief.isError) return <p role="alert" className="text-red-700">Không tải được Brief: {brief.error.message}</p>;
  if (!brief.data) return <p className="text-slate-500">Đang tải…</p>;

  return (
    <section className="panel space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Nhu cầu mình đang nhớ <span className="text-sm font-normal text-slate-500">Search Brief</span></h2>
          <p className="text-sm text-slate-600">Mình tìm nhà theo các điều này, kể cả ở phiên sau. Sai chỗ nào bạn sửa hoặc xoá chỗ đó.</p>
        </div>
        <button className="btn" disabled={busy}
          onClick={() => { if (window.confirm('Xoá toàn bộ trí nhớ về nhu cầu của bạn?')) void run(api.clearBrief); }}>
          Xoá toàn bộ trí nhớ
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <table className="table [&_td]:align-middle max-md:block max-md:[&_tbody]:block max-md:[&_thead]:hidden max-md:[&_td]:border-0 max-md:[&_td]:p-0">
        <thead><tr><th>Tiêu chí</th><th>Giá trị</th><th>Trạng thái</th><th>Nguồn</th><th>Chốt lúc</th><th>Thao tác</th></tr></thead>
        <tbody>
          {BRIEF_KEYS.map((key) => {
            const c = brief.data[key];
            const conflict = c?.pending_conflict;
            return (
              <tr key={key} className="max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:border-t max-md:border-slate-200 max-md:py-3">
                <td className="text-slate-600 max-md:w-full">{LABELS[key]}</td>
                <td>
                  {editing === key ? editor(key) : <span className={c?.value === undefined || c.value === null ? 'text-slate-400' : 'font-medium'}>{show(key, c?.value, c?.raw)}</span>}
                  {c && conflict && (
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-amber-800">
                      <span>Mâu thuẫn:</span>
                      <button className="btn" disabled={busy} onClick={() => run(() => api.patchBrief(key, conflict.value))}>
                        Dùng {show(key, conflict.value)}
                      </button>
                      <button className="btn" disabled={busy} onClick={() => run(() => api.patchBrief(key, c.value))}>
                        Giữ {show(key, c.value)}
                      </button>
                    </div>
                  )}
                </td>
                <td><span className={`tag ${TONE[c?.status ?? 'missing']}`}>{STATUS[c?.status ?? 'missing']}</span></td>
                <td className="text-slate-600 max-md:hidden" title={c?.source}>{sourceText(c?.source)}</td>
                <td className="text-slate-600 max-md:hidden">{c?.confirmed_at ? vnDateTime(c.confirmed_at) : '—'}</td>
                <td className="max-md:ml-auto">
                  <div className="flex gap-1">
                    <button className="btn" disabled={busy} onClick={() => startEdit(key, c)}>{c && c.status !== 'missing' ? 'Sửa' : 'Thêm'}</button>
                    {(c?.status === 'inferred' || c?.status === 'stale') && (
                      <button className="btn" disabled={busy} onClick={() => run(() => api.patchBrief(key, c.value))}>Xác nhận</button>
                    )}
                    {c && c.status !== 'missing' && (
                      <button className="btn-quiet" disabled={busy} onClick={() => run(() => api.deleteBrief(key))}>Xoá</button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
