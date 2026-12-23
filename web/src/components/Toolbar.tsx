import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Role } from '@gofind/shared/contracts';
import { useApi } from '../api/context';

/** Judge tools: role, clock, task id, sessions and dataset import. `onDataChanged(true)` means the transcript is obsolete. */
export function Toolbar({ onDataChanged }: { onDataChanged: (clearChat: boolean) => void }) {
  const api = useApi();
  const session = useQuery({ queryKey: ['session'], queryFn: api.session });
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

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2 text-sm">
      <strong className="text-base text-emerald-700">GoFind</strong>

      <div className="flex items-center gap-1">
        <label htmlFor="tb-role">Vai</label>
        <select id="tb-role" className="field" value={currentRole} disabled={busy}
          onChange={(e) => {
            const r = e.target.value as Role;
            setRole(r);
            if (r !== 'owner') void applyRole(r);
          }}>
          <option value="guest">guest</option>
          <option value="renter">renter</option>
          <option value="owner">owner</option>
        </select>
        {currentRole === 'owner' && (
          <>
            <label htmlFor="tb-owner">owner_id</label>
            <input id="tb-owner" className="field w-24" value={currentOwner} onChange={(e) => setOwnerId(e.target.value)} />
            <button className="btn" disabled={busy || !currentOwner.trim()} onClick={() => applyRole('owner', currentOwner.trim())}>Áp dụng vai</button>
          </>
        )}
      </div>

      <div className="flex items-center gap-1">
        <label htmlFor="tb-clock">Giờ (+07:00)</label>
        <input id="tb-clock" type="datetime-local" className="field" value={clock} onChange={(e) => setClock(e.target.value)} />
        <button className="btn" disabled={busy || !clock}
          onClick={() => run(async () => { await api.setClock(`${clock.slice(0, 16)}:00+07:00`); return 'Đã đặt giờ.'; }, false)}>Đặt giờ</button>
      </div>

      <div className="flex items-center gap-1">
        <label htmlFor="tb-task">Task ID</label>
        <input id="tb-task" className="field w-20" value={currentTask} onChange={(e) => setTaskId(e.target.value)} />
        <button className="btn" disabled={busy || !currentTask.trim()}
          onClick={() => run(async () => { await api.setTask(currentTask.trim()); return 'Đã đặt task.'; }, false)}>Đặt task</button>
      </div>

      <button className="btn" disabled={busy} onClick={() => run(async () => { await api.newSession(); return 'Đã mở phiên mới.'; }, true)}>Phiên mới</button>
      <button className="btn" disabled={busy}
        onClick={() => {
          if (window.confirm('Xoá toàn bộ dữ liệu và trí nhớ?')) void run(async () => { await api.reset(); return 'Đã reset.'; }, true);
        }}>Reset toàn bộ</button>

      <div className="flex items-center gap-2">
        <label htmlFor="tb-import">Nạp JSON</label>
        <input id="tb-import" type="file" accept=".json,application/json" className="w-48 text-xs" disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void importFile(file);
          }} />
        {(['append', 'replace'] as const).map((m) => (
          <label key={m} className="flex items-center gap-1">
            <input type="radio" name="import-mode" checked={mode === m} onChange={() => setMode(m)} />{m}
          </label>
        ))}
      </div>

      {status && (
        <p role={status.error ? 'alert' : 'status'} className={`w-full ${status.error ? 'text-red-700' : 'text-emerald-700'}`}>{status.text}</p>
      )}
    </header>
  );
}
