# Handover — Task 11: Phát hiện chỗ chưa rõ và chọn câu hỏi + `copy.ts`

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `12ec608` | `copy.ts` (câu chữ cố định) |
| `ecbbb78` | clarify: detect + pick |

## Mục tiêu
Phát hiện chỗ chưa rõ bằng rule (spec §6.1) và chọn **đúng một câu hỏi** mỗi lượt theo thứ tự ưu tiên (spec §6.2), với nút bấm nhanh lấy từ dữ liệu thật. Gom mọi câu chữ cố định hiển thị cho user vào `server/src/core/reply/copy.ts`.

## File
| File | Vai trò |
|---|---|
| `server/src/core/reply/copy.ts` | `COPY`, `CRITERION_LABEL`, `fill()`, type `CopyKey` |
| `server/src/core/reply/copy.test.ts` | 5 test: câu của plan đúng nguyên văn, mỗi template tối đa 1 dấu `?`, không câu nào có "trong ngân sách" |
| `server/src/core/clarify/detect.ts` | `detectAmbiguities`, `REQUIRED_FOR_SEARCH`, `REQUIRED_FOR_BOOK`, `AMBIGUITY_PRIORITY`, type `Ambiguity`, `AmbiguityKind`, `DetectInput` |
| `server/src/core/clarify/pick.ts` | `pickQuestion`, type `OptionSource`, `Question` |
| `server/src/core/clarify/clarify.test.ts` | 23 test (6 theo plan + 17 ca biên) |

## Interface
```ts
import { detectAmbiguities, REQUIRED_FOR_SEARCH, REQUIRED_FOR_BOOK, AMBIGUITY_PRIORITY, type Ambiguity } from './core/clarify/detect';
import { pickQuestion, type OptionSource, type Question } from './core/clarify/pick';
import { COPY, CRITERION_LABEL, fill, type CopyKey } from './core/reply/copy';

type AmbiguityKind = 'conflict'|'missing_required'|'unclear_reference'|'vague_intent'|'vague_value'|'stale_criterion';
type Ambiguity = { kind: AmbiguityKind; key?: string; raw?: string };
detectAmbiguities(i: { brief: Brief; required: BriefKey[]; unresolvedRefs: string[]; lastResultsCount: number;
                       vague: { key: string; raw: string }[]; intentUnknown: boolean }): Ambiguity[]
REQUIRED_FOR_SEARCH = ['areas','budget_max_vnd','bedrooms'];  REQUIRED_FOR_BOOK = ['viewing_date','viewing_time']

type OptionSource = { brief: Brief; areasWithListings: string[]; priceQuantiles: [number, number, number];
  bedroomValues: number[]; slots: string[]; lastResults: string[]; prune?: (key: string) => number;
  dates?: string[];                       // thêm: ngày cụ thể cho "cuối tuần" ([date, alt_date] của resolveDateTime)
  placeName?: (id: string) => string };   // thêm: tên hiển thị của landmark
type Question = { id: string; kind: string; key?: string; text: string; options: { label: string; value: string }[] };
pickQuestion(as: Ambiguity[], data: OptionSource): Question | null

fill(template: string, vars: Record<string, string | number>): string   // thay {name}; placeholder lạ giữ nguyên
```

**Câu hỏi và `options[].value` theo loại** (orchestrator dùng `value` để áp quick reply):

| Loại / key | Câu (`COPY`) | value |
|---|---|---|
| `conflict:budget_max_vnd` | `conflict_budget` (hiện cả 2 mức qua `formatVnd`) | `'old'` / `'new'` → `resolveConflict(brief, key, value, now)` |
| `conflict:<key khác>` | `conflict_generic` | `'old'` / `'new'` |
| `missing_required:areas` | `missing_areas` | tên khu vực (từ `areasWithListings`) |
| `missing_required:budget_max_vnd` | `missing_budget` | `String(vnd)` (phân vị, bỏ trùng, tăng dần) |
| `missing_required:bedrooms` | `missing_bedrooms` | `String(n)` (khác nhau, tăng dần) |
| `missing_required:viewing_time` | `missing_time` (có slot) / `missing_time_none` (không có slot, không có option) | ISO slot |
| `missing_required:viewing_date` | `missing_date` | `YYYY-MM-DD` (các ngày có slot trống) |
| `missing_required:<khác>` | `missing_generic` | — |
| `unclear_reference` | `unclear_ref` (`n` = `lastResults.length`) / `unclear_ref_empty` | listing id / `'search'` |
| `vague_intent` | `vague_intent` | `'search'`,`'compare'`,`'book'`,`'draft_message'` |
| `vague_value:viewing_date` + "cuối tuần" | `vague_weekend` | ngày trong `dates`, nếu không có thì `'thứ 7'`/`'chủ nhật'` (cụm thô, đưa lại cho `resolveDateTime`) |
| `vague_value:viewing_date` khác | `vague_date` | `dates` hoặc ngày của slot |
| `vague_value:budget_*` | `vague_budget` (trích `raw`) | `String(vnd)` |
| `vague_value:viewing_time` | như `missing_required:viewing_time` | ISO slot |
| `vague_value:<khác>` | `vague_generic` | — |
| `stale_criterion:<key>` | `stale_confirm` (`label` = "Nhãn: giá trị", `date` = dd/mm/yyyy giờ VN) | `'confirm'` → `confirmCriterion` · `'remove'` → `removeCriterion` |

`id` = `${kind}:${key ?? ''}` (ví dụ `unclear_reference:`).

**Các export của `COPY`:**
- Câu hỏi: `conflict_budget`, `conflict_generic`, `missing_areas`, `missing_budget`, `missing_bedrooms`, `missing_time`, `missing_time_none`, `missing_date`, `missing_generic`, `unclear_ref`, `unclear_ref_empty`, `vague_intent`, `vague_weekend`, `vague_date`, `vague_budget`, `vague_generic`, `stale_confirm`
- Nhãn nút: `opt_still_right`, `opt_remove_criterion`, `opt_search_now`, `opt_listing`, `opt_saturday`, `opt_sunday`, `opt_intent_search`, `opt_intent_compare`, `opt_intent_book`, `opt_intent_message`
- Hiển thị giá trị: `value_bedrooms`, `value_size`, `pet_cat`, `pet_dog`, `pet_both`, `pet_none`
- Nhãn tin và thông báo: `label_stale_price`, `label_maybe_dup`, `label_merged`, `label_pet_unknown`, `distance`, `no_place`, `assumption_prefix`, `llm_degraded`

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/clarify server/src/core/reply` | **28 passed** (clarify 23, copy 5) |
| `npm test` | **17 files, 178 passed** (gồm cả Task 10) |
| `npm run typecheck` | sạch |

Ca biên đã test: câu mơ hồ khi Brief trống → đúng 1 câu hỏi về khu vực; conflict của key khác ngân sách vẫn hiện cả 2 giá trị; `areas` được thay bằng `landmark`; tiêu chí đang conflict không bị coi là thiếu; giá trị rỗng/`missing` coi là thiếu; quantile trùng bị bỏ; không có slot thì không bịa option; "cuối tuần" có/không có `dates`; tiêu chí stale; ưu tiên khi `prune` hoà điểm; mọi tổ hợp ambiguity chỉ ra 1 câu với đúng 1 dấu `?`, kể cả khi `raw` của user chứa `?`.

## Lệch so với plan (rulings)
1. **Thêm loại `stale_criterion`, ưu tiên thấp nhất.**
   - Vì sao: spec §4.2 yêu cầu nhắc xác nhận lại tiêu chí stale bằng một câu, và plan đã có copy `stale_confirm`, nhưng danh sách kind của plan không có loại này. Đặt cuối để không chen trước câu quan trọng hơn (tối đa 1 câu/lượt).
   - Sai thì mất gì: bỏ khỏi `AMBIGUITY_PRIORITY` và vòng lặp cuối của `detectAmbiguities`.
2. **`OptionSource` có thêm 2 field tuỳ chọn `dates` và `placeName`.** `pickQuestion` không có `now` nên không tự tính được ngày cho "cuối tuần"; orchestrator truyền `[date, alt_date]` của `resolveDateTime`. Thiếu thì dùng nút "Thứ 7"/"Chủ nhật". `placeName` để không hiện id thô của landmark.
3. **`value` của option có quy ước cố định** (bảng ở trên): `'old'/'new'` cho conflict, `'confirm'/'remove'` cho stale, tên intent cho `vague_intent`. Không có trong plan; Task 17 phải dùng đúng quy ước này.
4. **`lastResultsCount` hiện chưa được dùng trong `detectAmbiguities`**; số căn trong câu `unclear_ref` lấy từ `OptionSource.lastResults.length` để khớp với các nút. Giữ tham số cho đúng interface.
5. **`missing_required` của `areas` được bỏ qua khi đã có `landmark`** (spec §4.2: "Có (hoặc `landmark`)").
6. **Câu và nút thêm ngoài danh sách của plan** (`conflict_generic`, `missing_*` dự phòng, `vague_*`, `unclear_ref_empty`, các `opt_*`, `value_*`, `pet_*`): cần để mọi kind đều có câu hỏi; tất cả nằm trong `copy.ts` theo AGENTS.md. Câu `unclear_ref_empty` dùng khi chưa có danh sách nào (plan chỉ có câu cho trường hợp đã có `n` căn).
7. **Cụm `raw` của user khi đưa vào câu hỏi** được bỏ dấu `?` và cắt 40 ký tự, để không thành 2 câu hỏi trong 1 lượt.
8. **`COPY.distance` không tự đổi dấu thập phân** (`fill(COPY.distance, { km: 2.4 })` → "≈ 2.4 km"). Task render tự định dạng `km` (ví dụ `2,4`) trước khi `fill`.

## Hạn chế
- `vague_intent` luôn đưa 4 lựa chọn cố định; chưa lọc theo ngữ cảnh (ví dụ chưa có kết quả thì "So sánh" vô nghĩa).
- `missing_generic`/`vague_generic` không có nút bấm.
- Câu `conflict_generic` với `areas` hiện danh sách nối bằng dấu phẩy.

## Task sau cần biết
- **Task 14 (nlu/normalizePatch):** `vague[]` (key + raw) đưa thẳng vào `detectAmbiguities`; `intent === 'unknown'` → `intentUnknown: true`.
- **Task 17 (orchestrator):**
  - Mỗi lượt: `detectAmbiguities` → `pickQuestion` → tối đa 1 block `question`, lưu vào `sessions.pending_question`. Các ambiguity còn lại nêu bằng `COPY.assumption_prefix`.
  - `required` = `REQUIRED_FOR_SEARCH` khi tìm, `REQUIRED_FOR_BOOK` khi đặt lịch.
  - `prune(key)` = số ứng viên bị loại nếu biết tiêu chí đó (đếm bằng code).
  - `slots` = `availableSlots(...)` của căn đang xét; `areasWithListings` = các `area` có tin `active`; `priceQuantiles` = phân vị 25/50/75 trong khu vực.
  - Quick reply: áp `value` theo bảng ở trên, `source: 'quick_reply'`.
- **Task 14/17 (render):** mọi câu cố định lấy từ `COPY` + `fill`; nhãn tiêu chí dùng `CRITERION_LABEL`. Không có câu nào nói "trong ngân sách" (test chặn).
