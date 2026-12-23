# Handover — Task 9: Lọc, xếp hạng, slot xem nhà

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `3702a2e` | `filter.ts`: lọc theo Brief, nhãn giá cũ / thú cưng chưa rõ, nới điều kiện có nhãn |
| `69d04a0` | `rank.ts`: xếp hạng theo §17.3, điểm thành phần, khoảng cách tới mốc |
| `134aa22` | `slots.ts`: slot còn trống theo ngày giờ Việt Nam |

## Mục tiêu
Tìm, lọc, xếp hạng và lấy slot hoàn toàn bằng code (0 token, tầng L3 của §9). Giữ đúng hai luật dễ bị loại: **tin giá cũ không bao giờ là "trong ngân sách"**, và **tin `pet=unknown` chỉ được bổ sung khi có ít hơn 3 kết quả, kèm nhãn**.

## File
| File | Vai trò |
|---|---|
| `server/src/core/search/filter.ts` | `filterListings`, `filterWithFallback`, `isStalePrice`, hằng số, type `Candidate`, `FilterOptions`, `Relaxation` |
| `server/src/core/search/rank.ts` | `rankCandidates`, `WEIGHTS_WITH_LANDMARK`, `WEIGHTS_NO_LANDMARK`, `PENALTIES`, type `Ranked` |
| `server/src/core/search/slots.ts` | `availableSlots`, `slotsOnFirstDate`, `bookingKey` |

Cả ba đều là code thuần. Thời gian nhận qua tham số `now`.

## Interface công khai
```ts
import { filterListings, filterWithFallback, isStalePrice, STALE_PRICE_DAYS, BUDGET_RELAX_TOLERANCE,
  PET_UNKNOWN_MIN_RESULTS, type Candidate, type Relaxation } from '../search/filter';
import { rankCandidates, WEIGHTS_WITH_LANDMARK, WEIGHTS_NO_LANDMARK, PENALTIES, type Ranked } from '../search/rank';
import { availableSlots, slotsOnFirstDate, bookingKey } from '../search/slots';

type Candidate = { listing: Listing; stale_price: boolean; budget_status: 'within'|'unconfirmed'|'over'; pet_unknown: boolean };
type Ranked = Candidate & { score: number; parts: Record<string, number>; distance?: { km: number; minutes: number; place_id: string } };
type Relaxation = 'pet_unknown' | 'budget_tolerance';

filterListings(ls: Listing[], brief: Brief, now: Date, opts?: { includePetUnknown?: boolean; budgetTolerance?: number }): Candidate[]
filterWithFallback(ls: Listing[], brief: Brief, now: Date): { candidates: Candidate[]; relaxed: Relaxation[] }
isStalePrice(priceUpdatedAt: string, now: Date): boolean      // > 30 ngày lịch +07:00
rankCandidates(cs: Candidate[], landmark?: Place): Ranked[]
availableSlots(l: Listing, date: string | null, now: Date, booked: Set<string>): string[]
slotsOnFirstDate(l: Listing, dates: (string|null|undefined)[], now: Date, booked: Set<string>): { date: string; slots: string[] } | null
bookingKey(listingId: string, slot: string): string            // `${listing_id}|${slot}`
```

## Quy tắc
**Lọc (`filterListings`)** — giữ nguyên thứ tự đầu vào.
- Chỉ dùng tiêu chí có `status !== 'missing'` và `value != null`. Tiêu chí `inferred` và `stale` vẫn được dùng để tìm.
- `status` của tin so không phân biệt hoa thường với `active`.
- `areas` qua `matchArea` (chịu được "Q. Bình Thạnh", "Binh Thanh"…). Chấp nhận cả `string` lẫn `string[]`.
- `bedrooms` bằng đúng. `size_min_m2`: `size_m2 ≥ min`.
- Thú cưng: `cat` → `cat_ok|all_ok`; `dog` → `dog_ok|all_ok`; `both` → `all_ok`; `none` hoặc không có → mọi giá trị. Tin `unknown` chỉ lọt khi `includePetUnknown`, lúc đó `pet_unknown: true`. User không nuôi thú thì `pet_unknown` luôn `false`.
- Giá:

  | Giá cũ? | Điều kiện | Kết quả |
  |---|---|---|
  | Có | `price ≤ max` hoặc không có `max` | giữ, `unconfirmed` |
  | Có | `price > max` | loại (kể cả có tolerance) |
  | Không | `price ≤ max` hoặc không có `max` | `within` |
  | Không | `max < price ≤ max × (1 + tolerance)` | `over` |
  | Không | còn lại | loại |

- Giá cũ: `price_updated_at` (lấy 10 ký tự đầu) cách ngày hôm nay theo lịch +07:00 **hơn** 30 ngày. Đúng 30 ngày chưa cũ.

**Nới điều kiện (`filterWithFallback`)**, theo §7 và fallback của S3 trong §8.4:
1. Lọc chặt.
2. User có thú (`cat|dog|both`) và có ít hơn 3 kết quả → lọc lại với `includePetUnknown`. Có thêm tin thì ghi `'pet_unknown'` vào `relaxed`.
3. Vẫn 0 kết quả và có `budget_max_vnd` → lọc lại với `budgetTolerance = 0.05`. Có kết quả thì ghi `'budget_tolerance'`.

**Xếp hạng (`rankCandidates`)**, theo §17.3:
- Min-max trong tập ứng viên: giá thấp, gần mốc, diện tích lớn, `posted_at` mới thì điểm cao. Mọi giá trị bằng nhau (kể cả chỉ 1 ứng viên) thì điểm = 1.
- Có mốc: `0.40·price + 0.30·dist + 0.15·size + 0.15·fresh`. Không có mốc: `0.55·price + 0.25·size + 0.20·fresh`.
- Phạt: giá cũ `−0.15`, `pet_unknown` `−0.20`.
- `parts = { price, dist?, size, fresh, stale, pet_unknown }`. Bốn phần đầu là điểm 0..1 **chưa nhân trọng số**; `stale`, `pet_unknown` là giá trị phạt (0 hoặc âm). `score` và `parts` làm tròn 4 chữ số.
- `s_dist` dùng `km` đã làm tròn của `estimateRoute`. `distance = { km, minutes, place_id }` chỉ có khi truyền `landmark`.
- Hoà điểm: giá thấp hơn trước, rồi `id` tăng dần. Không sửa mảng đầu vào.

**Slot (`availableSlots`)**
- Chỉ slot **sau** `now` (bằng `now` thì loại), chưa có trong `booked` (key `listing_id|slot`, slot đúng chuỗi trong `viewing_slots`).
- `date` so với ngày lịch +07:00 của slot, nên slot ghi theo UTC vẫn đúng ngày.
- Kết quả theo thời gian tăng dần, bỏ trùng, bỏ chuỗi không parse được.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/search` | **4 files, 52 tests passed** (filter 26, rank 12, slots 9, features 5 có sẵn) |
| `npm test` | **18 files, 230 tests passed** |
| `npm run typecheck` | sạch |

Ca biên đáng chú ý: giá đúng 30 / 31 ngày, ranh giới nửa đêm +07:00; giá cũ vượt ngân sách bị loại kể cả có tolerance; giá cũ không bao giờ `within` kể cả khi không có ngân sách; `area` viết khác chính tả vẫn lọt, "Bình Tân" không lọt khi tìm "Bình Thạnh"; hoà điểm chính xác (0.40 = 0.40) thì giá thấp hơn đứng trước; slot ghi UTC.

## Lệch so với plan (rulings)
1. **Thêm `filterWithFallback`** (plan chỉ có `filterListings` với `opts`).
   - Vì sao: luật "unknown chỉ khi < 3 kết quả" và "budget +5% khi rỗng" (§7, fallback S3) là logic thuần. Để ở core thì test được, executor/orchestrator chỉ việc gọi. `filterListings` vẫn mặc định chặt, đúng test của plan.
   - Nếu sai: Task 16/17 có thể bỏ qua và tự gọi `filterListings` với `opts`. Không mất gì.
2. **`budget_min_vnd` không dùng để lọc.**
   - Vì sao: design không nêu; tin rẻ hơn mức min không bao giờ tệ hơn với người thuê; lọc thêm dễ ra 0 kết quả.
   - Nếu sai: thêm một dòng `if (min && price < min) continue` trong `filterListings`.
3. **`size_min_m2` là bộ lọc cứng** (plan không nhắc, design có tiêu chí này).
4. **Không có `budget_max_vnd` thì tin giá mới là `within`.** Kiểu `BudgetStatus` không có giá trị "không áp dụng". Tin giá cũ vẫn `unconfirmed`. **UI/composer chỉ nên hiện chữ "trong ngân sách" khi Brief có ngân sách.**
5. **`parts` chứa điểm chưa nhân trọng số + các khoản phạt**, key `price|dist|size|fresh|stale|pet_unknown`. Plan để `Record<string, number>` mà không nói rõ.
6. **Làm tròn `score` 4 chữ số** để hoà điểm ổn định (0.6 − 0.2 = 0.39999… vẫn hoà với 0.4).
7. **Thêm `slotsOnFirstDate` và `bookingKey`.** Handover Task 3 giao cho Task 9 xử lý `alt_date` khi `date` hết slot.
8. **`Candidate`, `Ranked`, `Relaxation` khai báo trong `filter.ts`/`rank.ts`**, đúng như plan ghi, chứ không trong `shared/src/contracts`. Xem mục "Đề xuất sửa hợp đồng".

## Đề xuất sửa hợp đồng (chưa sửa)
- `Candidate` và `Ranked` sẽ đi qua ranh giới module (tools registry, executor, orchestrator, composer card). Theo AGENTS.md, kiểu đi qua ranh giới nên nằm ở `shared/src/contracts` (ví dụ `listing.ts` hoặc file mới `search.ts`). Đề xuất chuyển nguyên văn hai type trên, cùng `Relaxation`, rồi cho `filter.ts`/`rank.ts` import lại. Không đổi hình dạng.

## Hạn chế
- Không lọc theo `viewing_time` (giờ/dải giờ). Lọc slot theo giờ là việc của bước chọn slot (Task 17).
- `posted_at` không parse được thì coi như cũ nhất (epoch).
- Phạt giá cũ không phụ thuộc giá cũ đến mức nào.

## Task sau cần biết
- **Task 16 (tools):** `search` = `filterWithFallback` → báo `relaxed` cho composer/assumptions; `rank:N` = `rankCandidates(...).slice(0, N)`; `distance:landmark` đã có sẵn trong `Ranked.distance` khi truyền `landmark` (place lấy từ `resolvePlace` của Task 7); `slots.available` = `availableSlots`.
- **Task 17 (orchestrator):** `booked` dựng từ bảng `bookings` bằng `bookingKey(listing_id, slot)`. Dùng `slotsOnFirstDate(l, [date, alt_date], now, booked)` cho "T7 này". Căn #1 hết slot đúng ngày thì **không tự đổi căn** (§17.5): `availableSlots(best, null, now, booked)[0]` là slot gần nhất của căn #1, so với căn #2 có slot đúng ngày, rồi hỏi 1 câu.
- **Task 6/`toView`:** `labels.stale_price`, `labels.budget_status`, `labels.pet_unknown` lấy thẳng từ `Candidate`; `distance` và `score` lấy từ `Ranked`.
- Không có copy hiển thị cho user trong task này. Nhãn ("giá có thể đã thay đổi", "chưa rõ thú cưng", "vượt ngân sách ~5%") thuộc `reply/copy.ts`.
