import type { NluOutput, Place } from '@gofind/shared/contracts';
import { reconcile, type ReconcileContext } from './reconcile';

const P: Place[] = [{ id: 'P01', name: 'Chợ Bến Thành', aliases: ['quận 1'], lat: 10.77, lng: 106.69 }];
const CTX = { lastResults: ['A1', 'B2', 'C3'], listingIds: ['A1', 'B2', 'C3', 'D4'], places: P, booking: false };
const nlu = (o: Partial<NluOutput> = {}): NluOutput => ({ intent: 'unknown', goals: [], patch: [], refs: [], places_raw: [], vague: [], ...o });
const rec = (text: string, o: Partial<NluOutput> = {}, ctx: Partial<ReconcileContext> = {}) => reconcile(nlu(o), text, { ...CTX, ...ctx });
const item = (r: ReturnType<typeof rec>, key: string) => r.nlu.patch.find((p) => p.key === key);
const date = (raw: string, mode: 'explicit' | 'inferred' = 'explicit') => ({ key: 'viewing_date' as const, raw, mode });

test('the listing number is read from the message, whatever index the model gave', () => {
  const r = rec('thôi đặt lịch xem trước đi, căn 1, thứ 7', { intent: 'book', goals: ['book:ref:2', 'draft_message:best'], refs: [{ raw: 'căn 1', index: 1 }] });
  expect(r.nlu.refs).toEqual([{ raw: 'căn 1', index: 0 }]); expect(r.nlu.goals).toEqual(['book:ref:1', 'draft_message:ref:1']);
  expect(rec('căn đó thì sao', { refs: [{ raw: 'căn đó' }] }).nlu.refs).toEqual([{ raw: 'căn đó' }]); // nothing to read: the model's stays
});
test('a listing named by its id is the target, on the list or not', () => {
  expect(rec('thôi lấy căn b2 đi', { refs: [{ raw: 'căn b2', index: 0 }] })).toMatchObject({ named: 'B2', nlu: { refs: [] } });
  const r = rec('đặt lịch xem căn D4 thứ 7', { intent: 'book', goals: ['search', 'book:best'], refs: [{ raw: 'căn D4' }] });
  expect(r.named).toBe('D4'); expect(r.nlu.goals).toEqual(['search', 'book:id:D4']); expect(r.nlu.refs).toEqual([]);
});
test('a bare number or word is never taken as a listing id', () => {
  expect(rec('tìm nhà 2 phòng ngủ', {}, { listingIds: ['2', 'nha'] }).named).toBeUndefined();
});
test('a viewing day said in a booking message is explicit, even when the model missed it or called it vague', () => {
  expect(item(rec('đặt lịch căn 1 thứ 7 luôn đi', { intent: 'book' }), 'viewing_date')).toEqual(date('thứ 7'));
  expect(item(rec('à đổi sang chủ nhật nha', { patch: [date('chủ nhật', 'inferred')] }), 'viewing_date')).toEqual(date('chủ nhật'));
  const r = rec('đặt lịch chủ nhật này', { intent: 'book', vague: [{ key: 'viewing_date', raw: 'chủ nhật này' }] });
  expect(item(r, 'viewing_date')).toEqual(date('chủ nhật này')); expect(r.nlu.vague).toEqual([]);
  expect(item(rec('chủ nhật đi', {}, { booking: true }), 'viewing_date')).toEqual(date('chủ nhật'));
  expect(item(rec('cho em xem nhà thứ 7 nha', { intent: 'search' }), 'viewing_date')).toEqual(date('thứ 7'));
});
test('the model date is kept when it is a firm one of its own', () => {
  const r = rec('không phải thứ 7 mà là chủ nhật, đặt lịch đi', { intent: 'book', patch: [date('chủ nhật', 'inferred')] });
  expect(item(r, 'viewing_date')).toEqual(date('chủ nhật'));
});
test('a day in a message that is not about viewing is left alone', () => {
  expect(item(rec('thứ 7 này mình mới lãnh lương', { intent: 'smalltalk' }), 'viewing_date')).toBeUndefined();
  expect(item(rec('hôm nay trời đẹp ghê', { intent: 'smalltalk' }), 'viewing_date')).toBeUndefined();
});
test('"cuối tuần" stays a question, and a stated hour is added', () => {
  const r = rec('đặt lịch cuối tuần này', { intent: 'book', vague: [{ key: 'viewing_date', raw: 'cuối tuần này' }] });
  expect(item(r, 'viewing_date')).toBeUndefined(); expect(r.nlu.vague).toHaveLength(1);
  expect(item(rec('đặt lịch căn 1 10h sáng thứ 7', { intent: 'book' }), 'viewing_time')).toMatchObject({ raw: '10h sáng', mode: 'explicit' });
});
test('a value the user states in their own words is explicit, even when the model called it inferred', () => {
  const inferred = (key: any, raw: string) => ({ patch: [{ key, raw, mode: 'inferred' as const }] });
  expect(item(rec('giá 13 triệu cũng được', inferred('budget_max_vnd', '13 triệu')), 'budget_max_vnd')?.mode).toBe('explicit');
  expect(item(rec('hay ở Gò Vấp', inferred('areas', 'Gò Vấp')), 'areas')?.mode).toBe('explicit');
  expect(item(rec('3 phòng ngủ cũng ổn', inferred('bedrooms', '3 phòng ngủ')), 'bedrooms')?.mode).toBe('explicit');
  // a number the message does not say is no criterion at all; a conclusion from the user's words stays one
  expect(item(rec('đắt quá', inferred('budget_max_vnd', '10 triệu')), 'budget_max_vnd')).toBeUndefined();
  expect(item(rec('nhà có 2 người lớn và 1 bé', inferred('bedrooms', '2 người lớn và 1 bé')), 'bedrooms')?.mode).toBe('inferred');
});
test('a shortlist size is kept only when the message states it', () => {
  expect(rec('thôi lấy Bình Thạnh đi', { goals: ['search', 'rank:1'] }).nlu.goals).toEqual(['search']);
  expect(rec('chọn 3 căn tốt nhất', { goals: ['search', 'rank:3'] }).nlu.goals).toEqual(['search', 'rank:3']);
  expect(rec('lọc giúp 2 căn ổn nhất', { goals: ['search', 'rank:5'] }).nlu.goals).toEqual(['search']);
});
test('a place the message does not name as one is dropped', () => {
  expect(rec('căn nào gần nhất', { places_raw: ['gần nhất'] }).nlu.places_raw).toEqual([]);
  expect(rec('tìm căn gần trường Marie Curie', { places_raw: ['trường Marie Curie'] }).nlu.places_raw).toEqual(['trường Marie Curie']);
  expect(rec('so sánh quãng đường', { places_raw: ['quận 1'] }).nlu.places_raw).toEqual(['quận 1']);
});
test('excluded districts: read from the words; the model may only add ones the message names', () => {
  const r = rec('ở đâu cũng được trừ Quận 7 với Thủ Đức', { patch: [{ key: 'areas', raw: 'Quận 7 với Thủ Đức', mode: 'explicit' }] });
  expect(r.nlu.exclude_areas).toEqual(['Quận 7', 'Thủ Đức']);
  expect(rec('Gò Vấp thì thôi nha', { exclude_areas: ['Gò Vấp', 'Quận 9'] }).nlu.exclude_areas).toEqual(['Gò Vấp']);
});
test('asking what is new is a new-listings request, not a search', () => {
  const r = rec('hôm nay có gì mới cho mình không', { intent: 'search', goals: ['search'], patch: [date('hôm nay')] });
  expect(r.nlu).toMatchObject({ intent: 'new_listings', goals: [], patch: [] });
  const withArea = rec('Bình Thạnh có căn nào mới không', { intent: 'search', goals: ['search'], patch: [{ key: 'areas', raw: 'Bình Thạnh', mode: 'explicit' }] });
  expect(withArea.nlu.intent).toBe('search');
});
test('a booking asked for in plain words has a book goal, aimed at the listing the message names', () => {
  expect(rec('đặt lịch căn 2 thứ 7 nha', { intent: 'edit_brief' }).nlu.goals).toEqual(['book:ref:2']);
  expect(rec('tìm nhà Gò Vấp rồi đặt lịch xem luôn', { intent: 'search', goals: ['search'] }).nlu.goals).toEqual(['search', 'book:best']);
  expect(rec('đặt lịch căn đó', { intent: 'book', goals: ['book:ref'], refs: [{ raw: 'căn đó' }] }).nlu.goals).toEqual(['book:ref']);
  for (const s of ['huỷ đặt lịch giúp mình', 'mình đã đặt lịch căn nào rồi', 'đừng đặt lịch vội']) expect(rec(s).nlu.goals).toEqual([]);
  expect(rec('đặt lịch xem nhà có mất phí không', { intent: 'smalltalk' }).nlu.goals).toEqual([]);
});

test('a place the model reads from the message is kept whatever word leads to it', () => {
  const text = '3 căn này thì căn nào xa hơn từ ngã tư thủ đức á';
  expect(rec(text, { places_raw: ['ngã tư thủ đức'] }).nlu.places_raw).toEqual(['ngã tư thủ đức']);
  expect(rec(text, { patch: [{ key: 'landmark', raw: 'ngã tư thủ đức', mode: 'explicit' }] }).nlu.patch.map((p) => p.raw)).toEqual(['ngã tư thủ đức']);
  expect(rec('đi làm ở Landmark 81 thì căn nào tiện', { places_raw: ['Landmark 81'] }).nlu.places_raw).toEqual(['Landmark 81']);
});
test('comparison words and places the message never mentions are not places', () => {
  for (const [text, raw] of [['căn nào xa hơn', 'xa hơn'], ['căn nào gần nhất vậy', 'gần nhất'], ['khoảng cách bao xa', 'bao xa'], ['so sánh 3 căn này', 'Đầm Sen']]) {
    expect(rec(text, { places_raw: [raw] }).nlu.places_raw).toEqual([]);
  }
});
test('a district the same message gives as the area to live in is not a landmark', () => {
  const r = rec('tìm nhà ở thủ đức', { patch: [{ key: 'areas', raw: 'thủ đức', mode: 'explicit' }], places_raw: ['thủ đức'] });
  expect(r.nlu.places_raw).toEqual([]);
  expect(rec('3 căn kia thì căn nào gần thủ đức hơn', { places_raw: ['thủ đức'] }).nlu.places_raw).toEqual(['thủ đức']);
});
test('a listing named by its owner is looked up in the list on screen, whatever index the model guessed', () => {
  const owners = [{ id: 'A1', name: 'Chị Lan' }, { id: 'B2', name: 'Anh Tuấn (môi giới)' }, { id: 'C3', name: 'Chị Ngọc' }];
  const by = (text: string, list = owners) => rec(text, { intent: 'book', goals: ['book:ref'], refs: [{ raw: 'căn của chị', index: 0 }] }, { owners: list } as any);
  expect(by('đặt lịch căn của chị Ngọc đi').named).toBe('C3'); expect(by('dat lich can cua anh tuan').named).toBe('B2');
  expect(by('căn của chị Ngọc', [...owners, { id: 'D4', name: 'Chị Ngọc' }]).named).toBeUndefined(); // two owners share the name: not decided here
});
test('a reference the model gives must be words of the message that are not the viewing day or time', () => {
  const when = [{ key: 'viewing_date' as const, raw: 'T7 tuần này', mode: 'explicit' as const }, { key: 'viewing_time' as const, raw: '18h', mode: 'explicit' as const }];
  for (const raw of ['T7 tuần này 18h', 'tôi', '18h']) expect(rec('vào T7 tuần này 18h đc k', { intent: 'book', goals: ['book:ref'], refs: [{ raw, index: 0 }], patch: when }).nlu.refs).toEqual([]);
  expect(rec('lấy căn ở giữa nha', { intent: 'select', refs: [{ raw: 'căn ở giữa', by: 'order', index: 1 }] }).nlu.refs).toEqual([{ raw: 'căn ở giữa', by: 'order', index: 1 }]);
});
test('asking whether the booking is done is not a request to book', () => {
  expect(rec('đặt lịch được chưa bạn', { intent: 'ask_status' }).nlu.goals).toEqual([]);
  expect(rec('đặt lịch xem căn 2 đi', { intent: 'unknown' }).nlu.goals).toEqual(['book:ref:2']);
});
test('words around an amount that the model left out ("khoảng", "trên") are read back from the message', () => {
  const b = (text: string, raw: string, key: any = 'budget_max_vnd') => item(rec(text, { intent: 'search', patch: [{ key, raw, mode: 'explicit' }] }), 'budget_max_vnd')?.raw;
  expect(b('căn 2 phòng khoảng 10 củ', '10 củ')).toBe('khoảng 10 củ'); expect(b('giá 8 đến 10 triệu', '10 triệu')).toBe('8 đến 10 triệu');
  expect(b('lương 40 triệu nên thuê tầm 12 triệu', '12 triệu')).toBe('12 triệu'); // another amount in the message is not this one
});

// ---- found by replaying Gemini's own readings (nlu-eval and journeys of 23/12/2026) ----
test('two listings named in one message are both kept: the model\'s second reference is not lost to the code\'s first', () => {
  const r = rec('căn 1 với căn 3 căn nào ngon hơn', { intent: 'compare', goals: ['compare'], refs: [{ raw: 'căn 1', index: 0 }, { raw: 'căn 3', index: 2 }] });
  expect(r.nlu.refs.map((x) => x.index)).toEqual([0, 2]);
  // the number in the model's words is read by code, whatever index the model gave
  expect(rec('so sánh căn 2 và căn 3', { intent: 'compare', goals: ['compare'], refs: [{ raw: 'căn 2', index: 2 }, { raw: 'căn 3', index: 3 }] }).nlu.refs.map((x) => x.index)).toEqual([1, 2]);
  // one listing said twice is one reference
  expect(rec('căn 1, ừ căn 1 đó', { refs: [{ raw: 'căn 1', index: 0 }, { raw: 'căn 1', index: 0 }] }).nlu.refs).toHaveLength(1);
});
test('a place the model words differently is kept when every word of it is in the message; an invented one is not', () => {
  const text = 'con mình học Bách Khoa, tính giúp căn nào gần trường';
  const r = rec(text, { intent: 'refine', goals: ['search', 'distance:trường Bách Khoa'], patch: [{ key: 'landmark', raw: 'trường Bách Khoa', mode: 'explicit' }], places_raw: ['trường Bách Khoa'] });
  expect(r.nlu.places_raw).toEqual(['trường Bách Khoa']); expect(item(r, 'landmark')?.raw).toBe('trường Bách Khoa');
  expect(rec(text, { places_raw: ['Đại học Bách Khoa Hà Nội'] }).nlu.places_raw).toEqual([]);
  expect(rec('căn nào gần trường', { places_raw: ['trường Bách Khoa'] }).nlu.places_raw).toEqual([]);
});

// ---- a status label on a question about free viewing slots ----
const WHEN = { booking: true, askingWhen: true, hasStatus: false };
test('a day or hour named while the app asks when to view is about the viewing, whatever label the model gave', () => {
  const r = rec('CN còn lịch k?', { intent: 'ask_status' }, WHEN);
  expect(r.nlu.intent).toBe('ask_slots'); expect(item(r, 'viewing_date')).toMatchObject({ raw: 'CN', mode: 'explicit' });
  expect(rec('9h sáng mai được không', { intent: 'ask_status' }, WHEN).nlu).toMatchObject({ intent: 'ask_slots' });
});
test('with no viewing booked or waiting there is no status to ask about: a day named is a viewing day', () => {
  expect(rec('thứ 3 có slot nào không', { intent: 'ask_status' }, { hasStatus: false }).nlu.intent).toBe('ask_slots');
});
test('a status question stays one: no day in it, or a day while a viewing is booked or waits', () => {
  expect(rec('xong chưa á', { intent: 'ask_status' }, WHEN).nlu.intent).toBe('ask_status');
  expect(rec('lịch chủ nhật xong chưa', { intent: 'ask_status' }, { booking: true, hasStatus: true }).nlu.intent).toBe('ask_status');
});
test('a question about free slots or about distance never adds a booking of its own', () => {
  expect(rec('CN đặt lịch được không', { intent: 'ask_slots' }).nlu.goals).toEqual([]);
  expect(rec('căn nào gần chỗ đặt lịch khám', { intent: 'ask_distance' }).nlu.goals).toEqual([]);
});

// ---- how a listing is pointed at: the model labels the way, code looks the listing up ----
const OWNERS = [{ id: 'A1', name: 'Anh Tài' }, { id: 'B2', name: 'Chị Lan (môi giới)' }, { id: 'C3', name: 'Chị Lan' }];
const own = (text: string, refs: NluOutput['refs'], o: Partial<NluOutput> = {}) => rec(text, { intent: 'select', refs, ...o }, { owners: OWNERS }).nlu;
test('"the one in view" never carries a position, whatever number the model wrote next to it', () => {
  expect(own('lấy căn này đi', [{ raw: 'căn này', by: 'current', index: 1 }]).refs).toEqual([{ raw: 'căn này', by: 'current' }]);
  expect(own('lấy căn này đi', [{ raw: 'căn này', index: 1 }]).refs).toEqual([{ raw: 'căn này' }]); // no label, no number in the words, no owner: nothing backs the position
});
test('a position counts when the model calls it an order or code reads a number in the words', () => {
  expect(own('lấy căn ở giữa nha', [{ raw: 'căn ở giữa', by: 'order', index: 1 }]).refs).toEqual([{ raw: 'căn ở giữa', by: 'order', index: 1 }]);
  expect(own('lấy căn 3 nha', [{ raw: 'căn 3', index: 0 }]).refs).toEqual([{ raw: 'căn 3', index: 2 }]);
});
test('a listing pointed at by its owner is looked up by name; the model does not count', () => {
  expect(own('căn 7.5 tr của a Tài có cho nuôi pet k', [{ raw: 'căn 7.5 tr của a Tài', by: 'owner', owner: 'Anh Tài', index: 2 }]).refs).toEqual([{ raw: 'căn 7.5 tr của a Tài', by: 'owner', index: 0 }]);
  expect(own('căn 7.5 tr của a Tài có cho nuôi pet k', [{ raw: 'căn của a Tài', by: 'owner', owner: 'Tài' }]).refs).toEqual([{ raw: 'căn của a Tài', by: 'owner', index: 0 }]); // the model's words are all in the message, not side by side
  expect(own('can cua a Tai co cho nuoi pet k', [{ raw: 'can cua a Tai', by: 'owner' }]).refs).toEqual([{ raw: 'can cua a Tai', by: 'owner', index: 0 }]); // typed without accents, no owner field
});
test('an owner with two listings shown gives both; an owner who is not on screen gives a reference nothing answers', () => {
  expect(own('bên chị Lan có chỗ để xe không', [{ raw: 'bên chị Lan', by: 'owner', owner: 'Chị Lan' }]).refs).toEqual([{ raw: 'bên chị Lan', by: 'owner', index: 1 }, { raw: 'bên chị Lan', by: 'owner', index: 2 }]);
  expect(own('căn của anh Bình thì sao', [{ raw: 'căn của anh Bình', by: 'owner', owner: 'Anh Bình', index: 0 }]).refs).toEqual([{ raw: 'căn của anh Bình', by: 'other' }]);
});
test('with no label and no number, the owner named in the words decides; with no owner either, no position is kept', () => {
  expect(own('lấy căn của a Tài á', [{ raw: 'căn của a Tài', index: 0 }]).refs).toEqual([{ raw: 'căn của a Tài', by: 'owner', index: 0 }]);
  expect(own('lấy căn của a Tài á', [{ raw: 'căn của a Tài', index: 1 }]).refs).toEqual([{ raw: 'căn của a Tài', by: 'owner', index: 0 }]); // miscounted: the name decides
  expect(own('lấy căn tại thủ đức á', [{ raw: 'căn tại thủ đức', index: 1 }]).refs).toEqual([{ raw: 'căn tại thủ đức' }]); // "tại" is not Tài
});
test('a question about every listing shown becomes the goal "list", unless the message also points at one', () => {
  const all = own('căn nào cho nuôi mèo', [{ raw: 'căn nào', by: 'all' }], { intent: 'ask_listing_info' });
  expect(all.refs).toEqual([]); expect(all.goals).toContain('list');
  const one = own('căn của a Tài có cho nuôi pet k', [{ raw: 'căn', by: 'all' }, { raw: 'căn của a Tài', by: 'owner', owner: 'Anh Tài' }], { intent: 'ask_listing_info', goals: ['list'] });
  expect(one.refs).toEqual([{ raw: 'căn của a Tài', by: 'owner', index: 0 }]); expect(one.goals).not.toContain('list');
});
test('a listing described by its price or features keeps no position and is not taken for the one in view', () => {
  expect(own('căn 7.5 tr có cho nuôi pet k', [{ raw: 'căn 7.5 tr', by: 'other', index: 0 }]).refs).toEqual([{ raw: 'căn 7.5 tr', by: 'other' }]);
});

// ---- a criterion is words of this message ----
test('a criterion the model copied from the brief or an earlier message is dropped: its words are not in this message', () => {
  const copied = [
    { key: 'areas' as const, raw: 'Quận 3', value: ['Quận 3'], mode: 'explicit' as const },
    { key: 'budget_max_vnd' as const, raw: '12tr', plain: '12 triệu', mode: 'explicit' as const },
    { key: 'bedrooms' as const, raw: '2 phòng ngủ', mode: 'inferred' as const },
  ];
  expect(rec('tìm lại lần nữa', { intent: 'search', goals: ['search'], patch: copied }).nlu.patch).toEqual([]);
  // a placeholder for something the message does not say is no criterion either
  const r = rec('đặt lịch xem căn A1 thứ 7 giúp mình', { intent: 'book', patch: [date('thứ 7'), { key: 'viewing_time', raw: '(không nêu)', mode: 'inferred' }] });
  expect(r.nlu.patch.map((p) => p.key)).toEqual(['viewing_date']);
});
test('a criterion whose words are in the message stays, in any order and whatever the accents; so does one without words', () => {
  const said = { key: 'bedrooms' as const, raw: '2 phòng ngủ', mode: 'explicit' as const };
  expect(rec('tim can 2 phong ngu', { patch: [said] }).nlu.patch).toEqual([said]);
  const family = { key: 'bedrooms' as const, raw: '2 vợ chồng 1 bé', mode: 'inferred' as const };
  expect(rec('nhà mình có 2 vợ chồng với 1 bé 3 tuổi', { patch: [family] }).nlu.patch).toEqual([family]);
  const bare = { key: 'pet' as const, raw: '', value: 'cat' as const, mode: 'explicit' as const };
  expect(rec('có nuôi mèo', { patch: [bare] }).nlu.patch).toEqual([bare]);
});
test('a criterion the model reworded is read from the message by code when code can read it', () => {
  const r = rec('tìm nhà q3 nha', { intent: 'search', patch: [{ key: 'areas', raw: 'Quận Ba', value: ['Quận 3'], mode: 'explicit' }] });
  expect(r.nlu.patch).toEqual([{ key: 'areas', raw: 'Quận 3', mode: 'explicit' }]);
});

// ---- the model quotes the message with a typo put right ----
test('words the model quotes one letter off from the message still count as words of the message; numbers must match', () => {
  const r = rec('đặc lịch căng 1 thứ bẩy', { intent: 'book', goals: ['book:ref'], refs: [{ raw: 'căn 1', by: 'order', index: 0 }] });
  expect(r.nlu.refs).toEqual([{ raw: 'căn 1', by: 'order', index: 0 }]);
  // "căn 2" is not what "căng 1" says: the number differs
  expect(rec('đặc lịch căng 1 thứ bẩy', { intent: 'book', refs: [{ raw: 'căn 2', by: 'order', index: 1 }] }).nlu.refs).toEqual([]);
  // a criterion quoted with the spelling put right stays too
  const fixed = { key: 'areas' as const, raw: 'Phú Nhuận', value: ['Phú Nhuận'], mode: 'explicit' as const };
  expect(rec('tìm nhà ở phú nhận', { patch: [fixed] }).nlu.patch).toEqual([fixed]);
  // two letters off is another word
  expect(rec('tìm nhà ở phú nhân dân', { patch: [{ key: 'areas', raw: 'Gò Vấp', mode: 'explicit' }] }).nlu.patch).toEqual([]);
});

test('the day of a viewing is not a place in the list, also when only code read the day', () => {
  const r = rec('cho em xem nhà thứ 7 nha', { intent: 'unknown', refs: [{ raw: 'nhà thứ 7', by: 'order', index: 6 }], vague: [{ key: 'viewing_date', raw: 'thứ 7' }] });
  expect(r.nlu.refs).toEqual([]); expect(item(r, 'viewing_date')).toEqual(date('thứ 7'));
  // "căn thứ 2" is a place in the list: code reads no day in it
  expect(rec('lấy căn thứ 2 đi', { intent: 'select', refs: [{ raw: 'căn thứ 2', by: 'order', index: 1 }] }).nlu.refs).toEqual([{ raw: 'căn thứ 2', index: 1 }]);
});

test('read as small talk or not understood, with no criterion, while the words state one that code can read: the criterion is used', () => {
  const r = rec('hai phòng nghen con', { intent: 'smalltalk' });
  expect(r.nlu.intent).toBe('refine'); expect(r.nlu.patch).toEqual([{ key: 'bedrooms', raw: 'hai phòng', mode: 'explicit' }]);
  expect(rec('ở gò vấp á', { intent: 'unknown' }).nlu).toMatchObject({ intent: 'refine', patch: [{ key: 'areas' }] });
  // nothing to read, or a reading that is not small talk: left alone
  expect(rec('cảm ơn bạn nhiều', { intent: 'smalltalk' }).nlu).toMatchObject({ intent: 'smalltalk', patch: [] });
  expect(rec('căn 2 có 2 phòng ngủ không', { intent: 'ask_listing_info' }).nlu).toMatchObject({ intent: 'ask_listing_info', patch: [] });
  // a day alone is about a viewing, not a home criterion
  expect(rec('thứ 7 nha', { intent: 'smalltalk' }).nlu.intent).toBe('smalltalk');
});

test('a bare number in answer to the budget question is that many million', () => {
  const r = rec('12', { intent: 'unknown' }, { asked: 'budget_max_vnd' });
  expect(r.nlu.intent).toBe('refine'); expect(r.nlu.patch).toEqual([{ key: 'budget_max_vnd', raw: '12', plain: '12 triệu', mode: 'explicit' }]);
  expect(rec('8,5', { intent: 'smalltalk' }, { asked: 'budget_max_vnd' }).nlu.patch).toEqual([{ key: 'budget_max_vnd', raw: '8,5', plain: '8,5 triệu', mode: 'explicit' }]);
  // another question was asked, the model read a budget itself, or no rent is that many million: nothing is added
  expect(rec('12', { intent: 'unknown' }, { asked: 'bedrooms' }).nlu.patch).toEqual([]);
  expect(rec('12', { intent: 'unknown' }).nlu.patch).toEqual([]);
  expect(rec('2026', { intent: 'unknown' }, { asked: 'budget_max_vnd' }).nlu.patch).toEqual([]);
  expect(rec('12', { intent: 'refine', patch: [{ key: 'budget_max_vnd', raw: '12', plain: '12 triệu', mode: 'explicit' }] }, { asked: 'budget_max_vnd' }).nlu.patch).toHaveLength(1);
});
