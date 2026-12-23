import type { Brief, BriefCriterion, BriefKey } from '@gofind/shared/contracts';
import { detectAmbiguities, REQUIRED_FOR_BOOK, REQUIRED_FOR_SEARCH, type Ambiguity } from './detect';
import { pickQuestion, type OptionSource } from './pick';

const AT = '2026-12-17T03:00:00.000Z';
const crit = (key: BriefKey, value: unknown, extra: Partial<BriefCriterion> = {}): BriefCriterion =>
  ({ key, value, status: 'confirmed', source: 'user_message', confirmed_at: AT, updated_at: AT, ...extra });

const conflictedMissingBedrooms: Brief = {
  areas: crit('areas', ['Bình Thạnh']),
  budget_max_vnd: crit('budget_max_vnd', 12e6, { pending_conflict: { value: 15e6, raw: '15 triệu', at: AT } }),
};
const src: OptionSource = {
  brief: conflictedMissingBedrooms,
  areasWithListings: ['Bình Thạnh', 'Phú Nhuận', 'Quận 3'],
  priceQuantiles: [8e6, 10_500_000, 12e6],
  bedroomValues: [2, 1, 3, 2],
  slots: [],
  lastResults: ['A1', 'A2', 'A3'],
};
const ambs = detectAmbiguities({
  brief: conflictedMissingBedrooms, required: REQUIRED_FOR_SEARCH, unresolvedRefs: ['căn thứ 5'], lastResultsCount: 3,
  vague: [{ key: 'viewing_date', raw: 'cuối tuần' }], intentUnknown: true,
});

// --- plan cases ---
test('priority: conflict > missing > unclear ref > vague intent > vague value', () => {
  expect(ambs.map((a) => a.kind)).toEqual(['conflict', 'missing_required', 'unclear_reference', 'vague_intent', 'vague_value']);
});
test('only one question, conflict shows both values', () => {
  const q = pickQuestion(ambs, src)!;
  expect(q.text).toBe('Trước đó bạn chốt ngân sách tối đa 12 triệu, giờ là 15 triệu. Dùng mức nào?');
  expect(q.options.map((o) => o.label)).toEqual(['12 triệu', '15 triệu']);
});
test('missing time offers real free slots', () => {
  const q = pickQuestion([{ kind: 'missing_required', key: 'viewing_time' }], { ...src, slots: ['2026-12-19T09:00:00+07:00', '2026-12-19T15:00:00+07:00'] })!;
  expect(q.options.map((o) => o.label)).toEqual(['T7 19/12 09:00', 'T7 19/12 15:00']);
});
test('missing areas offers areas that actually have listings', () => {
  const q = pickQuestion([{ kind: 'missing_required', key: 'areas' }], { ...src, areasWithListings: ['Bình Thạnh', 'Quận 3'] })!;
  expect(q.options.map((o) => o.value)).toEqual(['Bình Thạnh', 'Quận 3']);
});
test('among missing, ask the one that prunes most', () => {
  const q = pickQuestion([{ kind: 'missing_required', key: 'bedrooms' }, { kind: 'missing_required', key: 'areas' }], { ...src, prune: (k) => (k === 'areas' ? 15 : 4) })!;
  expect(q.key).toBe('areas');
});
test('nothing ambiguous → null', () => expect(pickQuestion([], src)).toBeNull());

// --- edge cases ---
test('conflict question: id, options map to resolveConflict choices', () => {
  const q = pickQuestion(ambs, src)!;
  expect(q).toMatchObject({ id: 'conflict:budget_max_vnd', kind: 'conflict', key: 'budget_max_vnd' });
  expect(q.options.map((o) => o.value)).toEqual(['old', 'new']);
});
test('conflict on a non-budget key shows both values with the generic template', () => {
  const brief: Brief = { bedrooms: crit('bedrooms', 2, { pending_conflict: { value: 3, at: AT } }) };
  const q = pickQuestion(detectAmbiguities({ brief, required: [], unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false }), { ...src, brief })!;
  expect(q.text).toBe('Trước đó bạn chốt số phòng ngủ là 2 phòng ngủ, giờ là 3 phòng ngủ. Dùng giá trị nào?');
  expect(q.options).toEqual([{ label: '2 phòng ngủ', value: 'old' }, { label: '3 phòng ngủ', value: 'new' }]);
});
test('vague first message on an empty brief → exactly one question, about areas', () => {
  const as = detectAmbiguities({ brief: {}, required: REQUIRED_FOR_SEARCH, unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false });
  expect(as).toEqual([
    { kind: 'missing_required', key: 'areas' }, { kind: 'missing_required', key: 'budget_max_vnd' }, { kind: 'missing_required', key: 'bedrooms' },
  ]);
  const q = pickQuestion(as, { ...src, brief: {} })!;
  expect(q).toMatchObject({ id: 'missing_required:areas', key: 'areas', text: 'Bạn muốn thuê ở khu vực nào?' });
});
test('areas is satisfied by a landmark; status missing or empty value counts as missing', () => {
  const brief: Brief = {
    landmark: crit('landmark', 'P01', { status: 'inferred' }),
    budget_max_vnd: crit('budget_max_vnd', null, { status: 'missing' }),
    bedrooms: crit('bedrooms', 2),
  };
  const as = detectAmbiguities({ brief, required: REQUIRED_FOR_SEARCH, unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false });
  expect(as).toEqual([{ kind: 'missing_required', key: 'budget_max_vnd' }]);
  const empty = detectAmbiguities({ brief: { areas: crit('areas', []) }, required: ['areas'], unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false });
  expect(empty).toEqual([{ kind: 'missing_required', key: 'areas' }]);
});
test('a conflicted criterion is not missing (confirmed value still used)', () => {
  const as = detectAmbiguities({ brief: conflictedMissingBedrooms, required: ['budget_max_vnd'], unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false });
  expect(as).toEqual([{ kind: 'conflict', key: 'budget_max_vnd' }]);
});
test('book requires date and time', () => expect(REQUIRED_FOR_BOOK).toEqual(['viewing_date', 'viewing_time']));
test('missing budget offers quantiles via formatVnd, deduped ascending', () => {
  const q = pickQuestion([{ kind: 'missing_required', key: 'budget_max_vnd' }], { ...src, priceQuantiles: [12e6, 8e6, 8e6] })!;
  expect(q.text).toBe('Ngân sách tối đa của bạn khoảng bao nhiêu?');
  expect(q.options).toEqual([{ label: '8 triệu', value: '8000000' }, { label: '12 triệu', value: '12000000' }]);
});
test('missing bedrooms offers distinct values ascending', () => {
  const q = pickQuestion([{ kind: 'missing_required', key: 'bedrooms' }], src)!;
  expect(q.options).toEqual([{ label: '1 phòng ngủ', value: '1' }, { label: '2 phòng ngủ', value: '2' }, { label: '3 phòng ngủ', value: '3' }]);
});
test('missing time text and values; no slots → no fake options', () => {
  const slots = ['2026-12-19T09:00:00+07:00'];
  const q = pickQuestion([{ kind: 'missing_required', key: 'viewing_time' }], { ...src, slots })!;
  expect(q.text).toBe('Bạn muốn xem nhà lúc mấy giờ? Các khung còn trống:');
  expect(q.options[0].value).toBe(slots[0]);
  const none = pickQuestion([{ kind: 'missing_required', key: 'viewing_time' }], src)!;
  expect(none.options).toEqual([]);
  expect(none.text).toBe('Bạn muốn xem nhà vào ngày giờ nào?');
});
test('missing date offers the distinct dates of free slots', () => {
  const slots = ['2026-12-20T10:00:00+07:00', '2026-12-19T09:00:00+07:00', '2026-12-19T15:00:00+07:00'];
  const q = pickQuestion([{ kind: 'missing_required', key: 'viewing_date' }], { ...src, slots })!;
  expect(q.options).toEqual([{ label: 'T7 19/12', value: '2026-12-19' }, { label: 'CN 20/12', value: '2026-12-20' }]);
});
test('unclear reference lists the current results; none yet → offer to search', () => {
  const q = pickQuestion([{ kind: 'unclear_reference', raw: 'căn thứ 5' }], src)!;
  expect(q.text).toBe('Danh sách hiện có 3 căn — bạn muốn chọn căn nào?');
  expect(q.options).toEqual([{ label: 'Căn 1 (A1)', value: 'A1' }, { label: 'Căn 2 (A2)', value: 'A2' }, { label: 'Căn 3 (A3)', value: 'A3' }]);
  expect(q.id).toBe('unclear_reference:');
  const empty = pickQuestion([{ kind: 'unclear_reference', raw: 'căn thứ 2' }], { ...src, lastResults: [] })!;
  expect(empty.options).toEqual([{ label: 'Tìm ngay', value: 'search' }]);
});
test('vague weekend: concrete dates when given, else T7/CN', () => {
  const a: Ambiguity[] = [{ kind: 'vague_value', key: 'viewing_date', raw: 'cuối tuần' }];
  const q = pickQuestion(a, { ...src, dates: ['2026-12-19', '2026-12-20'] })!;
  expect(q.text).toBe('Bạn muốn xem vào thứ 7 hay chủ nhật?');
  expect(q.options).toEqual([{ label: 'T7 19/12', value: '2026-12-19' }, { label: 'CN 20/12', value: '2026-12-20' }]);
  expect(pickQuestion(a, src)!.options.map((o) => o.label)).toEqual(['Thứ 7', 'Chủ nhật']);
});
test('vague budget quotes the raw phrase and offers quantiles', () => {
  const q = pickQuestion([{ kind: 'vague_value', key: 'budget_max_vnd', raw: 'khoảng 10 củ' }], src)!;
  expect(q.text).toBe('Bạn nói "khoảng 10 củ" — ngân sách tối đa cụ thể là bao nhiêu?');
  expect(q.options.map((o) => o.label)).toEqual(['8 triệu', '10,5 triệu', '12 triệu']);
});
test('vague intent offers next actions', () => {
  const q = pickQuestion([{ kind: 'vague_intent' }], src)!;
  expect(q.options.map((o) => o.value)).toEqual(['search', 'compare', 'book', 'draft_message']);
});
test('stale criterion → lowest-priority reconfirm question with "Vẫn đúng"', () => {
  const brief: Brief = { budget_max_vnd: crit('budget_max_vnd', 12e6, { status: 'stale', confirmed_at: '2026-11-20T03:00:00.000Z' }), bedrooms: crit('bedrooms', 2) };
  const as = detectAmbiguities({ brief, required: REQUIRED_FOR_SEARCH, unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false });
  expect(as).toEqual([{ kind: 'missing_required', key: 'areas' }, { kind: 'stale_criterion', key: 'budget_max_vnd' }]);
  const q = pickQuestion([{ kind: 'stale_criterion', key: 'budget_max_vnd' }], { ...src, brief })!;
  expect(q.text).toBe('Tiêu chí "Ngân sách tối đa: 12 triệu" bạn chốt từ 20/11/2026 — vẫn đúng chứ?');
  expect(q.options).toEqual([{ label: 'Vẫn đúng', value: 'confirm' }, { label: 'Bỏ tiêu chí này', value: 'remove' }]);
});
test('one-question cap: whatever the mix, one question with a single "?"', () => {
  const kinds: Ambiguity[] = [
    ...ambs, { kind: 'missing_required', key: 'viewing_time' }, { kind: 'stale_criterion', key: 'budget_max_vnd' },
    { kind: 'vague_value', key: 'viewing_date', raw: 'hôm nào đó?' }, { kind: 'vague_value', key: 'pet', raw: 'có thể?' },
  ];
  for (let i = 0; i < kinds.length; i++) {
    const q = pickQuestion(kinds.slice(i), src)!;
    expect(q).not.toBeNull();
    expect([q.id, (q.text.match(/\?/g) ?? []).length]).toEqual([q.id, 1]);
  }
});
test('prune ties keep detection order', () => {
  const q = pickQuestion([{ kind: 'missing_required', key: 'bedrooms' }, { kind: 'missing_required', key: 'areas' }], { ...src, prune: () => 3 })!;
  expect(q.key).toBe('bedrooms');
});

test('several conflicts in one message become ONE combined question (keep old / use new for all)', () => {
  const brief: Brief = {
    areas: crit('areas', ['Bình Thạnh'], { pending_conflict: { value: ['Gò Vấp'], raw: 'Gò Vấp', at: AT } }),
    budget_max_vnd: crit('budget_max_vnd', 12e6, { pending_conflict: { value: 10e6, raw: 'dưới 10 triệu', at: AT } }),
  };
  const a = detectAmbiguities({ brief, required: REQUIRED_FOR_SEARCH, unresolvedRefs: [], lastResultsCount: 0, vague: [], intentUnknown: false });
  const q = pickQuestion(a, { ...src, brief })!;
  expect(q).toMatchObject({ id: 'conflict:*', kind: 'conflict' }); expect(q.key).toBeUndefined();
  expect(q.text).toContain('Bình Thạnh'); expect(q.text).toContain('Gò Vấp'); expect(q.text).toContain('12 triệu'); expect(q.text).toContain('10 triệu');
  expect(q.text.split('?')).toHaveLength(2);
  expect(q.options.map((o) => o.value)).toEqual(['old', 'new']);
});

test('a vague value that cannot be offered as options is not asked; the next ambiguity is', () => {
  expect(pickQuestion([{ kind: 'vague_value', key: 'feat', raw: 'có ban công không' }], src)).toBeNull();
  const q = pickQuestion([{ kind: 'vague_value', key: 'feat', raw: 'có ban công không' }, { kind: 'vague_value', key: 'viewing_date', raw: 'cuối tuần' }], src)!;
  expect(q.id).toBe('vague_value:viewing_date');
  expect(pickQuestion([{ kind: 'vague_value', key: 'pet', raw: 'bé cưng' }], src)!.options.map((o) => o.value)).toEqual(['cat', 'dog', 'none']);
  expect(pickQuestion([{ kind: 'vague_value', key: 'bedrooms', raw: 'vài phòng' }], src)!.options.length).toBeGreaterThan(0);
});
