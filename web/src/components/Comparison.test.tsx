// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { Comparison } from './Comparison';

test('renders the text and one row per listing, distance only when known', () => {
  render(<Comparison text="So sánh thử" table={[{ id: 'T1', km: 3.1, price_vnd: 9_000_000 }, { id: 'T2', price_vnd: 8_000_000 }]} />);
  expect(screen.getByText('So sánh thử')).toBeTruthy();
  expect(screen.getAllByRole('row').map((r) => r.textContent)).toEqual(['TinGiáQuãng đường', 'T19 triệu≈ 3,1 km (ước tính)', 'T28 triệu—']);
});
