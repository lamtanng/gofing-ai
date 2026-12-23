// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { Brief as BriefData } from '@gofind/shared/contracts';
import { mockApi, renderWithApi } from '../test/utils';
import { Brief } from './Brief';

const at = '2026-01-02T03:04:00+07:00';
const data: BriefData = {
  budget_max_vnd: { key: 'budget_max_vnd', value: 7_000_000, status: 'confirmed', source: 'user_message', confirmed_at: at, updated_at: at,
    pending_conflict: { value: 8_500_000, at } },
  bedrooms: { key: 'bedrooms', value: 3, status: 'inferred', source: 'inferred_from:m1', updated_at: at },
  areas: { key: 'areas', value: ['Khu A', 'Khu B'], status: 'stale', source: 'quick_reply', confirmed_at: at, updated_at: at },
};
const row = (label: string) => within(screen.getByRole('row', { name: new RegExp(label) }));
async function setup() {
  const api = mockApi({ getBrief: () => data });
  renderWithApi(<Brief />, api);
  await screen.findByText('Khu A, Khu B');
  return api;
}

test('renders value, status, source and confirmation time for every criterion', async () => {
  await setup();
  expect(row('Ngân sách tối đa').getByText('7 triệu')).toBeTruthy();
  expect(row('Ngân sách tối đa').getByText('Đã chốt')).toBeTruthy();
  expect(row('Ngân sách tối đa').getByText('02/01/2026 03:04')).toBeTruthy();
  expect(row('Phòng ngủ').getByText('Suy đoán')).toBeTruthy();
  expect(row('Phòng ngủ').getByText('Suy từ câu của bạn')).toBeTruthy();
  expect(row('Khu vực').getByText('Cần xác nhận lại')).toBeTruthy();
  expect(row('Thú cưng').getByText('Chưa có')).toBeTruthy();
  expect(row('Thú cưng').queryByRole('button', { name: 'Xoá' })).toBeNull();
  expect(row('Ngân sách tối đa').queryByRole('button', { name: 'Xác nhận' })).toBeNull();
});

test('confirm re-sends the current value; a conflict offers both values', async () => {
  const api = await setup();
  fireEvent.click(row('Phòng ngủ').getByRole('button', { name: 'Xác nhận' }));
  await waitFor(() => expect(api.patchBrief).toHaveBeenLastCalledWith('bedrooms', 3));
  await waitFor(() => expect((screen.getByRole('button', { name: 'Dùng 8,5 triệu' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Dùng 8,5 triệu' }));
  await waitFor(() => expect(api.patchBrief).toHaveBeenLastCalledWith('budget_max_vnd', 8_500_000));
});

test('editing converts the typed text to the value type, then reloads the brief', async () => {
  const api = await setup();
  fireEvent.click(row('Ngân sách tối đa').getByRole('button', { name: 'Sửa' }));
  fireEvent.change(screen.getByLabelText('Giá trị Ngân sách tối đa'), { target: { value: '9tr5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(api.patchBrief).toHaveBeenCalledWith('budget_max_vnd', 9_500_000));
  await waitFor(() => expect(api.getBrief).toHaveBeenCalledTimes(2));
});

test('unreadable input is rejected without a request', async () => {
  const api = await setup();
  fireEvent.click(row('Ngân sách tối đa').getByRole('button', { name: 'Sửa' }));
  fireEvent.change(screen.getByLabelText('Giá trị Ngân sách tối đa'), { target: { value: 'rẻ thôi' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Chưa hiểu');
  expect(api.patchBrief).not.toHaveBeenCalled();
});

test('delete one criterion; clearing everything asks first', async () => {
  const api = await setup();
  fireEvent.click(row('Khu vực').getByRole('button', { name: 'Xoá' }));
  await waitFor(() => expect(api.deleteBrief).toHaveBeenCalledWith('areas'));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const all = () => screen.getByRole('button', { name: 'Xoá toàn bộ trí nhớ' }) as HTMLButtonElement;
  await waitFor(() => expect(all().disabled).toBe(false));
  fireEvent.click(all());
  await waitFor(() => expect(api.clearBrief).toHaveBeenCalled());
  confirm.mockRestore();
});

test('no internal codes: a date reads as a date, a place by the name the user gave', async () => {
  const api = mockApi({ getBrief: () => ({
    viewing_date: { key: 'viewing_date', value: '2026-01-10', status: 'confirmed', source: 'user_message', confirmed_at: at, updated_at: at },
    landmark: { key: 'landmark', value: 'P07', raw: 'ga trung tâm', status: 'confirmed', source: 'user_message', confirmed_at: at, updated_at: at },
  }) });
  renderWithApi(<Brief />, api);
  expect(await screen.findByText('Thứ 7, 10/01/2026')).toBeTruthy();
  expect(row('Mốc địa điểm').getByText('ga trung tâm')).toBeTruthy();
  expect(row('Mốc địa điểm').queryByText(/P07/)).toBeNull();
  expect(row('Mốc địa điểm').getByText('Bạn nói trong chat')).toBeTruthy();
});
