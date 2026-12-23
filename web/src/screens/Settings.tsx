import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useApi } from '../api/context';

/** What the user can do about a failed connection test; the code itself is always shown next to it. */
function advice(error: string): string {
  const status = /http_(\d+)/.exec(error)?.[1];
  if (status === '401' || status === '403') return 'Key không đúng hoặc không có quyền.';
  if (status === '404') return 'Sai Base URL hoặc tên model.';
  if (status === '429') return 'Key đã hết hạn mức, thử lại sau hoặc đổi model.';
  if (status?.startsWith('5')) return 'Model đang quá tải, thử lại sau ít phút.';
  if (error.startsWith('timeout')) return 'Model không trả lời kịp, thử lại hoặc đổi model.';
  if (error.startsWith('network_error')) return 'Không tới được Base URL. App chạy trong Docker mà model ở máy bạn thì dùng host.docker.internal thay cho localhost.';
  return '';
}

/**
 * Model settings. The key lives only in this component's state until submit, then is cleared. It is deliberately
 * not sent through useMutation, whose cache would keep the request variables.
 */
export function Settings() {
  const api = useApi();
  const settings = useQuery({ queryKey: ['llm-settings'], queryFn: api.getLlmSettings });
  const [baseUrl, setBaseUrl] = useState<string>();
  const [model, setModel] = useState<string>();
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string }>();

  const url = baseUrl ?? settings.data?.baseUrl ?? '';
  const modelName = model ?? settings.data?.model ?? '';

  async function run(action: () => Promise<{ error: boolean; text: string }>, secret?: string) {
    setBusy(true);
    setStatus(undefined);
    const hide = (text: string) => (secret ? text.split(secret).join('[key]') : text);
    try {
      const r = await action();
      setStatus({ error: r.error, text: hide(r.text) });
    } catch (e) {
      setStatus({ error: true, text: hide((e as Error).message) });
    } finally {
      await settings.refetch();
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const key = apiKey.trim();
    setApiKey('');
    void run(async () => {
      await api.saveLlmSettings({ baseUrl: url.trim(), model: modelName.trim(), apiKey: key });
      return { error: false, text: 'Đã lưu cấu hình.' };
    }, key);
  }

  return (
    <section className="panel mx-auto max-w-xl space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Cài đặt model</h2>
        <p className="text-sm text-slate-600">Chưa nhập thì app vẫn chạy ở chế độ mock, không tốn token.</p>
      </div>
      <form onSubmit={save} className="space-y-3" autoComplete="off">
        <div>
          <label htmlFor="st-url" className="block text-sm font-medium">Base URL</label>
          <input id="st-url" className="field w-full" value={url} onChange={(e) => setBaseUrl(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">
            Nếu model chạy trên máy bạn (Ollama), dùng <code>http://host.docker.internal:11434/v1</code>
          </p>
        </div>
        <div>
          <label htmlFor="st-model" className="block text-sm font-medium">Model</label>
          <input id="st-model" className="field w-full" value={modelName} onChange={(e) => setModel(e.target.value)} />
        </div>
        <div>
          <label htmlFor="st-key" className="block text-sm font-medium">API key</label>
          <input id="st-key" type="password" autoComplete="new-password" className="field w-full" value={apiKey}
            onChange={(e) => setApiKey(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">
            Key chỉ giữ trong bộ nhớ máy chủ, không lưu lại trên trình duyệt. Ollama không cần key thật: nhập chuỗi bất kỳ.
          </p>
        </div>
        <button type="submit" className="btn-primary" disabled={busy || !url.trim() || !modelName.trim() || !apiKey.trim()}>Lưu</button>
      </form>

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 text-sm">
        <span>Key hiện tại:</span>
        {settings.data?.hasKey ? <code>{settings.data.apiKeyMasked}</code> : <span className="text-slate-500">chưa có (chế độ mock)</span>}
        <button className="btn" disabled={busy} onClick={() => {
          // A filled form that was not saved yet is saved first: testing the old (or no) config would mislead.
          const key = apiKey.trim();
          const unsaved = key && url.trim() && modelName.trim();
          if (unsaved) setApiKey('');
          void run(async () => {
            if (unsaved) await api.saveLlmSettings({ baseUrl: url.trim(), model: modelName.trim(), apiKey: key });
            const r = await api.testLlm();
            if (r.ok) return { error: false, text: `Kết nối được.${r.message ? ` ${r.message}` : ''}` };
            if (r.error === 'no_config') return { error: true, text: 'Chưa có cấu hình: điền Base URL, Model, API key rồi bấm Lưu.' };
            return { error: true, text: `Không kết nối được. ${advice(r.error ?? '')} (${r.error ?? r.message ?? 'lỗi không rõ'})`.replace('  ', ' ') };
          }, key || undefined);
        }}>Kiểm tra kết nối</button>
        <button className="btn" disabled={busy || !settings.data?.hasKey}
          onClick={() => run(async () => { await api.deleteLlmSettings(); return { error: false, text: 'Đã xoá key.' }; })}>Xoá key</button>
      </div>

      {settings.isError && <p role="alert" className="text-sm text-red-700">Không đọc được cấu hình: {settings.error.message}</p>}
      {status && <p role={status.error ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm ${status.error ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900'}`}>{status.text}</p>}
    </section>
  );
}
