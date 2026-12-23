// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { mockApi, renderWithApi } from '../test/utils';
import { Toolbar } from './Toolbar';

const setup = (api = mockApi(), open = true) => {
  const onDataChanged = vi.fn();
  renderWithApi(<Toolbar onDataChanged={onDataChanged} />, api);
  if (open) fireEvent.click(screen.getByRole('button', { name: /Công cụ giám khảo/ }));
  return { api, onDataChanged };
};
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

test('choosing owner reveals owner_id and sends both', async () => {
  const { api, onDataChanged } = setup();
  expect(screen.queryByLabelText('owner_id')).toBeNull();
  change('Vai', 'owner');
  expect(api.setRole).not.toHaveBeenCalled();
  change('owner_id', 'O-77');
  click('Áp dụng vai');
  await waitFor(() => expect(onDataChanged).toHaveBeenCalled());
  expect(api.setRole).toHaveBeenCalledWith('owner', 'O-77');
});

test('other roles apply immediately', async () => {
  const { api } = setup();
  change('Vai', 'guest');
  await waitFor(() => expect(api.setRole).toHaveBeenCalledWith('guest', undefined));
});

test('datetime-local is read as +07:00', async () => {
  const { api } = setup();
  change('Giờ (+07:00)', '2026-03-04T05:06');
  click('Đặt giờ');
  await waitFor(() => expect(api.setClock).toHaveBeenCalledWith('2026-03-04T05:06:00+07:00'));
});

test('task id, new session, and reset only after confirming', async () => {
  const { api, onDataChanged } = setup();
  change('Task ID', 'T7');
  click('Đặt task');
  await waitFor(() => expect(api.setTask).toHaveBeenCalledWith('T7'));
  await waitFor(() => expect(onDataChanged).toHaveBeenLastCalledWith(false));
  click('Phiên mới');
  await waitFor(() => expect(onDataChanged).toHaveBeenLastCalledWith(true));
  expect(api.newSession).toHaveBeenCalled();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  click('Reset toàn bộ');
  expect(api.reset).not.toHaveBeenCalled();
  click('Reset toàn bộ');
  await waitFor(() => expect(api.reset).toHaveBeenCalledTimes(1));
  confirm.mockRestore();
});

test('import sends the parsed file with the chosen mode and reports rejected records', async () => {
  const api = mockApi({ importData: () => ({ listings: 2, places: 1, errors: [{ index: 3, id: 'X', message: 'thiếu contact' }] }) });
  setup(api);
  fireEvent.click(screen.getByLabelText(/^Xoá hết rồi nạp/));
  const file = new File(['{"listings":[]}'], 'd.json', { type: 'application/json' });
  fireEvent.change(screen.getByLabelText('Nạp JSON'), { target: { files: [file] } });
  await screen.findByText(/thiếu contact/);
  expect(api.importData).toHaveBeenCalledWith('replace', { listings: [] });
});

test('invalid JSON is reported and nothing is sent', async () => {
  const { api } = setup();
  fireEvent.change(screen.getByLabelText('Nạp JSON'), { target: { files: [new File(['oops'], 'd.json')] } });
  await screen.findByText(/không phải JSON/);
  expect(api.importData).not.toHaveBeenCalled();
});

test('server errors are shown', async () => {
  const api = mockApi({ setTask: () => { throw new Error('boom'); } });
  setup(api);
  change('Task ID', 'T1');
  click('Đặt task');
  await screen.findByText(/boom/);
});

test('judge tools are folded away until asked for; the current role, time and task stay in view', async () => {
  const api = mockApi({ session: () => ({ viewer: { role: 'guest', user_id: 'u' }, task_id: 'T9', now: '2026-03-04T05:06:00+07:00' }) });
  setup(api, false);
  const toggle = screen.getByRole('button', { name: /Công cụ giám khảo/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  await waitFor(() => expect(toggle.textContent).toMatch(/guest.*04\/03\/2026 05:06.*T9/));
  expect(screen.getByLabelText('Task ID').closest('[hidden]')).toBeTruthy();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByLabelText('Task ID').closest('[hidden]')).toBeNull();
});
