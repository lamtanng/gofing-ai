import { useQuery } from '@tanstack/react-query';
import type { LlmCallRecord, SubtaskStatus } from '@gofind/shared/contracts';
import type { AuditRow } from '../api/client';
import { useApi } from '../api/context';
import { vnDateTime } from '../format';

const STATUS: Record<SubtaskStatus, string> = {
  pending: 'Chờ chạy', running: 'Đang chạy', done: 'Xong', failed: 'Lỗi', waiting_confirmation: 'Chờ xác nhận',
  skipped: 'Bỏ qua', degraded: 'Rút gọn',
};

type Total = { label: string; calls: number; input: number; output: number };

function totalsBy(calls: LlmCallRecord[], prefix: string, keyOf: (c: LlmCallRecord) => string): Total[] {
  const map = new Map<string, Total>();
  for (const c of calls) {
    const label = `${prefix} ${keyOf(c)}`;
    const t = map.get(label) ?? { label, calls: 0, input: 0, output: 0 };
    map.set(label, { label, calls: t.calls + 1, input: t.input + c.input_tokens, output: t.output + c.output_tokens });
  }
  return [...map.values()];
}

function role(a: AuditRow): string {
  try {
    return JSON.parse(a.actor_json ?? '').role ?? '—';
  } catch {
    return '—';
  }
}

export function PlanLog() {
  const api = useApi();
  const log = useQuery({ queryKey: ['log'], queryFn: api.getLog });
  const planId = log.data?.latest_plan_id;
  const plan = useQuery({
    queryKey: ['plan', planId],
    queryFn: () => api.getPlan(planId!),
    enabled: !!planId,
    refetchInterval: (q) => (q.state.data?.subtasks.some((s) => s.status === 'running') ? 1000 : false),
  });
  const audit = useQuery({ queryKey: ['audit'], queryFn: api.getAudit });

  const calls = log.data?.calls ?? [];
  const totals = [
    ...totalsBy(calls, 'Task', (c) => c.task_id),
    ...totalsBy(calls, 'Lượt', (c) => (new Set(calls.map((x) => x.task_id)).size > 1 ? `${c.turn} (${c.task_id})` : String(c.turn))),
    ...totalsBy(calls, 'Agent', (c) => c.agent),
  ];
  const error = log.error ?? plan.error ?? audit.error;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button className="btn" onClick={() => { void log.refetch(); void audit.refetch(); if (planId) void plan.refetch(); }}>Tải lại</button>
        <a className="btn" href="/api/log/export" download="gofind-log.json">Xuất JSON</a>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error.message}</p>}

      <section className="panel overflow-x-auto">
        <h2 className="text-lg font-semibold">Kế hoạch gần nhất</h2>
        {!plan.data ? (
          <p className="text-sm text-slate-500">Chưa có kế hoạch nào.</p>
        ) : (
          <>
            <p className="text-sm text-slate-500">{plan.data.plan_id} · task {plan.data.task_id} · {plan.data.intent}</p>
            <table className="table">
              <thead><tr><th>Bước</th><th>Mục tiêu</th><th>Agent</th><th>Trạng thái</th><th>Token dùng / ngân sách</th></tr></thead>
              <tbody>
                {plan.data.subtasks.map((s) => {
                  const budget = s.budget.input_tokens + s.budget.output_tokens;
                  const used = s.tokens_used ?? 0;
                  return (
                    <tr key={s.id}>
                      <td>{s.id}</td>
                      <td>{s.goal}</td>
                      <td>{s.agent}</td>
                      <td>{STATUS[s.status ?? 'pending']}</td>
                      <td>
                        <progress aria-label={s.id} className="mr-2 h-2 w-24" value={used} max={budget || 1} />
                        <span>{used} / {budget}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="panel overflow-x-auto">
        <h2 className="text-lg font-semibold">Lần gọi model</h2>
        <table className="table">
          <thead>
            <tr><th>Task</th><th>Lượt</th><th>Agent</th><th>Mục đích</th><th>In</th><th>Cached</th><th>Out</th><th>Nguồn</th><th>retry_of</th><th>Latency</th></tr>
          </thead>
          <tbody>
            {calls.map((c) => (
              <tr key={c.call_id}>
                <td>{c.task_id}</td><td>{c.turn}</td><td>{c.agent}</td>
                <td>{c.purpose}{c.status === 'error' && <span className="text-red-700"> (lỗi{c.error_code ? ` ${c.error_code}` : ''})</span>}</td>
                <td>{c.input_tokens}</td><td>{c.cached_input_tokens}</td><td>{c.output_tokens}</td>
                <td>{c.usage_source}</td><td>{c.retry_of ?? '—'}</td><td>{c.latency_ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel overflow-x-auto">
        <h2 className="text-lg font-semibold">Tổng token</h2>
        <table className="table" aria-label="Tổng token">
          <thead><tr><th>Nhóm</th><th>Số lần gọi</th><th>In</th><th>Out</th><th>Tổng</th></tr></thead>
          <tbody>
            {totals.map((t) => (
              <tr key={t.label}><td>{t.label}</td><td>{t.calls}</td><td>{t.input}</td><td>{t.output}</td><td>{t.input + t.output}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel overflow-x-auto">
        <h2 className="text-lg font-semibold">Nhật ký hành động (audit)</h2>
        <table className="table">
          <thead><tr><th>Lúc</th><th>Vai</th><th>Hành động</th><th>Sự kiện</th><th>Thẻ</th><th>Lý do</th><th>Tham số</th></tr></thead>
          <tbody>
            {(audit.data ?? []).map((a) => (
              <tr key={a.id}>
                <td>{vnDateTime(a.at)}</td><td>{role(a)}</td><td>{a.action}</td><td>{a.event}</td>
                <td>{a.confirmation_id ?? '—'}</td><td>{a.reason ?? '—'}</td>
                <td className="max-w-xs break-words text-xs">{a.params_json ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
