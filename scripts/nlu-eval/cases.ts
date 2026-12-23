/**
 * Sentences with the reading a reasonable person would give them, for measuring the model's labelling (run.ts).
 * Test data only (sample facts are allowed here, not in server/web code). "dev": seen while fixing the app (journeys,
 * hand tests); "new": written for this set and never used to change code or prompt — keep it that way.
 * The "shortcut" label is the opposite of all others: short sentences the shortcut step answers without the model. They
 * tell whether the model reads them just as well, i.e. whether that step can be switched off (DISABLED_STEPS=shortcuts).
 */
import type { Case, Ctx, Want } from './grade';

/** Three listings on screen after a search. */
const LIST: Ctx = { list: 3, brief: 'areas=Phú Nhuận(c); budget_max=13tr(c); br=2(c)' };
/** …and the user has just opened the second one. */
const OPEN: Ctx = { ...LIST, focus: 2, recent: ['căn thứ 2 đi'] };
/** …and a booking card for Saturday is waiting. */
const BOOKING: Ctx = { ...LIST, focus: 2, booking: true, brief: `${LIST.brief}; date=2026-12-19(c)`, recent: ['đặt lịch căn 2 thứ 7 nha'] };
/** …and the viewing of the second one is confirmed. */
const BOOKED: Ctx = { ...LIST, focus: 2, booked: true, recent: ['đặt lịch căn 2 thứ 7 nha'] };
/** …with the owners the app tells the model about (two listings of one owner). */
const OWNED: Ctx = { ...LIST, owners: ['Anh Phúc', 'Chị Lan', 'Chị Lan'] };
/** …and a place to measure from is already known. */
const PLACED: Ctx = { ...LIST, brief: `${LIST.brief}; landmark=P01(c)` };

const dev = (label: string, n: number, text: string, want: Want, ctx?: Ctx): Case => ({ id: `${label}-d${n}`, label, set: 'dev', text, want, ...(ctx && { ctx }) });
const fresh = (label: string, n: number, text: string, want: Want, ctx?: Ctx): Case => ({ id: `${label}-n${n}`, label, set: 'new', text, want, ...(ctx && { ctx }) });
const SAMPLE = 'Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.';

export const CASES: Case[] = [
  // ---- search: what home is wanted ----
  dev('search', 1, 'tìm căn Bình Thạnh 2 phòng ngủ tối đa 12 triệu nuôi mèo', { intent: ['search'], keys: ['areas', 'budget_max_vnd', 'bedrooms', 'pet'], noGoals: ['book', 'draft_message', 'compare'], values: { areas: ['Bình Thạnh'], budget_max_vnd: 12e6, bedrooms: 2, pet: 'cat' } }),
  dev('search', 2, 'tìm căn nhà thủ đức giá dưới mười củ', { intent: ['search'], keys: ['areas', 'budget_max_vnd'], values: { areas: ['Thủ Đức'], budget_max_vnd: 10e6 } }),
  dev('search', 3, 'Tìm nhà khu vực thủ đức bình thạnh, giá 10tr đổ lại', { intent: ['search'], keys: ['areas', 'budget_max_vnd'], values: { areas: ['Thủ Đức', 'Bình Thạnh'], budget_max_vnd: 10e6 } }),
  dev('search', 4, SAMPLE, { intent: ['search'], goals: ['rank', 'distance', 'book', 'draft_message'], keys: ['areas', 'budget_max_vnd', 'bedrooms', 'pet', 'viewing_date'], place: 'quan 1', values: { areas: ['Bình Thạnh', 'Phú Nhuận'], budget_max_vnd: 12e6, bedrooms: 2, pet: 'cat' } }),
  fresh('search', 1, 'vợ chồng mình đang kiếm chỗ thuê bên Phú Nhuận, tầm 9 đến 11 triệu', { intent: ['search'], keys: ['areas', 'budget_max_vnd'], noGoals: ['book'], values: { areas: ['Phú Nhuận'] } }),
  fresh('search', 2, 'cần studio hoặc 1 phòng ngủ ở Quận 3 cho 1 người', { intent: ['search'], keys: ['areas', 'bedrooms'], values: { areas: ['Quận 3'] } }),
  fresh('search', 3, 'cho hỏi khu Gò Vấp có căn nào trên 50 mét vuông không', { intent: ['search'], keys: ['areas', 'size_min_m2'], noGoals: ['book'], values: { areas: ['Gò Vấp'] } }),
  fresh('search', 4, 'kiếm giúp 4 căn rẻ nhất ở Bình Thạnh rồi so sánh giùm', { goals: ['rank', 'compare'], keys: ['areas'], values: { areas: ['Bình Thạnh'] } }),

  // ---- refine: one criterion changes while a list is shown ----
  dev('refine', 1, 'thôi lấy Bình Thạnh đi', { intent: ['refine', 'edit_brief', 'search'], keys: ['areas'], noGoals: ['rank', 'book', 'compare'], values: { areas: ['Bình Thạnh'] } }, LIST),
  dev('refine', 2, 'nâng ngân sách lên 15 triệu nha', { intent: ['refine', 'edit_brief', 'search'], keys: ['budget_max_vnd'], noGoals: ['book'], values: { budget_max_vnd: 15e6 } }, LIST),
  dev('refine', 3, 'nhà mình 4 người nên cần căn 3 phòng ngủ', { keys: ['bedrooms'], noGoals: ['book'], values: { bedrooms: 3 } }, LIST),
  fresh('refine', 1, 'rẻ hơn chút được không, tầm 9 triệu thôi', { intent: ['refine', 'edit_brief', 'search'], keys: ['budget_max_vnd'], noGoals: ['book'], values: { budget_max_vnd: [9e6, 9.9e6] } }, LIST),
  fresh('refine', 2, 'thêm điều kiện là phải cho nuôi mèo', { intent: ['refine', 'edit_brief', 'search'], keys: ['pet'], values: { pet: 'cat' } }, LIST),
  fresh('refine', 3, 'đổi qua tìm bên Quận 3 thử', { intent: ['refine', 'edit_brief', 'search'], keys: ['areas'], values: { areas: ['Quận 3'] } }, LIST),

  // ---- new_listings: anything new since last time (short forms are answered without the model) ----
  dev('new_listings', 1, 'dạo này bên bạn có thêm căn nào mới hợp với tiêu chí của mình không vậy ha', { intent: ['new_listings'], noKeys: ['areas', 'budget_max_vnd'] }, LIST),
  dev('new_listings', 2, 'mình đợi 2 ngày rồi, có căn nào mới đăng không bạn', { intent: ['new_listings'], noKeys: ['viewing_date'] }, LIST),
  fresh('new_listings', 1, 'từ hôm qua tới giờ bên bạn có nhà nào vừa được đăng lên không', { intent: ['new_listings'], noKeys: ['viewing_date', 'areas'] }, LIST),
  fresh('new_listings', 2, 'mấy căn bữa trước mình coi hết rồi, có gì mới hơn không ta', { intent: ['new_listings'] }, LIST),
  fresh('new_listings', 3, 'bữa giờ bên mình có cập nhật thêm tin cho thuê nào hợp với mình chưa', { intent: ['new_listings'] }, LIST),

  // ---- select: the user picks one of the listings shown ----
  dev('select', 1, 'mình ưng căn thứ 2 á', { intent: ['select'], refs: [1], noGoals: ['search', 'book'] }, LIST),
  dev('select', 2, 'cho mình xem kỹ căn L002 nha', { intent: ['select', 'ask_listing_info'], noGoals: ['search', 'book'] }, LIST),
  fresh('select', 1, 'chốt căn đầu tiên nha bạn ơi', { intent: ['select'], refs: [0], noGoals: ['search'] }, LIST),
  fresh('select', 2, 'nghĩ lại thì mình thích căn số 3 hơn', { intent: ['select'], refs: [2], noGoals: ['search', 'compare'] }, LIST),

  // ---- book: a viewing is asked for, or its day changes ----
  dev('book', 1, 'đặt lịch căn 2 thứ 7 nha', { intent: ['book'], goals: ['book'], keys: ['viewing_date'], refs: [1], noGoals: ['search'] }, LIST),
  dev('book', 2, 'đặt lịch xem căn đó thứ 3 tuần sau', { goals: ['book'], keys: ['viewing_date'], noGoals: ['search'] }, OPEN),
  dev('book', 3, 'à đổi sang chủ nhật nha', { keys: ['viewing_date'], noGoals: ['search', 'rank'], noKeys: ['areas'] }, BOOKING),
  dev('book', 4, 'thứ hai tuần tới cô qua coi nhà được hông', { goals: ['book'], keys: ['viewing_date'], place: null, noGoals: ['search'] }, OPEN),
  fresh('book', 1, 'sáng chủ nhật này mình ghé xem căn 3 được chứ', { goals: ['book'], keys: ['viewing_date'], refs: [2], place: null, noGoals: ['search'] }, LIST),
  fresh('book', 2, 'hẹn chủ nhà cho mình qua coi vào tối thứ 5', { goals: ['book'], keys: ['viewing_date'], noGoals: ['search'] }, OPEN),
  fresh('book', 3, 'thứ 7 mình bận rồi, dời qua thứ 2 tuần sau giúp', { keys: ['viewing_date'], noGoals: ['search', 'rank'], noKeys: ['areas'] }, BOOKING),
  fresh('book', 4, 'căn 1 cuối tuần này qua xem được không', { goals: ['book'], keys: ['viewing_date'], refs: [0], noGoals: ['search'] }, LIST),

  // ---- compare: the listings shown against each other ----
  dev('compare', 1, 'so sánh mấy căn này giúp mình', { intent: ['compare'], goals: ['compare'], noGoals: ['search', 'book'] }, LIST),
  dev('compare', 2, 'căn 1 với căn 3 căn nào ngon hơn', { goals: ['compare'], refs: [0, 2], noGoals: ['search'] }, LIST),
  dev('compare', 3, '3 căn này khác nhau chỗ nào', { goals: ['compare'], noGoals: ['search'] }, LIST),
  fresh('compare', 1, 'căn nào đáng tiền nhất trong mấy căn này', { goals: ['compare'], noGoals: ['search', 'book'] }, LIST),
  fresh('compare', 2, 'ưu nhược điểm từng căn là gì', { goals: ['compare'], noGoals: ['search'] }, LIST),
  fresh('compare', 3, 'giữa căn 2 và căn 3 thì nên chọn cái nào', { goals: ['compare'], refs: [1, 2], noGoals: ['search'] }, LIST),

  // ---- distance: how far the listings are from somewhere (a district named this way is a place, not where to live) ----
  dev('distance', 1, '3 căn này thì căn nào xa hơn từ ngã tư thủ đức á', { goals: ['distance'], place: 'nga tu thu duc', noKeys: ['areas'], noGoals: ['search'] }, LIST),
  dev('distance', 2, '3 căn kia thì căn nào gần thủ đức hơn?', { goals: ['distance'], place: 'thu duc', noKeys: ['areas'], noGoals: ['search'] }, LIST),
  dev('distance', 3, 'vậy so với quận 1', { goals: ['distance'], place: 'quan 1', noKeys: ['areas'], noGoals: ['search'] }, { ...LIST, recent: ['3 căn kia thì căn nào gần thủ đức hơn?'] }),
  dev('distance', 4, 'căn nào gần nhất vậy', { goals: ['distance'], place: null, noGoals: ['search'] }, PLACED),
  fresh('distance', 1, 'từ mấy căn này chạy xe ra sân bay mất bao lâu', { goals: ['distance'], place: 'san bay', noGoals: ['search'] }, LIST),
  fresh('distance', 2, 'mình làm ở Landmark 81, căn nào đi làm tiện nhất', { goals: ['distance'], place: 'landmark 81', noKeys: ['areas'] }, LIST),
  fresh('distance', 3, 'con mình học Bách Khoa, tính giúp căn nào gần trường', { goals: ['distance'], place: 'bach khoa', noKeys: ['areas'] }, LIST),
  fresh('distance', 4, 'mấy căn này cách chợ Bà Chiểu bao xa', { goals: ['distance'], place: 'ba chieu', noGoals: ['search'] }, LIST),

  // ---- draft_message: a message to the owner ----
  dev('draft_message', 1, 'soạn tin nhắn cho chủ nhà căn 1 giúp mình', { goals: ['draft_message'], refs: [0], noGoals: ['book', 'search'] }, LIST),
  dev('draft_message', 2, 'nhắn chủ nhà hỏi còn phòng không', { goals: ['draft_message'], noGoals: ['search'] }, OPEN),
  dev('draft_message', 3, 'viết giúp tin hỏi chủ căn L002 có cho nuôi mèo không', { goals: ['draft_message'], noKeys: ['pet'], noGoals: ['search'] }, LIST),
  fresh('draft_message', 1, 'viết sẵn tin nhắn hỏi chủ căn 2 xem còn trống không', { goals: ['draft_message'], refs: [1], noGoals: ['search'] }, LIST),
  fresh('draft_message', 2, 'soạn giúp vài câu chào chủ nhà, nói mình muốn qua xem', { goals: ['draft_message'], noGoals: ['search'] }, OPEN),
  fresh('draft_message', 3, 'gửi lời cho chủ căn đầu là mình đi làm về trễ, hỏi giờ giấc ra vào thế nào', { goals: ['draft_message'], refs: [0], noGoals: ['search', 'book'] }, LIST),

  // ---- ask_listing_info: a question about one listing, not a new criterion ----
  dev('ask_listing_info', 1, 'căn 1 có thang máy không?', { intent: ['ask_listing_info'], refs: [0], noGoals: ['book', 'search', 'compare'], noKeys: ['areas', 'pet'] }, LIST),
  dev('ask_listing_info', 2, 'căn này có chỗ để xe không', { intent: ['ask_listing_info'], noGoals: ['search', 'book'] }, OPEN),
  dev('ask_listing_info', 3, 'căn thứ 2 nuôi chó được không', { intent: ['ask_listing_info'], refs: [1], noKeys: ['pet'], noGoals: ['search'] }, LIST),
  fresh('ask_listing_info', 1, 'căn 2 có ban công không vậy', { intent: ['ask_listing_info'], refs: [1], noGoals: ['search', 'book'] }, LIST),
  fresh('ask_listing_info', 2, 'tiền điện nước căn đầu tính sao', { intent: ['ask_listing_info'], refs: [0], noGoals: ['search'] }, LIST),
  fresh('ask_listing_info', 3, 'căn thứ ba có máy giặt riêng chưa', { intent: ['ask_listing_info'], refs: [2], noGoals: ['search'] }, LIST),
  // a listing named by its owner (the model is told the owners), and a question asked of the whole list
  dev('ask_listing_info', 4, 'căn 2pn bình thạnh của a Phúc có cho nuôi pet k', { intent: ['ask_listing_info'], refs: [0], noGoals: ['search', 'book'], noKeys: ['areas', 'bedrooms', 'pet'] }, OWNED),
  dev('ask_listing_info', 5, 'căn nào cho nuôi thú cưng nữa?', { intent: ['ask_listing_info'], goals: ['list'], noGoals: ['search'], noKeys: ['pet'] }, { ...OPEN, owners: OWNED.owners }),
  fresh('ask_listing_info', 4, 'bên chị Lan có chỗ để xe không', { intent: ['ask_listing_info'], refs: [1, 2], noGoals: ['search', 'book'] }, OWNED),
  fresh('ask_listing_info', 5, 'mấy căn này căn nào có thang máy', { intent: ['ask_listing_info'], goals: ['list'], noGoals: ['search'] }, LIST),
  // how the listing is pointed at (hand test 23/12: the model said "the whole list" for an owner's listing, and wrote the open listing's number as a position)
  dev('ask_listing_info', 6, 'căn 7.5 tr của a Phúc có cho nuôi pet k', { intent: ['ask_listing_info'], refs: [0], noGoals: ['search', 'list', 'book'], noKeys: ['budget_max_vnd', 'pet'] }, OWNED),
  dev('select', 5, 'lấy căn này đi', { intent: ['select', 'book'], by: ['current'], noIndex: true, noGoals: ['search'] }, { ...OWNED, focus: 1, recent: ['căn của a Phúc á'] }),
  fresh('ask_listing_info', 6, 'nó có ban công không', { intent: ['ask_listing_info'], by: ['current'], noIndex: true, noGoals: ['search', 'list'] }, { ...OPEN, owners: OWNED.owners }),
  fresh('ask_listing_info', 7, 'cái căn ở Phú Nhuận rẻ rẻ đó có thang máy k', { intent: ['ask_listing_info'], noIndex: true, noGoals: ['search', 'list'], noKeys: ['areas'] }, { ...OWNED, focus: 3 }),
  fresh('select', 5, 'chốt căn bên chị Lan nha', { intent: ['select', 'book'], refs: [1, 2], noGoals: ['search'] }, OWNED),

  // ---- smalltalk: nothing to do with finding a home ----
  dev('smalltalk', 1, 'bạn là ai á', { intent: ['smalltalk'], noGoals: ['search'] }),
  dev('smalltalk', 2, 'Hát 1 bài hát đi', { intent: ['smalltalk', 'unknown'], noGoals: ['search'] }),
  fresh('smalltalk', 1, 'cảm ơn nha, để mình suy nghĩ thêm', { intent: ['smalltalk'], noGoals: ['search', 'book'] }, LIST),
  fresh('smalltalk', 2, 'bạn làm được những gì', { intent: ['smalltalk'], noGoals: ['search'] }),

  // ---- exclude: districts the user does not want ----
  dev('exclude', 1, '2 phòng ngủ dưới 12 triệu, ở đâu cũng được trừ Quận 7 với Thủ Đức', { exclude: ['Quận 7', 'Thủ Đức'], keys: ['bedrooms', 'budget_max_vnd'], values: { bedrooms: 2, budget_max_vnd: 12e6 } }),
  dev('exclude', 2, 'à mình không thích Gò Vấp luôn', { exclude: ['Gò Vấp'], noGoals: ['book'] }, LIST),
  fresh('exclude', 1, 'tìm 2 phòng ngủ tầm 12 triệu, né Gò Vấp ra giúp', { exclude: ['Gò Vấp'], keys: ['bedrooms', 'budget_max_vnd'], values: { bedrooms: 2 } }),
  fresh('exclude', 2, 'quận nào cũng được miễn không phải Quận 7', { exclude: ['Quận 7'] }),

  // ---- pet: which animal, read from how people actually say it ----
  dev('pet', 1, 'cần căn pet friendly cho cat', { keys: ['pet'], values: { pet: 'cat' } }),
  dev('pet', 2, 'nhà có nuôi chó, tìm căn Gò Vấp', { keys: ['pet', 'areas'], values: { pet: 'dog', areas: ['Gò Vấp'] } }),
  fresh('pet', 1, 'mình có 2 bé cún, cần chỗ cho nuôi', { keys: ['pet'], values: { pet: 'dog' } }),
  fresh('pet', 2, 'nhà không nuôi thú cưng gì hết', { keys: ['pet'], values: { pet: 'none' } }),

  // ---- status: is what I asked for done ----
  dev('status', 1, 'xong chưa á', { intent: ['ask_status'], noGoals: ['search', 'book'], noKeys: ['viewing_date'] }, BOOKED),
  fresh('status', 1, 'lịch xem của mình đặt được chưa', { intent: ['ask_status'], noGoals: ['search', 'book'] }, BOOKED),
  fresh('status', 2, 'tin nhắn gửi cho chủ nhà chưa vậy', { intent: ['ask_status'], noGoals: ['search', 'draft_message'] }, BOOKED),
  fresh('status', 3, 'vậy là hẹn được rồi đúng không', { intent: ['ask_status'], noGoals: ['search'] }, BOOKING),

  // ---- slots: is a day or an hour free for a viewing (not: is my booking done) ----
  // ---- from the real-model journeys of 24/12: readings that went to the nearest label ----
  dev('cancel', 1, 'mình bận rồi, hủy lịch đó giúp mình', { intent: ['cancel'], noGoals: ['search', 'book'] }, BOOKED),
  fresh('cancel', 1, 'thôi không đi xem căn đó nữa đâu, bỏ lịch giùm mình', { intent: ['cancel'], noGoals: ['search', 'book'] }, BOOKED),
  fresh('cancel', 2, 'cho mình huỷ cái hẹn thứ 7 nha', { intent: ['cancel'], noGoals: ['search', 'book'] }, BOOKING),
  dev('book', 5, 'qua xem căn đầu tiên thứ 7 này được không', { intent: ['book', 'select'], goals: ['book'], keys: ['viewing_date'], refs: [0], noGoals: ['search'] }, LIST),
  fresh('book', 5, 'chủ nhật mình ghé coi căn này được hông', { intent: ['book'], goals: ['book'], keys: ['viewing_date'], noGoals: ['search'] }, OPEN),
  // hand test 24/12: asking for the owner's number got the general facts of the listing; "how do I book" was read as a question about it
  dev('contact', 1, 'xin sđt căn của a Long này đi', { intent: ['ask_listing_info'], topic: 'contact', refs: [0], noGoals: ['search', 'book'] }, { ...LIST, focus: 1, owners: ['Anh Long', 'Chị Lan', 'Chị Lan'] }),
  dev('contact', 2, 'lấy sđt cho t với', { intent: ['ask_listing_info'], topic: 'contact', noGoals: ['search'] }, OPEN),
  fresh('contact', 1, 'cho mình xin số chủ nhà căn 2 để gọi', { intent: ['ask_listing_info'], topic: 'contact', refs: [1], noGoals: ['search'] }, LIST),
  fresh('contact', 2, 'liên hệ chủ căn này kiểu gì ta', { intent: ['ask_listing_info'], topic: 'contact', by: ['current'], noIndex: true, noGoals: ['search'] }, OPEN),
  fresh('ask_listing_info', 8, 'căn đầu nhiêu một tháng vậy', { intent: ['ask_listing_info'], topic: 'price', refs: [0], noKeys: ['budget_max_vnd'], noGoals: ['search'] }, LIST),
  dev('book', 6, 'làm sao để đặt lịch với a này', { intent: ['book', 'select'], by: ['current'], noIndex: true, noGoals: ['search'] }, { ...OPEN, owners: OWNED.owners }),
  fresh('book', 6, 'muốn đặt lịch xem căn 2 thì làm thế nào', { intent: ['book', 'select'], refs: [1], noGoals: ['search'] }, LIST),
  dev('search', 5, 'vậy cho xem lại danh sách cũ', { intent: ['search', 'refine'], noKeys: ['areas', 'budget_max_vnd'] }, LIST),
  fresh('search', 5, 'cho mình coi lại mấy căn lúc nãy đi', { intent: ['search', 'refine'], noKeys: ['areas', 'viewing_date'] }, LIST),
  dev('pet', 3, 'có nuôi mèo nữa', { keys: ['pet'], values: { pet: 'cat' } }, OPEN),
  fresh('pet', 3, 'à nhà mình có thêm con chó nhỏ nha', { keys: ['pet'], values: { pet: 'dog' } }, OPEN),
  dev('slots', 1, 'CN còn lịch k?', { intent: ['ask_slots'], keys: ['viewing_date'], noGoals: ['search'] }, OPEN),
  fresh('slots', 1, 'căn này thứ 3 tuần sau còn trống giờ nào', { intent: ['ask_slots'], keys: ['viewing_date'], noGoals: ['search'] }, OPEN),
  fresh('slots', 2, 'căn đó có xem được buổi tối không', { intent: ['ask_slots'], noGoals: ['search'], noKeys: ['areas'] }, OPEN),
  fresh('slots', 3, 'ngày mai chủ nhà rảnh lúc nào vậy', { intent: ['ask_slots'], keys: ['viewing_date'], noGoals: ['search'] }, OPEN),

  // ---- shortcut: what the shortcut step reads today, given to the model instead ----
  dev('shortcut', 1, 'căn thứ 2 đi', { intent: ['select'], refs: [1], noGoals: ['search', 'book'] }, LIST),
  dev('shortcut', 2, 'Có căn nào mới không?', { intent: ['new_listings'], noKeys: ['areas'] }, LIST),
  dev('shortcut', 3, 'giá dưới 13tr', { intent: ['refine', 'edit_brief', 'search'], keys: ['budget_max_vnd'], noGoals: ['book'], values: { budget_max_vnd: 13e6 } }, LIST),
  fresh('shortcut', 1, 'căn 3 nha', { intent: ['select'], refs: [2], noGoals: ['search', 'book'] }, LIST),
  fresh('shortcut', 2, 'lấy căn đầu tiên', { intent: ['select'], refs: [0], noGoals: ['search'] }, LIST),
  fresh('shortcut', 3, 'có tin mới chưa bạn', { intent: ['new_listings'] }, LIST),
  fresh('shortcut', 4, '2 phòng ngủ thôi', { intent: ['refine', 'edit_brief', 'search'], keys: ['bedrooms'], noGoals: ['book'], values: { bedrooms: 2 } }, LIST),
  fresh('shortcut', 5, 'ngân sách 9tr', { intent: ['refine', 'edit_brief', 'search'], keys: ['budget_max_vnd'], values: { budget_max_vnd: 9e6 } }, LIST),

  // ---- not_booking: a booking is mentioned but not asked for ----
  dev('not_booking', 1, 'mình đã đặt lịch căn nào chưa', { noGoals: ['book', 'search'], noKeys: ['viewing_date'] }, LIST),
  dev('not_booking', 2, 'khoan đặt lịch đã, để mình hỏi vợ', { noGoals: ['book', 'search'] }, OPEN),
  fresh('not_booking', 1, 'lịch xem nhà của mình là hôm nào vậy', { noGoals: ['book', 'search'] }, LIST),
  fresh('not_booking', 2, 'thôi chưa cần hẹn chủ nhà đâu', { noGoals: ['book', 'search'] }, OPEN),
];
