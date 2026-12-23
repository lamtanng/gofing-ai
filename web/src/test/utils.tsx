import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { Api } from '../api/client';
import { ApiContext } from '../api/context';

/** Every endpoint is a mock resolving to a harmless default; override what the test cares about. */
export function mockApi(overrides: Partial<Record<keyof Api, (...args: any[]) => unknown>> = {}) {
  const defaults: Record<keyof Api, unknown> = {
    chat: { turn: 1, task_id: 'T', blocks: [], usage: { calls: 0, input_tokens: 0, output_tokens: 0 } },
    session: {}, getBrief: {}, patchBrief: {}, deleteBrief: {}, clearBrief: {}, editConfirmation: {},
    executeConfirmation: { ok: true }, cancelConfirmation: {}, getPlan: undefined, getLog: { calls: [] }, getAudit: [],
    getLlmSettings: { hasKey: false }, saveLlmSettings: {}, testLlm: { ok: true }, deleteLlmSettings: {},
    importData: { listings: 0, places: 0, errors: [] }, newSession: {}, reset: {}, setRole: {}, setClock: {}, setTask: {},
  };
  const api = {} as Record<string, ReturnType<typeof vi.fn>>;
  for (const [name, value] of Object.entries(defaults)) {
    const impl = overrides[name as keyof Api];
    api[name] = vi.fn(impl ? async (...a: any[]) => impl(...a) : async () => value);
  }
  return api as unknown as Api & Record<keyof Api, ReturnType<typeof vi.fn>>;
}

export function renderWithApi(ui: ReactElement, api: Api) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <ApiContext.Provider value={api}>{ui}</ApiContext.Provider>
      </QueryClientProvider>,
    ),
  };
}
