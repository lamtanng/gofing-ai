// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { ApiError } from '../api/client';
import { bookingCard, messageCard, SLOT_B } from '../test/fixtures';
import { ConfirmationCard } from './ConfirmationCard';

const noop = async () => {};
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const props = { onSave: noop, onExecute: noop, onReload: noop, onDismiss: () => {} };

test('booking: slot dropdown from options and a note; only the changed fields are saved', () => {
  const onSave = vi.fn(noop);
  render(<ConfirmationCard {...props} card={bookingCard()} onSave={onSave} />);
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['T7 10/01 09:00', 'T7 10/01 15:00']);
  expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull(); // nothing to save yet
  fireEvent.change(screen.getByLabelText('Khung giờ'), { target: { value: SLOT_B } });
  // unsaved edits must not be confirmable: the server would execute the old parameters
  expect(button('Xác nhận').disabled).toBe(true);
  fireEvent.click(button('Lưu thay đổi'));
  expect(onSave).toHaveBeenCalledWith({ slot: SLOT_B });
});

test('message: textarea with the exact text', () => {
  const onSave = vi.fn(noop);
  render(<ConfirmationCard {...props} card={messageCard()} onSave={onSave} />);
  const box = screen.getByLabelText('Nội dung tin nhắn') as HTMLTextAreaElement;
  expect(box.value).toBe('Hẹn T7 10/01 09:00');
  fireEvent.change(box, { target: { value: 'Chào bạn' } });
  fireEvent.click(button('Lưu thay đổi'));
  expect(onSave).toHaveBeenCalledWith({ text: 'Chào bạn' });
});

test('a failed execute shows the reason and offers to reload the card', async () => {
  const onReload = vi.fn(noop);
  const onExecute = async () => { throw new ApiError('x', 409, 'expired'); };
  render(<ConfirmationCard {...props} card={bookingCard()} onExecute={onExecute} onReload={onReload} />);
  fireEvent.click(button('Xác nhận'));
  expect((await screen.findByRole('alert')).textContent).toContain('hết hạn');
  fireEvent.click(button('Tải lại thẻ'));
  expect(onReload).toHaveBeenCalled();
});

test('a used card has no actions left', () => {
  render(<ConfirmationCard {...props} card={bookingCard({ status: 'used' })} />);
  expect(screen.getByText('Đã thực hiện')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

test('a refused edit is explained in words, not by its code', async () => {
  render(<ConfirmationCard {...props} card={messageCard()} onSave={async () => { throw new ApiError('text_empty', 400); }} />);
  fireEvent.change(screen.getByLabelText('Nội dung tin nhắn'), { target: { value: ' ' } }); fireEvent.click(screen.getByText('Lưu thay đổi'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/không được để trống/);
});

test('a message waiting for its booking cannot be confirmed yet, and says why; the card names the home', () => {
  render(<ConfirmationCard {...props} card={messageCard()} title="Căn thử nghiệm" waitingOnBooking />);
  expect(button('Xác nhận').disabled).toBe(true);
  expect(screen.getByText('Cần xác nhận đặt lịch trước khi gửi tin.')).toBeTruthy();
  expect(screen.getByText(/Căn thử nghiệm/)).toBeTruthy();
});
