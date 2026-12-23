import type { ConfirmationCard, ListingView } from '@gofind/shared/contracts';

export function listing(over: Partial<ListingView> = {}): ListingView {
  return {
    id: 'T001', title: 'Căn thử nghiệm', area: 'Khu A', address_hint: 'Hẻm 1', lat: 1, lng: 2, price_vnd: 7_500_000,
    price_updated_at: '2026-01-01', bedrooms: 3, size_m2: 55, pet_policy: 'unknown', description: 'Mô tả',
    contact: { owner_id: 'O1', name: 'Chủ Thử', phone: '090****567', phone_masked: true },
    viewing_slots: [], posted_at: '2026-01-01', status: 'active', feat: [],
    labels: { stale_price: false, budget_status: 'within', pet_unknown: false, merged: null, maybe_dup_of: [] },
    ...over,
  };
}

export const SLOT_A = '2026-01-10T09:00:00+07:00';
export const SLOT_B = '2026-01-10T15:00:00+07:00';

export function bookingCard(over: Partial<ConfirmationCard> = {}): ConfirmationCard {
  return {
    id: 'CF-book', action: 'book_viewing', params: { listing_id: 'T001', slot: SLOT_A }, token: 'tok-book-1',
    editable: ['slot', 'note'], expires_at: '2026-01-09T10:00:00Z', status: 'pending', options: { slots: [SLOT_A, SLOT_B] },
    ...over,
  };
}

export function messageCard(over: Partial<ConfirmationCard> = {}): ConfirmationCard {
  return {
    id: 'CF-msg', action: 'send_message',
    params: { listing_id: 'T001', text_template: 'Hẹn {{slot}}', text: 'Hẹn T7 10/01 09:00', slot: SLOT_A },
    token: 'tok-msg-1', editable: ['text'], expires_at: '2026-01-09T10:00:00Z', status: 'pending', linked_to: 'CF-book', ...over,
  };
}
