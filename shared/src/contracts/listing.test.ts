import { ListingSchema, PlaceSchema } from './index';

export const specListing = {
  id: 'L001', title: 'Căn hộ 2PN gần chợ Bà Chiểu', area: 'Bình Thạnh', address_hint: 'Gần chợ Bà Chiểu',
  lat: 10.8012, lng: 106.7003, price_vnd: 11500000, price_updated_at: '2026-11-20', bedrooms: 2, size_m2: 62,
  pet_policy: 'cat_ok', description: 'x', contact: { owner_id: 'U045', name: 'Anh Minh', phone: '0901234567' },
  viewing_slots: ['2026-12-19T09:00:00+07:00'], posted_at: '2026-11-18T08:30:00+07:00', status: 'active',
};

test('listing schema accepts the spec example', () => expect(ListingSchema.parse(specListing).id).toBe('L001'));
test('listing schema rejects unknown pet_policy', () =>
  expect(ListingSchema.safeParse({ ...specListing, pet_policy: 'fish' }).success).toBe(false));
test('listing schema rejects missing contact', () => {
  const { contact: _c, ...rest } = specListing;
  expect(ListingSchema.safeParse(rest).success).toBe(false);
});
test('place schema accepts the spec example', () =>
  expect(PlaceSchema.parse({ id: 'P01', name: 'Chợ Bến Thành', aliases: ['quận 1', 'q1', 'trung tâm'], lat: 10.7725, lng: 106.698 }).aliases).toHaveLength(3));
