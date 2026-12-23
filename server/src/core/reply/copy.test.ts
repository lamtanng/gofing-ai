import { BRIEF_KEYS } from '@gofind/shared/contracts';
import { COPY, CRITERION_LABEL, fill } from './copy';

test('plan copy is verbatim', () => {
  expect(COPY).toMatchObject({
    conflict_budget: 'Trước đó bạn chốt ngân sách tối đa {old}, giờ là {new}. Dùng mức nào?',
    missing_areas: 'Bạn muốn thuê ở khu vực nào?',
    missing_budget: 'Ngân sách tối đa của bạn khoảng bao nhiêu?',
    missing_bedrooms: 'Bạn cần mấy phòng ngủ?',
    missing_time: 'Bạn muốn xem nhà lúc mấy giờ? Các khung còn trống:',
    unclear_ref: 'Danh sách hiện có {n} căn — bạn muốn chọn căn nào?',
    vague_weekend: 'Bạn muốn xem vào thứ 7 hay chủ nhật?',
    stale_confirm: 'Tiêu chí "{label}" bạn chốt từ {date} — vẫn đúng chứ?',
    label_stale_price: 'Giá có thể đã thay đổi',
    label_maybe_dup: 'Có thể trùng với {id}',
    label_merged: 'Đã gộp {n} tin trùng',
    label_pet_unknown: 'Chưa rõ chính sách thú cưng — nên hỏi chủ nhà',
    distance: '≈ {km} km (ước tính)',
    no_place: 'Chưa có dữ liệu địa điểm "{raw}" nên chưa tính được quãng đường.',
    assumption_prefix: 'Giả định:',
    llm_degraded: 'Không gọi được model, đang dùng chế độ rút gọn.',
  });
});
test('fill replaces every placeholder, leaves unknown ones', () => {
  expect(fill(COPY.conflict_budget, { old: '12 triệu', new: '15 triệu' })).toBe('Trước đó bạn chốt ngân sách tối đa 12 triệu, giờ là 15 triệu. Dùng mức nào?');
  expect(fill(COPY.distance, { km: 2.4 })).toBe('≈ 2.4 km (ước tính)');
  expect(fill('{a} {b} {a}', { a: 'x' })).toBe('x {b} x');
});
test('every template asks at most one question', () => {
  for (const [k, t] of Object.entries(COPY)) expect([k, (t.match(/\?/g) ?? []).length <= 1]).toEqual([k, true]);
});
test('no copy claims a price is within budget', () => {
  for (const t of Object.values(COPY)) expect(t.toLowerCase()).not.toContain('trong ngân sách');
});
test('every brief key has a Vietnamese label', () => {
  for (const k of BRIEF_KEYS) expect(CRITERION_LABEL[k]).toMatch(/\S/);
});
