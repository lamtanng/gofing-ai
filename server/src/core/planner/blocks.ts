import type { Budget, Subtask } from '@gofind/shared/contracts';

/** Reusable step blocks of spec §8.4, in canonical plan order (the full plan numbers them S1…S10). */
export const BLOCK_ORDER = ['nlu', 'brief_update', 'search', 'rank', 'distance', 'slots', 'decide', 'compose', 'gate_book', 'gate_message'] as const;
export type BlockKey = (typeof BLOCK_ORDER)[number];

export const BLOCK_BUDGETS = {
  nlu: { input_tokens: 700, output_tokens: 200, model_calls: 1, timeout_ms: 8000 },
  composer: { input_tokens: 900, output_tokens: 450, model_calls: 1, timeout_ms: 12000 },
} as const satisfies Record<string, Budget>;

/** Code blocks spend no tokens; wall-clock limits from spec §8.4. */
const code = (timeout_ms: number): Budget => ({ input_tokens: 0, output_tokens: 0, model_calls: 0, timeout_ms });

/** Shortlist size when a goal needs a shortlist but gives no valid `rank:N` (product default, not task data). */
export const DEFAULT_SHORTLIST_N = 3;

export type ComposeParts = ('compare' | 'message')[];
export type BlockOpts = { n: number; bookTarget: string; draftTarget: string; parts: ComposeParts };

/** An input source: the Brief, the current turn, or another block. Alternatives are tried in order; first present wins. */
type Source = 'brief' | 'turn' | BlockKey; // 'brief' = the stored Search Brief; 'brief_update' = the block that updates it
type InputAlt = { from: Source; fields: string[] };
export type BlockSpec = Omit<Subtask, 'id' | 'depends_on' | 'inputs'> & {
  /** One entry per input; each entry lists alternatives, the first whose block is present is used (none → dropped). */
  inputs: InputAlt[][];
  /** One entry per dependency; each entry lists alternatives, the first present block is used (none → dropped). */
  depends: BlockKey[][];
};

const fail = (max_retries: number, fallback: string, replan_if: string[] = []) => ({ max_retries, fallback, replan_if });
/** Where the listings of a downstream step come from: the shortlist, the candidates, or references in the turn. */
const LISTINGS = (fields: string[]): InputAlt[] => [{ from: 'rank', fields }, { from: 'search', fields }, { from: 'turn', fields: ['refs'] }];
const UPSTREAM_OF_LISTINGS: BlockKey[] = ['rank', 'search', 'brief_update'];

export const BLOCKS: Record<BlockKey, (o: BlockOpts) => BlockSpec> = {
  nlu: () => ({
    goal: 'Trích ý định và tiêu chí thô từ câu tự do', agent: 'model:nlu', allowed_tools: [],
    inputs: [[{ from: 'turn', fields: ['user_text_scrubbed'] }], [{ from: 'brief', fields: ['summary'] }]],
    output_schema: { $ref: 'NluOutput' }, depends: [],
    done_when: { check: 'zodValid', args: { schema: 'NluOutput' } }, budget: { ...BLOCK_BUDGETS.nlu },
    needs_confirmation: false, on_failure: fail(1, 'rule_parser', ['intent_unknown']),
  }),
  brief_update: () => ({
    goal: 'Chuẩn hoá tiền/ngày/khu vực/mốc và cập nhật Search Brief', agent: 'code:brief',
    allowed_tools: ['normalize.money', 'normalize.date', 'normalize.area', 'places.resolve', 'brief.apply'],
    inputs: [[{ from: 'nlu', fields: ['patch', 'raw_spans'] }]],
    output_schema: { $ref: 'BriefSnapshot' }, depends: [['nlu']],
    done_when: { check: 'briefHas', args: { keys: ['areas', 'budget_max_vnd', 'bedrooms'], status_in: ['confirmed', 'inferred'] } },
    budget: code(200), needs_confirmation: false, on_failure: fail(0, 'ask_missing_required', ['conflict_detected']),
  }),
  search: () => ({
    goal: 'Lọc tin active theo Brief, gộp trùng, gắn nhãn giá cũ', agent: 'code:search',
    allowed_tools: ['listings.query', 'dedupe.run', 'staleness.tag'],
    inputs: [[{ from: 'brief_update', fields: ['areas', 'budget_max_vnd', 'bedrooms', 'pet'] }]],
    output_schema: { $ref: 'CandidateList' }, depends: [['brief_update']],
    done_when: { check: 'countGte', args: { min: 1 } }, budget: code(500),
    needs_confirmation: false, on_failure: fail(0, 'relax_with_labels(pet_unknown, budget+5%)', ['count==0']),
  }),
  rank: ({ n }) => ({
    goal: `Xếp hạng và chọn ${n} căn khác nhau tốt nhất`, agent: 'code:rank', allowed_tools: ['rank.score'],
    inputs: [[{ from: 'search', fields: ['candidates'] }], [{ from: 'brief', fields: ['landmark'] }]],
    output_schema: { $ref: 'Shortlist' }, depends: [['search']],
    done_when: { check: 'shortlistDistinct', args: { n, allow_less_if_candidates_lt: n } }, budget: code(200),
    needs_confirmation: false, on_failure: fail(0, 'return_available_with_note'),
  }),
  distance: () => ({
    goal: 'Tính quãng đường ước tính từ các căn trong danh sách tới mốc địa điểm', agent: 'code:geo',
    allowed_tools: ['places.resolve', 'geo.distance'],
    inputs: [LISTINGS(['ids', 'lat', 'lng']), [{ from: 'brief', fields: ['landmark'] }]],
    output_schema: { $ref: 'DistanceTable' }, depends: [UPSTREAM_OF_LISTINGS],
    done_when: { check: 'allHaveDistanceOrNoData', args: {} }, budget: code(100),
    needs_confirmation: false, on_failure: fail(0, 'mark_place_no_data'),
  }),
  slots: () => ({
    goal: 'Lấy slot xem còn trống vào ngày xem đã chuẩn hoá', agent: 'code:slots', allowed_tools: ['slots.available'],
    inputs: [LISTINGS(['ids']), [{ from: 'brief_update', fields: ['viewing_date'] }]],
    output_schema: { $ref: 'SlotMap' }, depends: [UPSTREAM_OF_LISTINGS],
    done_when: { check: 'slotsComputed', args: {} }, budget: code(100),
    needs_confirmation: false, on_failure: fail(0, 'next_best_with_slot', ['best.slots_on_date==0']),
  }),
  decide: ({ bookTarget }) => ({
    goal: bookTarget === 'best'
      ? 'Chốt căn tốt nhất có slot đúng ngày và đề xuất khung giờ'
      : 'Chốt căn được chỉ định, kiểm tra slot đúng ngày và đề xuất khung giờ',
    agent: 'code:decide', allowed_tools: ['rank.pickBestWithSlot'],
    inputs: [LISTINGS(['ranked']), [{ from: 'distance', fields: ['table'] }], [{ from: 'slots', fields: ['slots'] }]],
    output_schema: { $ref: 'BookingProposal' }, depends: [['distance'], ['slots']],
    done_when: { check: 'proposalHasListingAndSlotsOrQuestion', args: { target: bookTarget } }, budget: code(100),
    needs_confirmation: false, on_failure: fail(0, 'ask_time_with_slots'),
  }),
  compose: ({ n, parts, draftTarget }) => {
    const both = parts.length === 2;
    const compareOnly = !parts.includes('message');
    return {
      goal: both ? `Viết đoạn so sánh ${n} căn và tin nhắn nháp cho chủ nhà căn được chọn`
        : compareOnly ? `Viết đoạn so sánh ${n} căn` : 'Viết tin nhắn nháp cho chủ nhà căn được chọn',
      agent: 'model:composer', allowed_tools: [],
      inputs: [
        LISTINGS(['compact_cards']),
        [{ from: 'distance', fields: ['table'] }],
        [{ from: 'decide', fields: ['listing_id', 'slot', 'stale_price'] }],
      ],
      output_schema: { $ref: 'ComposerOutput' }, depends: [['decide', 'distance', ...UPSTREAM_OF_LISTINGS]],
      done_when: { check: 'composerValid', args: {
        parts, mentions_ids: parts.includes('compare'), no_phone_digits: true, max_chars: both ? 900 : compareOnly ? 600 : 400,
        ...(parts.includes('message') ? { target: draftTarget } : {}),
      } },
      budget: { ...BLOCK_BUDGETS.composer }, needs_confirmation: false,
      on_failure: fail(1, both ? 'template_compare_and_message' : compareOnly ? 'template_compare' : 'template_message'),
    };
  },
  gate_book: () => ({
    goal: 'Tạo thẻ xác nhận đặt lịch xem nhà (chưa thực thi)', agent: 'gate', allowed_tools: ['gate.createConfirmation'],
    inputs: [[{ from: 'decide', fields: ['listing_id', 'slot'] }]],
    output_schema: { $ref: 'ConfirmationCard' }, depends: [['decide']],
    done_when: { check: 'confirmationCreated', args: { action: 'book_viewing' } }, budget: code(100),
    needs_confirmation: true, on_failure: fail(0, 'ask_time_with_slots', ['slot_taken']),
  }),
  gate_message: () => ({
    goal: 'Tạo thẻ xác nhận gửi tin nhắn cho chủ nhà (chưa gửi)', agent: 'gate', allowed_tools: ['gate.createConfirmation'],
    inputs: [[{ from: 'compose', fields: ['landlord_message'] }], [{ from: 'decide', fields: ['listing_id'] }, ...LISTINGS(['best_id'])]],
    output_schema: { $ref: 'ConfirmationCard' }, depends: [['compose']],
    done_when: { check: 'confirmationCreated', args: { action: 'send_message' } }, budget: code(100),
    needs_confirmation: true, on_failure: fail(0, 'show_draft_only'),
  }),
};

/** Plan-level risks (spec §8.3), generic wording; included only when the matching block is in the plan. */
export const RISKS: { when: BlockKey; text: string }[] = [
  { when: 'nlu', text: 'nlu hiểu sai ngày/khu vực' },
  { when: 'rank', text: 'tin giá cũ lọt top' },
  { when: 'decide', text: 'căn tốt nhất hết slot vào ngày đã chọn' },
  { when: 'nlu', text: 'provider không hỗ trợ JSON mode' },
];

export const ON_BUDGET_PRESSURE = { at_80_pct: 'composer_compact_mode', at_100_pct: 'template_fallback_no_more_model_calls' };
export const RESERVE_PCT = 20;
