import { firstUnmet, NEEDS, type Facts } from './preconditions';

const ALL: Facts = { list: 3, listing: true, available: true, booked: false };
test('each request names the first thing it still depends on', () => {
  expect(firstUnmet('book', { ...ALL, list: 0, listing: false })).toBe('list');
  expect(firstUnmet('book', { ...ALL, listing: false })).toBe('listing');
  expect(firstUnmet('book', { ...ALL, available: false, booked: true })).toBe('available');
  expect(firstUnmet('book', { ...ALL, booked: true })).toBe('not_booked');
  expect(firstUnmet('book', ALL)).toBeNull();
  expect(firstUnmet('draft_message', { ...ALL, booked: true })).toBeNull(); // a message does not depend on a viewing
  expect(firstUnmet('compare', { ...ALL, list: 1 })).toBe('two_listings'); expect(firstUnmet('distance', { ...ALL, listing: false })).toBeNull();
});
test('a listing named by its id needs no list; a fact not known yet is not judged', () => {
  expect(firstUnmet('book', { list: 0, listing: true })).toBeNull(); expect(firstUnmet('ask_listing_info', { list: 0, listing: true })).toBeNull();
  expect(firstUnmet('compare', { list: 0, listing: true })).toBe('list');
});
test('search and small talk depend on nothing', () => { expect(Object.keys(NEEDS).sort()).toEqual(['ask_listing_info', 'book', 'compare', 'distance', 'draft_message']); });
