# Handover — Task 10: State machine của Search Brief + brief repo

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `615e725` | state machine + summary |
| `7ea31cc` | brief repo |

## Mục tiêu
Nhớ tiêu chí của user bằng code, theo đúng luật chuyển trạng thái ở spec §4.2: `inferred` không bao giờ tự thành `confirmed`, giá trị mới mâu thuẫn với giá trị đã chốt thì không ghi đè mà lưu `pending_conflict`, tiêu chí chốt quá 14 ngày thành `stale`. Brief bền qua phiên (SQLite).

## File
| File | Vai trò |
|---|---|
| `server/src/core/brief/stateMachine.ts` | Code thuần: `applyPatch`, `confirmCriterion`, `resolveConflict`, `removeCriterion`, `refreshStale`, `sameValue`, `STALE_AFTER_MS` |
| `server/src/core/brief/summary.ts` | `briefSummary(brief)`: một dòng ngắn gửi nlu |
| `server/src/core/brief/stateMachine.test.ts` | 23 test (8 theo plan + 15 ca biên) |
| `server/src/infra/repos/brief.ts` | `createBriefRepo(db)`: **repo duy nhất** sở hữu bảng `brief_criteria` và `user_state` |
| `server/src/infra/repos/brief.repo.test.ts` | 8 test |

## Interface
```ts
import { applyPatch, confirmCriterion, resolveConflict, removeCriterion, refreshStale, sameValue, STALE_AFTER_MS } from './core/brief/stateMachine';
import { briefSummary } from './core/brief/summary';
import { createBriefRepo, type BriefRepo, type UserState } from './infra/repos/brief';

applyPatch(brief: Brief, items: BriefPatchItem[], now: Date): { brief: Brief; changed: BriefKey[]; conflicts: BriefKey[] }
confirmCriterion(brief: Brief, key: BriefKey, now: Date): Brief          // inferred|stale → confirmed; còn lại trả nguyên
resolveConflict(brief: Brief, key: BriefKey, choice: 'old'|'new', now: Date): Brief
removeCriterion(brief: Brief, key: BriefKey): Brief                       // xoá key khỏi map (missing = không có key)
refreshStale(brief: Brief, now: Date): Brief                             // confirmed và now − confirmed_at > 14 ngày → stale
sameValue(a: unknown, b: unknown): boolean                               // mảng so như tập hợp
STALE_AFTER_MS = 14 * 86400e3
briefSummary(brief: Brief): string
// 'areas=Bình Thạnh|Phú Nhuận(c); budget_max=12tr(c); br=2(c); pet=cat(c); landmark=P01(i)'

const repo = createBriefRepo(db);
repo.load(user_id): Brief                          // user chưa có → {}
repo.save(user_id, brief): void                    // thay toàn bộ brief, nguyên tử
repo.clear(user_id): void                          // "Xoá toàn bộ trí nhớ": brief + seen_ids + last_search_at
repo.getState(user_id): { seen_ids: string[]; last_search_at: string | null }
repo.recordSearch(user_id, shown_ids: string[], at: string): void   // hợp seen_ids (sắp xếp) + đặt last_search_at
repo.clearSeenAll(): void                          // Import replace: xoá seen_ids của mọi user, giữ brief
```

**Bảng chuyển trạng thái của `applyPatch`** (mỗi item, theo thứ tự):

| Trạng thái hiện tại | Item `explicit` | Item `inferred` |
|---|---|---|
| chưa có / `missing` | → `confirmed`, `confirmed_at = now` | → `inferred` |
| `inferred` | → `confirmed` (ghi đè, không conflict) | khác giá trị → ghi đè, vẫn `inferred`; trùng → không đổi |
| `confirmed`, cùng giá trị | không đổi (nếu đang có `pending_conflict` thì xoá nó = user giữ giá trị cũ) | không đổi |
| `confirmed`, khác giá trị | giữ giá trị, đặt `pending_conflict {value, raw?, at}`, key vào `conflicts`. Nguồn `brief_editor`/`quick_reply` thì ghi đè thẳng | **bỏ qua** (không ghi đè, không conflict) |
| `stale` | cùng giá trị → `confirmed` lại; khác → ghi đè thành `confirmed` | bỏ qua |

- `changed` = các key có thay đổi thật. Không đổi gì thì trả lại **đúng object brief cũ**.
- `conflicts` = các key đang có `pending_conflict` do item trong lần gọi này.
- Mọi hàm đều thuần, không sửa brief đầu vào.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/brief server/src/infra/repos` | **35 passed** (state machine 23, brief repo 8, các repo cũ 4) |
| `npm test` | xem handover Task 11 (chạy chung cuối cùng) |
| `npm run typecheck` | sạch |

## Lệch so với plan (rulings)
1. **Test `resolve conflict` viết lại phần `pending_conflict: undefined`.**
   - Quyết: dùng `toMatchObject({ value, status })` + `expect(c.pending_conflict).toBeUndefined()`.
   - Vì sao: `toMatchObject({ x: undefined })` của Vitest đòi property tồn tại; code xoá hẳn key thì đúng nghĩa hơn là để `undefined`.
   - Sai thì mất gì: không mất gì, ý nghĩa test giữ nguyên.
2. **Nguồn `brief_editor` và `quick_reply` ghi đè giá trị confirmed, không tạo conflict.**
   - Vì sao: user chọn giá trị trên một control đang hiện giá trị hiện tại, nên không có gì để hỏi lại. Câu hỏi conflict chỉ cho giá trị đến từ câu chat.
   - Sai thì mất gì: nếu muốn quick reply cũng phải qua conflict, chỉ cần bỏ `quick_reply` khỏi `DIRECT_SOURCES`.
   - Lưu ý: nút trả lời câu hỏi conflict phải gọi `resolveConflict`, không đi qua `applyPatch`.
3. **Giá trị explicit mới trên tiêu chí `stale` → ghi đè thành `confirmed`, không conflict.**
   - Vì sao: tiêu chí stale vốn đang chờ xác nhận lại; user nói giá trị mới chính là câu trả lời. Hỏi "trước bạn chốt X" sau hơn 14 ngày gây phiền.
   - Sai thì mất gì: nếu BTC coi stale vẫn là confirmed, đổi 1 dòng trong `step()` để stale đi chung nhánh confirmed.
4. **Item `inferred` khác giá trị với tiêu chí confirmed/stale bị bỏ qua** (không ghi đè, không conflict). Spec chỉ nói về "giá trị mới mâu thuẫn", mình hiểu là giá trị user nói rõ; giả định không được lật giá trị đã chốt.
5. **Nhắc lại giá trị confirmed khi đang có `pending_conflict`** → xoá pending, làm mới `confirmed_at` (coi như chọn "giữ mức cũ").
6. **`areas` so như tập hợp** (`sameValue`): đổi thứ tự khu vực không tạo conflict.
7. **Exactly 14 ngày chưa stale** (so sánh `>`), giống luật 30 ngày của giá cũ. Tiêu chí `inferred` không bao giờ thành stale.
8. **Repo có thêm `getState`, `recordSearch`, `clearSeenAll`**, vì `brief` repo là chủ duy nhất của bảng `user_state` (seen_ids, last_search_at cho "có căn mới không?" ở spec §4.3 và Import replace ở §17.7). `clear(user_id)` xoá cả brief lẫn user_state.
9. **`save` dùng `SAVEPOINT`** thay vì `tx()` (BEGIN IMMEDIATE) để không vỡ khi orchestrator đã mở transaction bên ngoài.
10. **Summary:** tiền ≥ 1 triệu ghi `12tr`/`8.5tr`, dưới 1 triệu ghi `500k`; `size_min=50m2`; `date=YYYY-MM-DD`; `time=HH:mm` hoặc `13:00-18:00` (dải giờ). Thứ tự theo `BRIEF_KEYS`. `pending_conflict` không đưa vào summary.

## Hạn chế
- `refreshStale` phải được gọi chủ động (orchestrator gọi đầu mỗi lượt sau khi load); repo không tự chuyển trạng thái.
- `viewing_date` đã qua không tự bị xoá hay đánh dấu; Task 17 tự xử lý nếu cần.
- Không kiểm tra kiểu của `value` theo key (đó là việc của `normalizePatch` ở Task 14).

## Task sau cần biết
- **Task 11 (clarify):** `pending_conflict` → ambiguity `conflict`; tiêu chí `stale` → câu `stale_confirm` (nút "Vẫn đúng" gọi `confirmCriterion`).
- **Task 14 (`normalizePatch`)** sinh `BriefPatchItem` rồi đưa vào `applyPatch`; `raw` nên là cụm gốc đã qua `scrubPii`.
- **Task 17 (orchestrator):** mỗi lượt `load → refreshStale → applyPatch → save`. Nút trả lời câu hỏi conflict: `resolveConflict(brief, key, 'old'|'new', now)`. Sau mỗi lần search: `recordSearch(user_id, ids, now.toISOString())`.
- **Task 18 (Brief API/Reset/Import):** sửa trong màn Brief dùng `source: 'brief_editor'`; xoá tiêu chí dùng `removeCriterion`; "Xoá toàn bộ trí nhớ" dùng `repo.clear`; Import replace gọi `repo.clearSeenAll()`.
