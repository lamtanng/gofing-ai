// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { App } from './App';
import { mockApi, renderWithApi } from './test/utils';

test('has the four tabs and switches between them', async () => {
  renderWithApi(<App />, mockApi());
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Chat', 'Nhu cầu', 'Kế hoạch & Log', 'Cài đặt']);
  fireEvent.click(screen.getByRole('tab', { name: 'Cài đặt' }));
  expect(await screen.findByText('Cài đặt model')).toBeTruthy();
});

test('a role change clears the transcript, which may hold data shown to the previous role', async () => {
  const api = mockApi({ chat: () => ({ turn: 1, task_id: 'T', blocks: [{ type: 'text', text: 'trả lời' }], usage: { calls: 0, input_tokens: 0, output_tokens: 0 } }) });
  renderWithApi(<App />, api);
  fireEvent.change(screen.getByLabelText('Tin nhắn'), { target: { value: 'hỏi' } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
  await screen.findByText('trả lời');
  fireEvent.click(screen.getByRole('tab', { name: 'Cài đặt' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
  expect(screen.getByText('trả lời')).toBeTruthy(); // switching tabs keeps it
  fireEvent.change(screen.getByLabelText('Vai'), { target: { value: 'guest' } });
  await waitFor(() => expect(screen.queryByText('trả lời')).toBeNull());
});

test('brief and plan tabs show their screens', async () => {
  renderWithApi(<App />, mockApi());
  fireEvent.click(screen.getByRole('tab', { name: 'Nhu cầu' }));
  expect(await screen.findByText('Search Brief')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Kế hoạch & Log' }));
  expect(await screen.findByText('Kế hoạch gần nhất')).toBeTruthy();
});

test('the header says which model is in use and leads to the settings', async () => {
  renderWithApi(<App />, mockApi());
  fireEvent.click(await screen.findByRole('button', { name: /Chưa nhập model/ }));
  expect(await screen.findByText('Cài đặt model')).toBeTruthy();
});
