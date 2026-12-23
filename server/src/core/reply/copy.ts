import type { BriefKey } from '@gofind/shared/contracts';

/**
 * Every fixed user-facing Vietnamese string lives here (AGENTS.md). Placeholders are `{name}`, filled with `fill()`.
 * Rule: a template asks at most ONE question (one "?"), so a turn can never stack questions.
 */
export const COPY = {
  // --- clarify questions (Task 11, spec §6) ---
  conflict_budget: 'Trước đó bạn chốt ngân sách tối đa {old}, giờ là {new}. Dùng mức nào?',
  conflict_many: 'Tiêu chí mới khác tiêu chí bạn đã chốt: {changes}. Dùng tiêu chí mới cho tất cả?',
  conflict_hold: 'Mình chờ bạn chọn tiêu chí rồi mới tìm và chuẩn bị tiếp.',
  opt_keep_old: 'Giữ tiêu chí cũ',
  opt_use_new: 'Dùng tiêu chí mới',
  conflict_generic: 'Trước đó bạn chốt {label} là {old}, giờ là {new}. Dùng giá trị nào?',
  missing_areas: 'Bạn muốn thuê ở khu vực nào?',
  missing_budget: 'Ngân sách tối đa của bạn khoảng bao nhiêu?',
  missing_bedrooms: 'Bạn cần mấy phòng ngủ?',
  missing_time: 'Bạn muốn xem nhà lúc mấy giờ? Các khung còn trống:',
  missing_time_none: 'Bạn muốn xem nhà vào ngày giờ nào?',
  missing_date: 'Bạn muốn xem nhà vào ngày nào?',
  missing_generic: 'Bạn cho mình biết thêm về tiêu chí "{label}" được không?',
  unclear_ref: 'Danh sách hiện có {n} căn — bạn muốn chọn căn nào?',
  unclear_ref_empty: 'Mình chưa đưa ra danh sách căn nào — bạn muốn mình tìm theo tiêu chí hiện có không?',
  vague_intent: 'Bạn muốn mình làm gì tiếp theo?',
  vague_weekend: 'Bạn muốn xem vào thứ 7 hay chủ nhật?',
  vague_date: 'Bạn muốn xem vào ngày nào?',
  vague_budget: 'Bạn nói "{raw}" — ngân sách tối đa cụ thể là bao nhiêu?',
  vague_generic: 'Bạn nói "{raw}" — cụ thể là thế nào?',
  stale_confirm: 'Tiêu chí "{label}" bạn chốt từ {date} — vẫn đúng chứ?',

  // --- composer template fallback (Task 14); {{slot}} is the booking placeholder, never filled here ---
  composer_best: 'Đề xuất: {id}.',
  composer_greeting: 'Chào {name},',
  composer_greeting_default: 'anh/chị',
  composer_intro: 'em thấy tin {id} và muốn hẹn xem nhà lúc {{slot}}.',
  composer_intro_noslot: 'em thấy tin {id} và quan tâm căn này.',
  composer_ask_lead: 'Cho em hỏi thêm:',
  composer_thanks: 'Cảm ơn anh/chị!',
  composer_distance: 'cách mốc {km} km',

  // --- turn replies (Task 17): statements only, the single question comes from the clarify module ---
  result_found: 'Mình tìm được {n} căn phù hợp với tiêu chí hiện tại.',
  result_none: 'Chưa có căn nào khớp tiêu chí hiện tại.',
  stock_only: 'Mình đang có {n} căn cho thuê.',
  result_none_area: '{areas} hiện chưa có tin đăng nào.',
  relax_ask: 'Bạn có muốn đổi theo một trong các gợi ý này không?',
  result_relaxed_pet: 'Kết quả còn ít nên mình thêm các căn chưa rõ chính sách thú cưng.',
  result_relaxed_budget: 'Không có căn nào đúng ngân sách, đây là các căn vượt tối đa 5%.',
  result_partial: 'Mình tìm tạm được {n} căn theo các tiêu chí đang có.',
  select_done: 'Bạn chọn căn {id}.',
  done_booked: 'Đã đặt lịch xem {id} lúc {slot}.',
  done_message: 'Đã gửi tin nhắn cho chủ nhà căn {id}.',
  status_booked_sent: 'Đã đặt lịch xem {id} lúc {slot} và đã gửi tin nhắn cho chủ nhà.',
  status_wait_book: 'Lịch xem {id} lúc {slot} chưa đặt: thẻ còn chờ bạn bấm Xác nhận.',
  status_wait_message: 'Tin nhắn cho chủ nhà căn {id} chưa gửi: thẻ còn chờ bạn bấm Xác nhận.',
  status_none: 'Bạn chưa có lịch xem hay tin nhắn nào. Chọn một căn và nói ngày muốn xem, mình sẽ chuẩn bị thẻ để bạn xác nhận.',
  select_missing: 'Không tìm thấy căn đó trong danh sách vừa hiện.',
  new_found: 'Có {n} căn mới kể từ lần tìm trước.',
  new_none: 'Chưa có căn mới kể từ lần tìm trước.',
  new_none_unseen: 'Chưa có căn mới kể từ lần tìm trước. Còn {n} căn phù hợp mà bạn chưa xem.',
  booking_ready: 'Mình đã chuẩn bị thẻ đặt lịch xem {id} lúc {slot} và tin nhắn cho chủ nhà. Bạn kiểm tra rồi bấm Xác nhận.',
  booking_ready_only: 'Mình đã chuẩn bị thẻ đặt lịch xem {id} lúc {slot}. Bạn kiểm tra rồi bấm Xác nhận.',
  draft_ready: 'Mình đã soạn sẵn tin nhắn cho chủ nhà căn {id}. Bạn kiểm tra rồi bấm Xác nhận.',
  financial_text: 'Mình không thực hiện đặt cọc hay trả giá trong bản này.',
  financial_blocked: 'Đặt cọc và trả giá là hành động tài chính nên luôn bị chặn. Muốn mở cần đủ ba điều kiện: giá được chủ nhà xác nhận lại trong 24 giờ, thẻ xác nhận hiện đủ số tiền, bên nhận và điều khoản hoàn cọc, và xác nhận hai bước.',
  brief_changed: 'Mình đã đổi {changes}.',
  opt_undo: 'Dùng lại {value}',
  booking_dropped: 'Mình đã huỷ thẻ đặt lịch căn {old} vì bạn chuyển sang căn {id}.',
  booking_remains: 'Lịch xem căn {id} lúc {slot} đã xác nhận vẫn còn. Mình chưa huỷ được lịch đã xác nhận, bạn nhớ báo chủ nhà nếu không đi.',
  result_over: 'Không có căn nào đúng ngân sách, đây là {n} căn vượt tối đa 5%.',
  booking_replaced: 'Mình đã huỷ thẻ đặt lịch cũ vì bạn đổi ngày giờ xem.',
  booking_no_slots: 'Căn {id} hiện không còn slot xem nhà nào.',
  time_taken: 'Căn {id} không có lịch trống lúc {time} ngày {date}.',
  pick_free_slot: 'Bạn chọn khung còn trống nào dưới đây?',
  slot_assumption: 'Giờ xem: {slot} (khung còn trống phù hợp nhất, đổi được trên thẻ)',
  best_no_slot: 'Căn {id} không còn slot ngày {date}. Bạn muốn chọn phương án nào?',
  opt_book_at: '{id} lúc {slot}',
  ask_current_price: 'giá hiện tại',
  ask_availability: 'còn trống không',
  ask_fees: 'phí liên quan',
  ask_pet: 'có cho nuôi thú cưng không',

  // --- replies for the remaining intents: every nlu label must end in an answer ---
  smalltalk: 'Mình là trợ lý tìm nhà thuê của GoFind. Mình tìm và so sánh căn, ước tính quãng đường, soạn tin nhắn cho chủ nhà và chuẩn bị lịch xem để bạn xác nhận.',
  unknown_intent: 'Mình chưa hiểu ý bạn. Mình có thể tìm và so sánh nhà thuê, ước tính quãng đường, soạn tin nhắn cho chủ nhà và chuẩn bị lịch xem.',
  need_list: 'Mình cần có danh sách căn trước đã.',
  need_two: 'Danh sách đang có {n} căn, cần ít nhất 2 căn để so sánh.',
  which_listing: 'Mình chưa rõ bạn nói căn nào.',
  brief_current: 'Tiêu chí đang dùng: {list}. Bạn nhắn tiêu chí mới, hoặc sửa ở tab Brief.',
  brief_empty: 'Bạn chưa có tiêu chí nào được lưu.',
  info_feat_yes: 'tin đăng có ghi {feat}',
  info_feat_no: 'tin đăng không ghi là có {feat}, nên hỏi lại chủ nhà',
  info_pet_none: 'không nhận thú cưng',
  info_pet_cat: 'cho nuôi mèo',
  info_pet_dog: 'cho nuôi chó',
  info_pet_all: 'cho nuôi chó và mèo',
  info_pet_unknown: 'chưa rõ chính sách thú cưng, nên hỏi chủ nhà',
  info_price_stale: 'giá có thể đã thay đổi',
  info_rest: 'Thông tin khác tin đăng không ghi rõ, bạn xem mô tả trên thẻ hoặc hỏi chủ nhà.',

  // --- quick-reply option labels ---
  opt_still_right: 'Vẫn đúng',
  opt_remove_criterion: 'Bỏ tiêu chí này',
  opt_search_now: 'Tìm ngay',
  opt_relax: '{changes} ({n} căn)',
  opt_relax_budget: 'tối đa {value}',
  opt_relax_drop: 'bỏ điều kiện {value}',
  opt_listing: 'Căn {i} ({id})',
  opt_saturday: 'Thứ 7',
  opt_sunday: 'Chủ nhật',
  opt_intent_search: 'Tìm thêm căn',
  opt_intent_compare: 'So sánh các căn',
  opt_intent_book: 'Đặt lịch xem nhà',
  opt_intent_message: 'Soạn tin cho chủ nhà',

  // --- value display ---
  value_bedrooms: '{n} phòng ngủ',
  value_bedrooms_household: '{n} phòng ngủ (suy từ "{raw}")',
  value_guess: '{value} (suy từ "{raw}")',
  value_except: '{value} (trừ {excluded})',
  value_budget_approx: '{value} (bạn nói khoảng {said}, mình nới thêm 10%)',
  value_size: '{n} m²',
  pet_cat: 'nuôi mèo',
  pet_dog: 'nuôi chó',
  pet_both: 'nuôi chó và mèo',
  pet_none: 'không nuôi thú cưng',

  // --- listing labels and notices ---
  label_stale_price: 'Giá có thể đã thay đổi',
  label_maybe_dup: 'Có thể trùng với {id}',
  label_merged: 'Đã gộp {n} tin trùng',
  label_pet_unknown: 'Chưa rõ chính sách thú cưng — nên hỏi chủ nhà',
  distance: '≈ {km} km (ước tính)',
  no_place: 'Chưa có dữ liệu địa điểm "{raw}" nên chưa tính được quãng đường.',
  distance_order: 'Quãng đường ước tính tới {place}, từ gần đến xa: {list}.',
  distance_one: 'Quãng đường ước tính tới {place}: {list}.',
  distance_item: '{id} ≈ {km} km',
  assumption_prefix: 'Giả định:',
  llm_degraded: 'Không gọi được model, đang dùng chế độ rút gọn.',
} as const;
export type CopyKey = keyof typeof COPY;

/** Display name of each Brief criterion (Brief screen, stale/conflict questions). */
export const CRITERION_LABEL: Record<BriefKey, string> = {
  areas: 'Khu vực',
  budget_max_vnd: 'Ngân sách tối đa',
  budget_min_vnd: 'Ngân sách tối thiểu',
  bedrooms: 'Số phòng ngủ',
  pet: 'Thú cưng',
  landmark: 'Mốc địa điểm',
  size_min_m2: 'Diện tích tối thiểu',
  viewing_date: 'Ngày xem nhà',
  viewing_time: 'Giờ xem nhà',
};

/** Replace `{name}` placeholders; unknown placeholders are left untouched. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
