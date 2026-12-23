import type {
  Brief, BriefKey, ChatRequest, ChatResponse, ConfirmationCard, ExecuteFailure, LlmCallRecord, Plan, Role, AssistantBlock, Viewer,
} from '@gofind/shared/contracts';

// Response shapes not (yet) in shared/contracts; the server must match these.
export type SessionMessage = { role: 'user' | 'assistant'; text: string; blocks?: AssistantBlock[] };
export type SessionView = { messages?: SessionMessage[]; viewer?: Viewer; task_id?: string; now?: string };
export type LogView = { latest_plan_id?: string | null; calls: LlmCallRecord[] };
export type AuditRow = {
  id: number; at: string; actor_json?: string; action: string; confirmation_id: string | null;
  event: string; reason: string | null; params_json: string | null;
};
export type LlmSettingsView = { hasKey: boolean; baseUrl?: string; model?: string; apiKeyMasked?: string };
export type LlmTestResult = { ok: boolean; message?: string; error?: string; latency_ms?: number };
export type ImportResult = { listings: number; places: number; errors: { index: number; id?: string; message: string }[] };
export type ConfirmationPatch = { slot?: string; note?: string; text?: string };

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason?: ExecuteFailure) {
    super(message);
    this.name = 'ApiError';
  }
}

export function createApi(fetchFn: typeof fetch = (...a) => fetch(...a)) {
  async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await fetchFn(url, {
      method,
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const data = (await res.json().catch(() => undefined)) as any;
    if (!res.ok) throw new ApiError(data?.message ?? data?.error ?? `Lỗi máy chủ (${res.status})`, res.status, data?.reason);
    return data as T;
  }
  const id = encodeURIComponent;

  return {
    chat: (req: ChatRequest) => request<ChatResponse>('POST', '/api/chat', req),
    session: () => request<SessionView>('GET', '/api/session'),

    getBrief: () => request<Brief>('GET', '/api/brief'),
    patchBrief: (key: BriefKey, value: unknown) => request<unknown>('PATCH', `/api/brief/${key}`, { value }),
    deleteBrief: (key: BriefKey) => request<unknown>('DELETE', `/api/brief/${key}`),
    clearBrief: () => request<unknown>('DELETE', '/api/brief'),

    editConfirmation: (cardId: string, patch: ConfirmationPatch) =>
      request<ConfirmationCard>('POST', `/api/confirmations/${id(cardId)}/edit`, patch),
    async executeConfirmation(cardId: string, token: string) {
      const r = await request<{ ok: boolean; reason?: ExecuteFailure; result?: unknown; blocks?: AssistantBlock[] }>(
        'POST', `/api/confirmations/${id(cardId)}/execute`, { token });
      if (r?.ok === false) throw new ApiError('Không thực hiện được', 200, r.reason);
      return r;
    },

    cancelConfirmation: (cardId: string) => request<ConfirmationCard>('POST', `/api/confirmations/${id(cardId)}/cancel`),

    getPlan: (planId: string) => request<Plan>('GET', `/api/plans/${id(planId)}`),
    getLog: () => request<LogView>('GET', '/api/log'),
    getAudit: () => request<AuditRow[]>('GET', '/api/audit'),

    async getLlmSettings(): Promise<LlmSettingsView> {
      // Copy only the known masked fields: nothing else may reach the query cache.
      const s = await request<LlmSettingsView>('GET', '/api/settings/llm');
      return { hasKey: !!s?.hasKey, baseUrl: s?.baseUrl, model: s?.model, apiKeyMasked: s?.apiKeyMasked };
    },
    saveLlmSettings: (s: { baseUrl: string; model: string; apiKey: string }) => request<unknown>('POST', '/api/settings/llm', s),
    testLlm: () => request<LlmTestResult>('POST', '/api/settings/llm/test'),
    deleteLlmSettings: () => request<unknown>('DELETE', '/api/settings/llm'),

    importData: (mode: 'append' | 'replace', data: unknown) => request<ImportResult>('POST', `/api/admin/import?mode=${mode}`, data),
    newSession: () => request<unknown>('POST', '/api/admin/new-session'),
    reset: () => request<unknown>('POST', '/api/admin/reset'),
    setRole: (role: Role, owner_id?: string) => request<unknown>('POST', '/api/admin/role', { role, ...(owner_id && { owner_id }) }),
    setClock: (iso: string) => request<unknown>('POST', '/api/admin/clock', { iso }),
    setTask: (task_id: string) => request<unknown>('POST', '/api/admin/task', { task_id }),
  };
}

export type Api = ReturnType<typeof createApi>;
