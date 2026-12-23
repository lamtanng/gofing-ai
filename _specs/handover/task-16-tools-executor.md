# Handover — Task 16: Tools registry và DAG executor

**Trạng thái:** ✅ Xong · **Commits:** `078141e` (executor + budget), `f1f4949` (commitLog repo), `30f6d37` (registry)

## Mục tiêu
Chạy plan dạng DAG: các nhánh độc lập chạy song song, đo ngân sách token, replan khi cần. Mọi tool có gắn mức rủi ro, và tool cam kết không thể bị gọi trực tiếp.

## File
| File | Vai trò |
|---|---|
| `server/src/app/executor/budget.ts` | `createBudget(total)`: `add(tokens)`, `used()`, `pressure(): 'ok'\|'compact'\|'exhausted'` (≥80% / ≥100%) |
| `server/src/app/executor/run.ts` | `runPlan(plan, handlers, { budget, onUpdate })`, `layersOf(subtasks)`; types `StepCtx`, `StepResult`, `Replan`, `RunStatus` |
| `server/src/app/tools/registry.ts` | `createTools({ svc, gate, now, bookedKeys }): Tools` |
| `server/src/infra/repos/commitLog.ts` | Sở hữu bảng `bookings` và `sent_messages`: `book`, `sendMessage`, `bookedKeys`, `bookings(user)`, `messages(user)`, `clear` |

## Hành vi
**Executor**
- **Chia tầng theo `depends_on`.** Plan có vòng lặp hoặc phụ thuộc lạ thì throw trước khi chạy bất cứ bước nào.
- **Mỗi tầng chạy bằng `Promise.all`.**
- **`onUpdate` được gọi mỗi lần đổi trạng thái:**
  - `running` → `done` | `degraded` | `waiting_confirmation` | `failed` | `skipped`
  - Kèm `tokens_used`.
- **Khi một bước trả `replan` hoặc thất bại:** mọi bước phụ thuộc vào nó (bắc cầu) bị `skipped`. Các nhánh độc lập vẫn chạy tiếp.
- **Retry và timeout:** retry theo `on_failure.max_retries`; timeout theo `budget.timeout_ms` của từng subtask.
- **Node xác nhận chỉ tạo thẻ** (trạng thái `waiting_confirmation`). Các bước phụ thuộc vẫn chạy, vì việc thực thi diễn ra sau, qua gate.
- **Trạng thái của cả plan**, xét theo thứ tự:
  1. `failed`
  2. `needs_input` (có replan)
  3. `waiting_confirmation`
  4. `done`

**Registry**
- **Đủ mọi tên trong `PLAN_TOOLS`.**
- **`slots.available` và `rank.pickBestWithSlot`:** ẩn slot đã qua (tính theo giờ của clock) và slot đã có người đặt (bảng `bookings`).
- **`gate.createConfirmation`:** mức `draft`. Chỉ tạo thẻ ở trạng thái pending.
- **Nhóm hành động cam kết và tài chính:** gồm `book_viewing`, `send_message`, `deposit`, `price_offer`. Các tool này có mặt trong registry để đối chiếu với plan, nhưng `run()` luôn throw lỗi `'commit actions must go through actionGate'`.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/app/executor server/src/app/tools server/src/infra/repos/commitLog.test.ts` | 19 passed (executor 11, registry 6, commitLog 2) |
| `npm test` | toàn bộ pass |

## Lệch so với plan (rulings)
1. **Thêm repo `commitLog`.** Bảng `bookings` và `sent_messages` cần một repo sở hữu. Task 17 và 18 nối repo này vào executor của gate.
2. **Handlers được tra theo `subtask.id`**, đúng như plan. Planner của Task 12 sinh id theo goals, nên orchestrator dựng map handlers từ `agent` và `done_when` của plan (theo handover Task 12).
3. **Dùng type `Question` cục bộ** (cấu trúc `{ id, text, options }`), tương thích với `Question` của Task 11.

## Task sau cần biết
- **Task 17:**
  - Tạo budget bằng `createBudget(plan.total_budget)`.
  - Truyền `onUpdate` để lưu bảng `subtasks`.
  - Bước composer xem `ctx.pressure`:
    - `exhausted` → dùng `templateComposer`, status `degraded`.
    - `compact` → dùng `compact: true`.
- **Executor của gate:**
  - `book_viewing` → `commitLog.book(...)`
  - `send_message` → `commitLog.sendMessage(...)`
