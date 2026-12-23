// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { listing } from '../test/fixtures';
import { ListingCard } from './ListingCard';

test('shows price, rooms, size, distance and the phone exactly as sent', () => {
  render(<ListingCard listing={listing({ distance: { km: 2.4, minutes: 7, place_id: 'P1' } })} />);
  expect(screen.getByText('7,5 triệu/tháng')).toBeTruthy();
  expect(screen.getByText(/3 PN · 55 m²/)).toBeTruthy();
  expect(screen.getByText(/≈ 2,4 km \(ước tính\)/)).toBeTruthy();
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
