// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import type { AssistantBlock, ChatResponse } from '@gofind/shared/contracts';
import { bookingCard, listing, messageCard, SLOT_B } from '../test/fixtures';
import { mockApi, renderWithApi } from '../test/utils';
import { Chat } from './Chat';

const reply = (blocks: AssistantBlock[]): ChatResponse =>
  ({ turn: 1, task_id: 'T', blocks, usage: { calls: 2, input_tokens: 100, output_tokens: 30 } });
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const chat = (api: ReturnType<typeof mockApi>, props = {}) =>
  renderWithApi(<Chat restore={false} onShowPlan={() => {}} onEditBrief={() => {}} {...props} />, api);

async function send(text: string) {
  fireEvent.change(screen.getByLabelText('Tin nhắn'), { target: { value: text } });
  fireEvent.click(button('Gửi'));
}

test('renders every block type and the token usage', async () => {
  const onShowPlan = vi.fn();
  const onEditBrief = vi.fn();
  const api = mockApi({ chat: () => reply([
    { type: 'text', text: 'Đây là kết quả' },
    { type: 'listings', items: [listing()] },
    { type: 'comparison', text: 'So sánh', table: [{ id: 'T001', price_vnd: 1_000_000 }] },
    { type: 'assumptions', items: [{ key: 'viewing_date', text: 'Xem ngày 10/01' }] },
    { type: 'notice', level: 'warn', text: 'Lưu ý' },
    { type: 'plan', plan_id: 'PL-9' },
    { type: 'confirmation', card: bookingCard() },
  ]) });
  chat(api, { onShowPlan, onEditBrief });
  await send('xin chào');
  expect(await screen.findByText('Đây là kết quả')).toBeTruthy();
  for (const t of ['xin chào', 'Căn thử nghiệm', 'So sánh', 'Xem ngày 10/01', 'Lưu ý']) expect(screen.getByText(t)).toBeTruthy();
  expect(screen.getByText(/2 lần gọi model/)).toBeTruthy();
  expect(api.chat).toHaveBeenCalledWith({ text: 'xin chào' });
  fireEvent.click(button('Xem kế hoạch'));
  expect(onShowPlan).toHaveBeenCalled();
  fireEvent.click(button('Sửa'));
  expect(onEditBrief).toHaveBeenCalled();
});

test('quick reply posts quick_reply; only one question and only the latest is clickable', async () => {
  const q = (id: string, label: string): AssistantBlock => ({ type: 'question', id, text: `Hỏi ${label}`, options: [{ label, value: `v-${label}` }] });
  const api = mockApi({ chat: (req: any) => (req.text ? reply([q('q1', 'A'), q('q2', 'B')]) : reply([q('q3', 'C')])) });
  chat(api);
  await send('tìm nhà');
  await screen.findByText('Hỏi A');
  expect(screen.queryByText('Hỏi B')).toBeNull();
  fireEvent.click(button('A'));
  await screen.findByText('Hỏi C');
  expect(api.chat).toHaveBeenLastCalledWith({ quick_reply: { question_id: 'q1', value: 'v-A' } });
  expect(button('A').disabled).toBe(true);
  expect(button('C').disabled).toBe(false);
});

test('edit swaps the token, refreshes the linked message, then each execute uses its own id and newest token', async () => {
  const api = mockApi({
    chat: () => reply([{ type: 'confirmation', card: bookingCard() }, { type: 'confirmation', card: messageCard() }]),
    editConfirmation: (id: string) => (id === 'CF-book'
      ? bookingCard({ token: 'tok-book-2', params: { listing_id: 'T001', slot: SLOT_B } })
      : messageCard({ token: 'tok-msg-2', params: { ...messageCard().params, slot: SLOT_B, text: 'Hẹn T7 10/01 15:00' } })),
  });
  chat(api);
  await send('đặt lịch');
  await screen.findByLabelText('Khung giờ');
  expect(screen.getByText('Cần xác nhận đặt lịch trước khi gửi tin.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Khung giờ'), { target: { value: SLOT_B } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Lưu thay đổi' })[0]);
  await waitFor(() => expect((screen.getByLabelText('Nội dung tin nhắn') as HTMLTextAreaElement).value).toBe('Hẹn T7 10/01 15:00'));
  expect(api.editConfirmation.mock.calls).toEqual([['CF-book', { slot: SLOT_B }], ['CF-msg', {}]]);

  fireEvent.click(screen.getAllByRole('button', { name: 'Xác nhận' })[0]);
  await screen.findByText('Đã thực hiện');
  expect(api.executeConfirmation).toHaveBeenLastCalledWith('CF-book', 'tok-book-2');
  expect(screen.queryByText('Cần xác nhận đặt lịch trước khi gửi tin.')).toBeNull();
  fireEvent.click(button('Xác nhận'));
  await waitFor(() => expect(screen.getAllByText('Đã thực hiện')).toHaveLength(2));
  expect(api.executeConfirmation).toHaveBeenLastCalledWith('CF-msg', 'tok-msg-2');
});

test('nothing is executed without the confirm button', async () => {
  const api = mockApi({ chat: () => reply([{ type: 'confirmation', card: bookingCard() }]) });
  chat(api);
  await send('đặt lịch ngay');
  await screen.findByLabelText('Khung giờ');
  fireEvent.click(button('Bỏ qua'));
  expect(screen.queryByRole('button', { name: 'Xác nhận' })).toBeNull();
  expect(api.executeConfirmation).not.toHaveBeenCalled();
});

test('a failed send shows the error and keeps the text for retry', async () => {
  const api = mockApi({ chat: () => { throw new Error('mất mạng'); } });
  chat(api);
  await send('tìm nhà');
  expect((await screen.findByRole('alert')).textContent).toContain('mất mạng');
  expect((screen.getByLabelText('Tin nhắn') as HTMLInputElement).value).toBe('tìm nhà');
});

test('restores the session transcript only when asked to', async () => {
  const session = () => ({ messages: [{ role: 'user', text: 'câu cũ' }, { role: 'assistant', text: '', blocks: [{ type: 'text', text: 'trả lời cũ' }] }] });
  const { unmount } = chat(mockApi({ session }), { restore: true });
  expect(await screen.findByText('trả lời cũ')).toBeTruthy();
  unmount();
  const api = mockApi({ session });
  chat(api);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText('câu cũ')).toBeNull();
});

test('"Bỏ qua" cancels the card on the server, not only in the browser', async () => {
  const card = bookingCard();
  const api = mockApi({ chat: () => reply([{ type: 'confirmation', card }]), cancelConfirmation: () => ({ ...card, status: 'cancelled' }) });
  chat(api);
  await send('đặt lịch ngay');
  await screen.findByLabelText('Khung giờ');
  fireEvent.click(button('Bỏ qua'));
  await waitFor(() => expect(api.cancelConfirmation).toHaveBeenCalledWith(card.id));
  expect(screen.queryByRole('button', { name: 'Xác nhận' })).toBeNull();
});

test('a replaced value has a button back that sends the undo; it works only on the latest reply', async () => {
  const undo = { label: 'Dùng lại 10 triệu', value: '10000000' };
  const api = mockApi({ chat: () => reply([{ type: 'text', text: 'Mình đã đổi' }, { type: 'assumptions', items: [{ key: 'budget_max_vnd', text: 'Ngân sách tối đa: 13 triệu', undo }, { key: 'bedrooms', text: 'Số phòng ngủ: 2' }] }]) });
  chat(api);
  await send('giá dưới 13tr đi');
  fireEvent.click(await screen.findByRole('button', { name: undo.label }));
  await waitFor(() => expect(api.chat).toHaveBeenLastCalledWith({ quick_reply: { question_id: 'undo:budget_max_vnd', value: undo.value } }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: undo.label })).toHaveLength(2));
  const [first, latest] = screen.getAllByRole('button', { name: undo.label }) as HTMLButtonElement[];
  expect(first.disabled).toBe(true); expect(latest.disabled).toBe(false);
});

test('after a confirm, what the server says was done is added to the chat', async () => {
  const api = mockApi({
    chat: () => reply([{ type: 'confirmation', card: bookingCard() }]),
    executeConfirmation: () => ({ ok: true, result: 'x', blocks: [{ type: 'text', text: 'Đã đặt lịch xem T001 lúc T7 10/01 09:00.' }] }),
  });
  chat(api);
  await send('đặt lịch');
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
  expect(await screen.findByText('Đã đặt lịch xem T001 lúc T7 10/01 09:00.')).toBeTruthy();
  expect(screen.getByText('Đã thực hiện')).toBeTruthy();
});

test('an empty chat offers examples that send themselves', async () => {
  const api = mockApi({ chat: () => reply([{ type: 'text', text: 'ok' }]) });
  chat(api);
  const example = screen.getByRole('button', { name: 'Có căn nào mới không?' });
  fireEvent.click(example);
  await screen.findByText('ok');
  expect(api.chat).toHaveBeenCalledWith({ text: 'Có căn nào mới không?' });
  expect(screen.queryByRole('button', { name: 'Có căn nào mới không?' })).toBeNull();
});

test('Enter sends, Shift+Enter and an unfinished Vietnamese composition do not', async () => {
  const api = mockApi({ chat: () => reply([]) });
  chat(api);
  const box = screen.getByLabelText('Tin nhắn');
  fireEvent.change(box, { target: { value: 'tìm nhà' } });
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
  fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
  expect(api.chat).not.toHaveBeenCalled();
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() => expect(api.chat).toHaveBeenCalledTimes(1));
});

test('listings are numbered; booking from one names it by id; a home that already has a card has no button', async () => {
  const items = [listing(), listing({ id: 'T002', title: 'Căn hai' })];
  const api = mockApi({ chat: () => reply([{ type: 'listings', items }, { type: 'confirmation', card: bookingCard() }]) });
  chat(api);
  await send('tìm nhà');
  expect(await screen.findByText('Căn 2')).toBeTruthy();
  const book = screen.getAllByRole('button', { name: /^Đặt lịch xem/ });
  expect(book).toHaveLength(1);
  fireEvent.click(book[0]!);
  await waitFor(() => expect(api.chat).toHaveBeenLastCalledWith({ text: 'Đặt lịch xem căn T002' }));
});

test('the only listing found can be booked from its card too', async () => {
  const api = mockApi({ chat: () => reply([{ type: 'listings', items: [listing()] }]) });
  chat(api);
  await send('tìm nhà');
  fireEvent.click(await screen.findByRole('button', { name: /^Đặt lịch xem/ }));
  await waitFor(() => expect(api.chat).toHaveBeenLastCalledWith({ text: 'Đặt lịch xem căn T001' }));
});

test('one listing shown while its viewing time is being asked: the question is the way to book, no button on the card', async () => {
  const ask: AssistantBlock = { type: 'question', id: 'missing_required:viewing_time', text: 'Bạn muốn xem lúc nào?', options: [{ label: 'T7 10/01 09:00', value: 'slot-a' }] };
  const api = mockApi({ chat: () => reply([{ type: 'listings', items: [listing()] }, ask]) });
  chat(api);
  await send('lấy căn này');
  expect(await screen.findByText('Bạn muốn xem lúc nào?')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Đặt lịch xem/ })).toBeNull();
});

test('dismissing a booking also closes the message that depended on it', async () => {
  const api = mockApi({ chat: () => reply([{ type: 'confirmation', card: bookingCard() }, { type: 'confirmation', card: messageCard() }]) });
  chat(api);
  await send('đặt lịch');
  await screen.findByLabelText('Khung giờ');
  fireEvent.click(screen.getAllByRole('button', { name: 'Bỏ qua' })[0]!);
  expect(screen.queryByRole('button', { name: 'Xác nhận' })).toBeNull();
});

test('cards waiting for the user are announced next to the input until they are dealt with', async () => {
  const api = mockApi({ chat: () => reply([{ type: 'confirmation', card: bookingCard() }, { type: 'confirmation', card: messageCard() }]) });
  chat(api);
  await send('đặt lịch');
  const jump = await screen.findByRole('button', { name: '2 thẻ chờ bạn xác nhận' });
  const seen = vi.fn();
  Element.prototype.scrollIntoView = seen;
  fireEvent.click(jump);
  expect(seen).toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'Bỏ qua' })[0]!);
  expect(screen.queryByRole('button', { name: /chờ bạn xác nhận/ })).toBeNull();
});
