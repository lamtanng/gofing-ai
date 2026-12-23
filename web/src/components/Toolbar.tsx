import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Role } from '@gofind/shared/contracts';
import { useApi } from '../api/context';
import { vnDateTime } from '../format';

/** Judge tools: role, clock, task id, sessions and dataset import. `onDataChanged(true)` means the transcript is obsolete. */
export function Toolbar({ onDataChanged, onOpenSettings }: { onDataChanged: (clearChat: boolean) => void; onOpenSettings?: () => void }) {
  const api = useApi();
  const session = useQuery({ queryKey: ['session'], queryFn: api.session });
  const llm = useQuery({ queryKey: ['llm-settings'], queryFn: api.getLlmSettings });
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role>();
  const [ownerId, setOwnerId] = useState<string>();
  const [clock, setClock] = useState('');
  const [taskId, setTaskId] = useState<string>();
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string }>();

  const currentRole = role ?? session.data?.viewer?.role ?? 'renter';
  const currentOwner = ownerId ?? session.data?.viewer?.owner_id ?? '';
  const currentTask = taskId ?? session.data?.task_id ?? '';

  async function run(action: () => Promise<string>, clearChat: boolean) {
    setBusy(true);
    setStatus(undefined);
    try {
      setStatus({ error: false, text: await action() });
      onDataChanged(clearChat);
    } catch (e) {
      setStatus({ error: true, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const applyRole = (r: Role, owner?: string) =>
    run(async () => { await api.setRole(r, owner); return 'Đã đổi vai.'; }, true);

  async function importFile(file: File) {
    await run(async () => {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error('Tệp không phải JSON hợp lệ.');
      }
      const r = await api.importData(mode, data);
      const rejected = r.errors.map((e) => `#${e.index}${e.id ? ` ${e.id}` : ''}: ${e.message}`).join('; ');
      return `Đã nạp ${r.listings} tin, ${r.places} địa điểm.${rejected ? ` Bỏ qua ${r.errors.length} bản ghi (${rejected}).` : ''}`;
    }, mode === 'replace');
  }

  const v = session.data;
  const now = [v?.viewer?.role, v?.viewer?.owner_id, v?.now && vnDateTime(v.now), v?.task_id].filter(Boolean).join(' · ');
  const label = 'mb-1 block text-xs text-slate-600';

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white text-sm">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <strong className="mr-auto text-lg text-emerald-800">GoFind</strong>
        <button className="btn-quiet max-w-56" onClick={onOpenSettings}>
          <span aria-hidden className={`mr-2 size-2 shrink-0 rounded-full ${llm.data?.hasKey ? 'bg-emerald-600' : 'bg-amber-500'}`} />
          <span className="truncate">{llm.data?.hasKey ? llm.data.model : 'Chưa nhập model'}</span>
        </button>
        <button className="btn" disabled={busy} onClick={() => run(async () => { await api.newSession(); return 'Đã mở phiên mới.'; }, true)}>Phiên mới</button>
        <button className="btn" aria-expanded={open} aria-controls="judge-tools" onClick={() => setOpen(!open)}>
          Công cụ giám khảo{now && <span className="ml-2 hidden font-normal text-slate-500 md:inline">{now}</span>}
        </button>
      </div>

      <div id="judge-tools" hidden={!open} className="border-t border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="tb-role" className={label}>Vai</label>
              <select id="tb-role" className="field" value={currentRole} disabled={busy}
                onChange={(e) => {
                  const r = e.target.value as Role;
                  setRole(r);
                  if (r !== 'owner') void applyRole(r);
                }}>
                <option value="guest">guest (khách)</option>
                <option value="renter">renter (người thuê)</option>
                <option value="owner">owner (chủ nhà)</option>
              </select>
            </div>
            {currentRole === 'owner' && (
              <>
                <div>
                  <label htmlFor="tb-owner" className={label}>owner_id</label>
                  <input id="tb-owner" className="field w-24" value={currentOwner} onChange={(e) => setOwnerId(e.target.value)} />
                </div>
                <button className="btn" disabled={busy || !currentOwner.trim()} onClick={() => applyRole('owner', currentOwner.trim())}>Áp dụng vai</button>
              </>
            )}
          </div>

          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="tb-clock" className={label}>Giờ (+07:00)</label>
              <input id="tb-clock" type="datetime-local" className="field" value={clock} onChange={(e) => setClock(e.target.value)} />
            </div>
            <button className="btn" disabled={busy || !clock}
              onClick={() => run(async () => { await api.setClock(`${clock.slice(0, 16)}:00+07:00`); return 'Đã đặt giờ.'; }, false)}>Đặt giờ</button>
          </div>

          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="tb-task" className={label}>Task ID</label>
              <input id="tb-task" className="field w-20" value={currentTask} onChange={(e) => setTaskId(e.target.value)} />
            </div>
            <button className="btn" disabled={busy || !currentTask.trim()}
              onClick={() => run(async () => { await api.setTask(currentTask.trim()); return 'Đã đặt task.'; }, false)}>Đặt task</button>
          </div>

          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <legend className={label}>Dữ liệu tin đăng</legend>
            {([['append', 'Nạp thêm (append)'], ['replace', 'Xoá hết rồi nạp (replace)']] as const).map(([m, text]) => (
              <label key={m} className="flex min-h-9 items-center gap-1.5">
                <input type="radio" name="import-mode" className="accent-emerald-700" checked={mode === m} onChange={() => setMode(m)} />{text}
              </label>
            ))}
            <input id="tb-import" type="file" accept=".json,application/json" className="peer sr-only" disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void importFile(file);
              }} />
            <label htmlFor="tb-import" className="btn cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-700 peer-disabled:opacity-50">Nạp JSON</label>
          </fieldset>

          <button className="btn border-red-300 text-red-800 hover:border-red-400 hover:bg-red-50" disabled={busy}
            onClick={() => {
              if (window.confirm('Xoá toàn bộ dữ liệu và trí nhớ?')) void run(async () => { await api.reset(); return 'Đã reset.'; }, true);
            }}>Reset toàn bộ</button>
        </div>
      </div>

      {status && (
        <p role={status.error ? 'alert' : 'status'} className={`px-4 pb-2 ${open ? 'bg-slate-50' : ''} ${status.error ? 'text-red-700' : 'text-emerald-800'}`}>{status.text}</p>
      )}
    </header>
  );
}
