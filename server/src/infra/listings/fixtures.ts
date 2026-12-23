import type { Listing, Place } from '@gofind/shared/contracts';

/** Fake test data only. */
export const L: Listing = {
  id: 'L001', title: '2PN LH (+84) 901-234-567', area: 'Bình Thạnh', address_hint: 'gọi 0912.345.678',
  lat: 10.8012, lng: 106.7003, price_vnd: 11500000, price_updated_at: '2026-11-20', bedrooms: 2, size_m2: 62,
  pet_policy: 'cat_ok', description: 'Chính chủ, gọi 090 123 4567. Có ban công, thang máy.',
  contact: { owner_id: 'U045', name: 'Anh Minh', phone: '0901234567' },
  viewing_slots: ['2026-12-19T09:00:00+07:00'], posted_at: '2026-11-18T08:30:00+07:00', status: 'active',
};
export const P01: Place = { id: 'P01', name: 'Chợ Bến Thành', aliases: ['quận 1', 'q1'], lat: 10.7725, lng: 106.698 };
