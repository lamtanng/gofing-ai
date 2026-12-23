// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { listing } from '../test/fixtures';
import { ListingCard } from './ListingCard';

/** the value shown under a named fact of the card */
const fact = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling?.textContent;

test('shows price, rooms, size, distance and the phone exactly as sent', () => {
  render(<ListingCard listing={listing({ distance: { km: 2.4, minutes: 7, place_id: 'P1' } })} />);
  expect(screen.getByText('7,5 triệu/tháng')).toBeTruthy();
  expect(fact('Phòng ngủ')).toBe('3 phòng');
  expect(fact('Diện tích')).toBe('55 m²');
  expect(fact('Quãng đường')).toBe('≈ 2,4 km (ước tính), 7\u00a0phút\u00a0xe\u00a0máy');
  expect(screen.getByText(/090\*\*\*\*567/)).toBeTruthy();
  expect(screen.getByText('Trong ngân sách')).toBeTruthy();
});

test('labels: stale price never claims within budget; duplicates, merges and unknown pet policy are flagged', () => {
  render(<ListingCard listing={listing({
    labels: { stale_price: true, budget_status: 'within', pet_unknown: true,
      merged: { count: 2, merged_ids: ['T002', 'T003'], price_range: [7_000_000, 8_000_000] }, maybe_dup_of: ['T009'] },
  })} />);
  expect(screen.getByText('Giá có thể đã thay đổi')).toBeTruthy();
  expect(screen.queryByText('Trong ngân sách')).toBeNull();
  expect(screen.getByText('Đã gộp 2 tin trùng (7 triệu – 8 triệu)')).toBeTruthy();
  expect(screen.getByText('Có thể trùng với T009')).toBeTruthy();
  expect(screen.getByText('Chưa rõ chính sách thú cưng — nên hỏi chủ nhà')).toBeTruthy();
});

test('a position the user can refer to, and booking from the card', () => {
  const onBook = vi.fn();
  render(<ListingCard listing={listing()} position={2} onBook={onBook} />);
  expect(screen.getByText('Căn 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Đặt lịch xem/ }));
  expect(onBook).toHaveBeenCalled();
});

test.each([
  ['none', 'Không nhận'], ['cat_ok', 'Nhận mèo'], ['dog_ok', 'Nhận chó'], ['all_ok', 'Nhận chó và mèo'], ['unknown', 'Chưa rõ'],
] as const)('pet policy %s is always stated', (pet_policy, shown) => {
  render(<ListingCard listing={listing({ pet_policy })} />);
  expect(fact('Thú cưng')).toBe(shown);
});

test('facts the listing does not have are left out, not shown empty', () => {
  render(<ListingCard listing={listing()} />);
  expect(screen.queryByText('Quãng đường')).toBeNull();
  expect(screen.queryByText(/Tiện ích/)).toBeNull();
});

test('a stale price says when it was last updated; a recent one does not', () => {
  const labels = { ...listing().labels, stale_price: true };
  const { rerender } = render(<ListingCard listing={listing({ labels })} />);
  expect(screen.getByText('Cập nhật 01/01/2026')).toBeTruthy();
  rerender(<ListingCard listing={listing()} />);
  expect(screen.queryByText(/Cập nhật/)).toBeNull();
});

test('the description stays closed until asked for', () => {
  render(<ListingCard listing={listing({ description: 'Nhà yên tĩnh' })} />);
  expect(screen.queryByText('Nhà yên tĩnh')).toBeNull();
  const toggle = screen.getByRole('button', { name: /Mô tả/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(screen.getByText('Nhà yên tĩnh')).toBeTruthy();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
});
