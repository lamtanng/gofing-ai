# Handover — Task 12: Planner (template DAG)

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `343838d` | validate (`validatePlan`, `PLAN_TOOLS`, `topoOrder`) |
| `ae4766a` | blocks + build (`BLOCKS`, `BLOCK_BUDGETS`, `buildPlan`) |

## Mục tiêu
Sinh kế hoạch DAG nhiều bước bằng code (0 token) từ `goals[]` của nlu/rule, đúng schema subtask §8.2 và đúng plan mẫu §8.4, kèm bộ kiểm tra dùng được cho cả plan do model đề xuất (fallback §8.1).

## File
| File | Vai trò |
|---|---|
| `server/src/core/planner/blocks.ts` | Các khối bước dùng lại được (`BLOCKS`), `BLOCK_ORDER`, `BLOCK_BUDGETS`, `DEFAULT_SHORTLIST_N`, `RISKS`, `ON_BUDGET_PRESSURE`, `RESERVE_PCT` |
| `server/src/core/planner/build.ts` | `buildPlan`, type `PlannedSubtask` |
| `server/src/core/planner/validate.ts` | `validatePlan`, `PLAN_TOOLS` (whitelist tool), `topoOrder` |
| Test | `planner.test.ts` (20), `validate.test.ts` (11) |

## Interface công khai
```ts
buildPlan(i: { task_id: string; goals: string[]; nluCall?: { call_id: string; tokens: number }; newId?: () => string }): Plan | null
validatePlan(p: Plan): { ok: true } | { ok: false; errors: string[] }   // không bao giờ throw
BLOCK_BUDGETS = { nlu: {700, 200, 1, 8000}, composer: {900, 450, 1, 12000} }   // input, output, model_calls, timeout_ms
DEFAULT_SHORTLIST_N = 3
PLAN_TOOLS: readonly string[]          // mọi tool mà plan được phép nêu; không có book_viewing/send_message
topoOrder(ids: Set<string>, deps: Map<string, string[]>): string[] | null
type PlannedSubtask = Subtask & { call_ids?: string[] }
```

## Ánh xạ goal → khối
| Goal | Khối (thứ tự chuẩn) |
|---|---|
| luôn có | `nlu` (S1, `model:nlu`), `brief_update` (S2, `code:brief`) |
| `search` (hoặc có `rank`) | `search` (`code:search`) |
| `rank:N` (hoặc có `search` + goal phía sau) | `rank` (`code:rank`, `args.n = N`) |
| `distance[:landmark]` | `distance` (`code:geo`) |
| `book[:target]` | `slots`, `decide`, `gate_book` |
| `draft_message[:target]` | `compose` (so sánh + tin nhắn), `gate_message` |
| `compare` (không có `draft_message`) | `compose` chỉ phần `compare` |

- Đánh id S1… theo thứ tự chuẩn `BLOCK_ORDER`; plan đầy đủ ra đúng S1…S10 như §8.4 (đã in thử và đối chiếu từng `inputs`, `depends_on`, `done_when`, `budget`).
- Phụ thuộc và input dùng "khối gần nhất có mặt": ví dụ không có `distance` thì `decide` chỉ chờ `slots`; không có `decide` thì `compose` chờ `distance` hoặc `rank`.
- `total_budget`: `input_tokens`, `output_tokens`, `timeout_ms` = tổng × 1.2 rồi làm tròn; `model_calls` = tổng (không cộng dự phòng); `reserve_pct: 20`. Plan mẫu: 1920 / 780 / 2 / 25680.
- `parallel_groups` = các tầng (theo độ sâu DAG) có ≥ 2 nút; `sync_points` = nút có ≥ 2 phụ thuộc.
- `risks` và `replan_triggers` chỉ gồm mục ứng với khối có trong plan, id thay theo plan (ví dụ `S3.count < N`).
- Mọi subtask có `status: 'pending'`, `tokens_used: 0`. Có `nluCall` → S1 `status: 'done'`, `tokens_used = tokens`, `call_ids: [call_id]`.

## `validatePlan` kiểm tra gì
- Đủ trường bắt buộc §8.2 và đúng kiểu; `agent` ∈ `code:<x>` | `model:nlu` | `model:composer` | `gate`.
- Id không trùng; `depends_on` trỏ tới id có thật, không tự phụ thuộc; **không có vòng** (Kahn).
- `inputs.from` chỉ là `brief`, `turn` hoặc `subtask:<id>` nằm **phía trên** (tổ tiên bắc cầu).
- Tool phải nằm trong `PLAN_TOOLS`; nút model không có tool; chỉ nút `gate` được dùng `gate.createConfirmation`.
- `needs_confirmation === true` **đúng và chỉ** với nút `gate`.
- Nút không phải model có budget 0 token, 0 lần gọi.
- `total_budget` ≥ tổng budget các subtask ở cả 4 chiều; `parallel_groups`/`sync_points` trỏ tới nút có thật (sync node phải nằm dưới mọi nút `after`).
- Input rác (null, số, mảng rỗng…) → `{ ok:false }`, không throw.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/planner` | **31 passed** (planner 20, validate 11) |
| `npm test` | 201/201 |
| `npm run typecheck` | sạch |

Ngoài 7 test của plan, có thêm: đối chiếu từng trường với §8.4; `rank:N` lan tới args/goal/trigger; N sai → mặc định; `compare` không có `draft_message`; `draft_message` không có `book`; `book` không có `distance`; book/draft cho tin tham chiếu (`ref:2`) không có search; goal trùng/lạ bị bỏ khi đếm ngưỡng 2; **mọi tổ hợp con** của 6 loại goal đều cho plan hợp lệ (hoặc null) và id liên tục; công thức tổng budget.

## Lệch so với plan (rulings)
1. **Tách test thành `planner.test.ts` + `validate.test.ts` và 2 commit** (validate trước, blocks+build sau) theo luật commit theo module. *Sai thì mất gì:* không.
2. **`timeout_ms` tổng = tổng × 1.2** (đúng chữ của plan), không phải critical path. Plan mẫu ra 25680 thay vì 30000 như JSON minh hoạ ở §8.4 (§8.4 cũng ghi 2600/800/3 là số ước lượng; test của plan chốt 1920/780/2). *Sai thì mất gì:* timeout tổng rộng hơn critical path (an toàn), executor Task 16 nên dùng timeout từng nút.
3. **Câu chữ `goal` và `risks` viết chung chung**, bỏ chi tiết của nhiệm vụ mẫu ("tới mốc quận 1", "thứ 7", "3 căn" → `${n} căn`). Lý do: luật không hard-code dữ kiện mẫu.
4. **Tự thêm khối khi cần:** có `rank` thì thêm `search`; có `search` và goal phía sau (distance/compare/book/draft) mà thiếu `rank` thì thêm `rank` với `DEFAULT_SHORTLIST_N = 3`. Không có `search` (ví dụ `book:ref:2`) thì các bước lấy tin từ `turn.refs`. *Sai thì mất gì:* nếu orchestrator muốn hành vi khác cho câu "đặt lịch căn thứ 2", chỉ cần đổi `selectBlocks`.
5. **Goal lạ/trùng bị bỏ**, ngưỡng "≥ 2 goal" đếm trên goal hợp lệ, khác loại. `rank:N` giới hạn 1…10.
6. **Thêm trường `call_ids` vào S1** (qua type cục bộ `PlannedSubtask`, không sửa contract) để export liên kết lần gọi nlu với S1. **Đề nghị đổi contract:** thêm `call_ids?: string[]` vào `Subtask` trong `shared/src/contracts/plan.ts`.
7. **`done_when.args` có thêm trường** so với §8.4: `decide` có `target`; `compose` có `parts` (`['compare','message']` | `['compare']` | `['message']`) và `target`. `max_chars` 900 / 600 / 400 theo phần. Khi chỉ có `message` thì `mentions_ids: false`.
8. **Khối cập nhật Brief tên `brief_update`** (id S2) để phân biệt nguồn `brief` (Brief đã lưu) với `subtask:S2`, đúng như §8.4 (S3, S6 đọc từ `subtask:S2`).
9. **`intent`** ghép từ goal: `search` / `compare` / `book` / `draft` nối bằng `_` (plan mẫu ra `search_compare_book_draft` như §8.4).
10. **`randomUUID` trong core** cho `plan_id` (plan yêu cầu), có `newId` để test tất định. Không dùng `Date.now()`, DB hay fetch.

## Hạn chế
- Chưa có model planner fallback (§8.1, intent không có template); `validatePlan` đã sẵn để kiểm output của nó.
- Không kiểm tra `output_schema.$ref` có tồn tại; tên `$ref` chỉ là nhãn cho executor.
- `PLAN_TOOLS` phải khớp với tên tool của registry Task 16; nếu Task 16 đặt tên khác thì sửa một chỗ này.

## Task sau cần biết
- **Task 16 (executor):** chạy theo `depends_on`; `parallel_groups` chỉ để hiển thị/log. Handler được khoá theo **id** subtask (`S1`…), id thay đổi theo goal, nên map handler theo `agent` (+ `done_when.args.action` cho gate, `done_when.args.parts` cho composer) rồi dựng bảng theo id. S1 có `status: 'done'` thì bỏ qua, không chạy lại nlu.
- **Task 17:** gọi `buildPlan({ task_id: telemetry.ctx().task_id, goals, nluCall: { call_id, tokens: input+output } })`, rồi `validatePlan` trước khi lưu/chạy (plan template luôn hợp lệ, nhưng giữ cổng này). S9/S10 là 2 nút `gate` — nút `send_message` (`gate_message`) tạo thẻ với `linked_to` = thẻ booking.
- **Task 18 (export):** `subtasks[].token_budget` lấy `budget.input_tokens + budget.output_tokens`; `tokens_used` có sẵn trên từng subtask.
