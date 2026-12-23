// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { mockApi, renderWithApi } from '../test/utils';
import { Settings } from './Settings';

const KEY = 'sk-test-SECRET-1234567890';
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const keyInput = () => screen.getByLabelText('API key') as HTMLInputElement;

function fill() {
  change('Base URL', 'http://x/v1');
  change('Model', 'm1');
  change('API key', KEY);
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
}

test('key is a password field, sent once, then cleared; nothing keeps it', async () => {
  const api = mockApi();
  const set = vi.spyOn(Storage.prototype, 'setItem');
  const { client, container } = renderWithApi(<Settings />, api);
  expect(keyInput().type).toBe('password');
  fill();
  expect(keyInput().value).toBe('');
  await waitFor(() => expect(api.saveLlmSettings).toHaveBeenCalledWith({ baseUrl: 'http://x/v1', model: 'm1', apiKey: KEY }));
  await screen.findByText('Đã lưu cấu hình.');
  expect(api.saveLlmSettings).toHaveBeenCalledTimes(1);
  expect(container.innerHTML).not.toContain(KEY);
  const cached = JSON.stringify([
    client.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]),
    client.getMutationCache().getAll().map((m) => m.state.variables),
  ]);
  expect(cached).not.toContain(KEY);
  expect(set).not.toHaveBeenCalled();
  expect(document.cookie).toBe('');
});

test('key is cleared and never echoed when saving fails', async () => {
  const api = mockApi({ saveLlmSettings: () => { throw new Error(`bad key ${KEY}`); } });
  const { container } = renderWithApi(<Settings />, api);
  fill();
  await screen.findByRole('alert');
  expect(keyInput().value).toBe('');
  expect(container.innerHTML).not.toContain(KEY);
});

test('shows the masked key from the server, tests the connection and deletes the key', async () => {
  const api = mockApi({
    getLlmSettings: () => ({ hasKey: true, baseUrl: 'http://x/v1', model: 'm1', apiKeyMasked: 'sk-…7890' }),
    testLlm: () => ({ ok: false, error: '401 Unauthorized' }),
  });
  renderWithApi(<Settings />, api);
  await screen.findByText('sk-…7890');
  expect((screen.getByLabelText('Base URL') as HTMLInputElement).value).toBe('http://x/v1');
  expect(keyInput().value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
  await screen.findByText(/401 Unauthorized/);
  fireEvent.click(screen.getByRole('button', { name: 'Xoá key' }));
  await waitFor(() => expect(api.deleteLlmSettings).toHaveBeenCalled());
});

test('shows the Ollama hint', () => {
  renderWithApi(<Settings />, mockApi());
  expect(screen.getByText('http://host.docker.internal:11434/v1')).toBeTruthy();
});

test('"Kiểm tra kết nối" with a filled, unsaved form saves first, then tests', async () => {
  const api = mockApi({ getLlmSettings: () => ({ hasKey: false, baseUrl: '', model: '', apiKeyMasked: '' }) });
  renderWithApi(<Settings />, api);
  change('Base URL', 'http://localhost:20128/v1'); change('Model', 'm'); change('API key', KEY);
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
  await waitFor(() => expect(api.testLlm).toHaveBeenCalled());
  expect(api.saveLlmSettings).toHaveBeenCalledWith({ baseUrl: 'http://localhost:20128/v1', model: 'm', apiKey: KEY });
  expect(api.saveLlmSettings.mock.invocationCallOrder[0]).toBeLessThan(api.testLlm.mock.invocationCallOrder[0]);
  expect(keyInput().value).toBe('');
});

test('no saved config → a plain instruction instead of "no_config"', async () => {
  const api = mockApi({ testLlm: () => ({ ok: false, error: 'no_config' }) });
  renderWithApi(<Settings />, api);
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Chưa có cấu hình: điền Base URL, Model, API key rồi bấm Lưu.');
});

test.each([['http_401: x', /key/i], ['http_429: x', /hạn mức/], ['http_503: x', /quá tải/], ['network_error: fetch failed', /host\.docker\.internal/]])('a failed test %s says what to do', async (error, hint) => {
  renderWithApi(<Settings />, mockApi({ testLlm: () => ({ ok: false, error }) }));
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
  const text = (await screen.findByRole('alert')).textContent!;
  expect(text).toMatch(hint);
  expect(text).toContain(error);
});
