import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { BRIEF_KEYS, type BriefCriterion, type BriefKey, type CriterionStatus } from '@gofind/shared/contracts';
import { formatVnd, parseMoney } from '@gofind/shared/normalize/money';
import { useApi } from '../api/context';
import { vnDateTime } from '../format';

const LABELS: Record<BriefKey, string> = {
  areas: 'Khu vực', budget_max_vnd: 'Ngân sách tối đa', budget_min_vnd: 'Ngân sách tối thiểu', bedrooms: 'Phòng ngủ',
  pet: 'Thú cưng', landmark: 'Mốc địa điểm', size_min_m2: 'Diện tích tối thiểu', viewing_date: 'Ngày xem', viewing_time: 'Giờ xem',
};
const STATUS: Record<CriterionStatus, string> = { confirmed: 'Đã chốt', inferred: 'Suy đoán', missing: 'Chưa có', stale: 'Cần xác nhận lại' };
const PETS: Record<string, string> = { cat: 'Mèo', dog: 'Chó', both: 'Chó và mèo', none: 'Không nuôi' };

function show(key: BriefKey, value: unknown, raw?: string): string {
  if (value === undefined || value === null) return '—';
  if ((key === 'budget_max_vnd' || key === 'budget_min_vnd') && typeof value === 'number') return formatVnd(value);
  if (key === 'pet') return PETS[String(value)] ?? String(value);
  if (key === 'size_min_m2') return `${String(value)} m²`;
  if (key === 'landmark' && raw) return `${String(value)} (${raw})`;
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
      <form onSubmit={(e) => save(e, key)} className="flex gap-1">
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
    <section className="panel space-y-3 overflow-x-auto">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Search Brief</h2>
        <button className="btn" disabled={busy}
          onClick={() => { if (window.confirm('Xoá toàn bộ trí nhớ về nhu cầu của bạn?')) void run(api.clearBrief); }}>
          Xoá toàn bộ trí nhớ
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <table className="table">
        <thead><tr><th>Tiêu chí</th><th>Giá trị</th><th>Trạng thái</th><th>Nguồn</th><th>Chốt lúc</th><th>Thao tác</th></tr></thead>
        <tbody>
          {BRIEF_KEYS.map((key) => {
            const c = brief.data[key];
            const conflict = c?.pending_conflict;
            return (
              <tr key={key}>
                <td>{LABELS[key]}</td>
                <td>
                  {editing === key ? editor(key) : <span>{show(key, c?.value, c?.raw)}</span>}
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
                <td>{STATUS[c?.status ?? 'missing']}</td>
                <td>{c?.source ?? '—'}</td>
                <td>{c?.confirmed_at ? vnDateTime(c.confirmed_at) : '—'}</td>
                <td>
                  <div className="flex gap-1">
                    <button className="btn" disabled={busy} onClick={() => startEdit(key, c)}>Sửa</button>
                    {(c?.status === 'inferred' || c?.status === 'stale') && (
                      <button className="btn" disabled={busy} onClick={() => run(() => api.patchBrief(key, c.value))}>Xác nhận</button>
                    )}
                    {c && c.status !== 'missing' && (
                      <button className="btn" disabled={busy} onClick={() => run(() => api.deleteBrief(key))}>Xoá</button>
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
