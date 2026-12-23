import type { NluOutput } from '@gofind/shared/contracts';
import { CASES } from '../../../../scripts/nlu-eval/cases';
import { grade } from '../../../../scripts/nlu-eval/grade';
import { detectFinancial, fastPath } from '../../core/nlu/fastpath';

const out = (o: Partial<NluOutput> = {}): NluOutput => ({ intent: 'unknown', goals: [], patch: [], refs: [], places_raw: [], vague: [], ...o });

test('a reading that meets every expectation has no misses', () => {
  const nlu = out({
    intent: 'book', goals: ['book:ref:2', 'distance:landmark'], refs: [{ raw: 'căn 2', index: 1 }], places_raw: ['Quận 1'],
    patch: [{ key: 'viewing_date', raw: 'thứ 7', mode: 'explicit' }], vague: [{ key: 'viewing_time', raw: 'buổi nào đó' }], exclude_areas: ['q7'],
  });
  expect(grade({ intent: ['select', 'book'], goals: ['book', 'distance'], noGoals: ['search'], keys: ['viewing_date', 'viewing_time'], noKeys: ['areas'],
    place: 'quan 1', refs: [1], exclude: ['Quận 7'], values: { budget_max_vnd: [9e6, 10e6], areas: ['Gò Vấp', 'Quận 3'], pet: 'cat' } },
  nlu, { budget_max_vnd: 9.9e6, areas: ['Quận 3', 'Gò Vấp'], pet: 'cat' })).toEqual([]);
});
test('each kind of miss is named', () => {
  const nlu = out({ intent: 'search', goals: ['search', 'rank:1'], patch: [{ key: 'areas', raw: 'thủ đức', mode: 'explicit' }], places_raw: ['thủ đức'] });
  expect(grade({ intent: ['compare'], goals: ['distance'], noGoals: ['search', 'rank'], keys: ['pet'], noKeys: ['areas'], place: null, refs: [0], exclude: ['Gò Vấp'],
    values: { bedrooms: 2 } }, nlu, { bedrooms: 3 })).toEqual([
    'nhãn search, cần compare', 'thiếu việc distance', 'thừa việc search', 'thừa việc rank', 'thiếu tiêu chí pet', 'thừa tiêu chí areas',
    'thừa địa điểm "thủ đức"', 'thiếu căn thứ 1', 'thiếu quận bị loại Gò Vấp', 'bedrooms = 3, cần 2',
  ]);
  expect(grade({ place: 'landmark 81' }, out())).toEqual(['thiếu địa điểm "landmark 81"']);
  expect(grade({ exclude: [] }, out({ exclude_areas: ['Quận 7'] }))).toEqual(['thừa quận bị loại Quận 7']);
});
test('values are only graded when the caller has them (the final reading)', () => {
  expect(grade({ values: { bedrooms: 2 } }, out())).toEqual([]);
  expect(grade({ values: { bedrooms: 2 } }, out(), {})).toEqual(['bedrooms = undefined, cần 2']);
});

test('the case set is usable: unique ids, every label measured on seen and unseen sentences, every case expects something', () => {
  expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  for (const label of new Set(CASES.map((c) => c.label))) {
    for (const set of ['dev', 'new'] as const) expect(CASES.some((c) => c.label === label && c.set === set), `${label}/${set}`).toBe(true);
  }
  for (const c of CASES) expect(Object.keys(c.want).length, c.id).toBeGreaterThan(0);
});
test('only the "shortcut" cases are messages the app answers without the model', () => {
  const ids = Array.from({ length: 5 }, (_, i) => `X${i}`);
  for (const c of CASES) {
    const fp = fastPath(c.text, { lastResults: ids.slice(0, c.ctx?.list ?? 0) });
    if (c.label === 'shortcut') expect(fp, c.id).not.toBeNull(); else expect(fp, c.id).toBeNull();
    expect(detectFinancial(c.text), c.id).toBeNull();
  }
});
test('a case that says a listing is open says which one, and it is on the list', () => {
  for (const c of CASES) if (c.ctx?.focus !== undefined) { expect(c.ctx.focus, c.id).toBeGreaterThanOrEqual(1); expect(c.ctx.focus, c.id).toBeLessThanOrEqual(c.ctx.list ?? 0); }
});
test('the ask_distance label counts as the distance goal: the app measures either way', () => {
  expect(grade({ goals: ['distance'], place: 'ba chieu' }, out({ intent: 'ask_distance', places_raw: ['chợ Bà Chiểu'] }))).toEqual([]);
  expect(grade({ goals: ['distance'] }, out({ intent: 'compare' }))).toEqual(['thiếu việc distance']);
});
test('questions about free viewing slots are measured as a label of their own', () => {
  const slots = CASES.filter((c) => c.label === 'slots');
  expect(slots.length).toBeGreaterThanOrEqual(4); for (const c of slots) expect(c.want.intent, c.id).toContain('ask_slots');
});
test('listing questions are also measured when the listing is named by its owner and when the whole list is asked', () => {
  const info = CASES.filter((c) => c.label === 'ask_listing_info');
  expect(info.some((c) => c.ctx?.owners?.length && c.want.refs?.length)).toBe(true);
  expect(info.filter((c) => c.want.goals?.includes('list')).length).toBeGreaterThanOrEqual(2);
  for (const c of CASES) if (c.ctx?.owners) expect(c.ctx.owners.length, c.id).toBe(c.ctx.list);
});
test('a listing pointed at by its owner counts for the positions that owner has on screen', () => {
  const owners = ['Anh Phúc', 'Chị Lan', 'Chị Lan'];
  expect(grade({ refs: [0] }, out({ refs: [{ raw: 'căn của a Phúc', by: 'owner', owner: 'Anh Phúc' }] }), undefined, owners)).toEqual([]);
  expect(grade({ refs: [1, 2] }, out({ refs: [{ raw: 'bên chị Lan', by: 'owner' }] }), undefined, owners)).toEqual([]);
  expect(grade({ refs: [0] }, out({ refs: [{ raw: 'bên chị Lan', by: 'owner', owner: 'Chị Lan' }] }), undefined, owners)).toEqual(['thiếu căn thứ 1']);
});
test('"every listing shown" said as a reference counts as the list goal', () => {
  expect(grade({ goals: ['list'] }, out({ refs: [{ raw: 'căn nào', by: 'all' }] }))).toEqual([]);
  expect(grade({ noGoals: ['list'] }, out({ refs: [{ raw: 'căn nào', by: 'all' }] }))).toEqual(['thừa việc list']);
});
test('the way a listing is pointed at is graded, and a position where none belongs is a miss', () => {
  expect(grade({ by: ['current'], noIndex: true }, out({ refs: [{ raw: 'căn này', by: 'current' }] }))).toEqual([]);
  expect(grade({ by: ['current'], noIndex: true }, out({ refs: [{ raw: 'căn này', index: 1 }] }))).toEqual(['thiếu cách chỉ căn current', 'thừa số thứ tự căn (căn thứ 2)']);
});
test('the open listing and the owners are measured: "this one" with a listing open, and a listing named by owner and price', () => {
  expect(CASES.some((c) => c.want.by?.includes('current') && c.want.noIndex && c.ctx?.focus)).toBe(true);
  expect(CASES.filter((c) => c.want.noIndex).length).toBeGreaterThanOrEqual(3);
  expect(CASES.some((c) => c.ctx?.owners && c.want.refs?.length && c.want.noGoals?.includes('list'))).toBe(true);
});
test('the readings the real model got wrong on 24/12 are measured: cancelling, a viewing asked for as a question, the list again, a statement about the renter', () => {
  const of = (label: string) => CASES.filter((c) => c.label === label);
  expect(of('cancel').length).toBeGreaterThanOrEqual(3); for (const c of of('cancel')) expect(c.want.intent).toEqual(['cancel']);
  expect(of('book').filter((c) => /được (không|hông|ko|k)\b/.test(c.text) && c.want.goals?.includes('book')).length).toBeGreaterThanOrEqual(2);
  expect(of('search').filter((c) => c.ctx?.list && c.want.intent?.includes('search') && !c.want.intent.includes('new_listings')).length).toBeGreaterThanOrEqual(2);
  expect(of('pet').filter((c) => c.ctx?.focus && c.want.keys?.includes('pet')).length).toBeGreaterThanOrEqual(2);
});
test('the topic of a listing question is graded, and measured: asking for the number, the rent, and how to book', () => {
  expect(grade({ topic: 'contact' }, out({ intent: 'ask_listing_info', topic: 'contact' }))).toEqual([]);
  expect(grade({ topic: 'contact' }, out({ intent: 'ask_listing_info' }))).toEqual(['thiếu chủ đề contact']);
  expect(grade({ topic: 'contact' }, out({ intent: 'ask_listing_info', topic: 'price' }))).toEqual(['chủ đề price, cần contact']);
  expect(CASES.filter((c) => c.want.topic === 'contact').length).toBeGreaterThanOrEqual(3);
  expect(CASES.some((c) => c.want.topic === 'contact' && c.set === 'new')).toBe(true);
  expect(CASES.some((c) => c.want.topic === 'price')).toBe(true);
  expect(CASES.filter((c) => /(làm sao|cách|thế nào).*đặt lịch|đặt lịch.*(sao|thế nào)/.test(c.text) && c.want.intent?.includes('book')).length).toBeGreaterThanOrEqual(2);
});
