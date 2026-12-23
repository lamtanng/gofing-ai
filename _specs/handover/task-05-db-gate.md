# Handover — Task 5: SQLite, repos, actionGate

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `73c36a5` | db |
| `12db3a4` | appState |
| `e7248f1` | contract |
| `5663eb4` | confirmations repo |
| `cb9095d` | gate |

## Mục tiêu
Xử lý **cổng loại số 1**: không được thực hiện hành động cam kết khi người dùng chưa xác nhận, và không được thực thi khác với tham số đã xác nhận. Mọi hành động cam kết đều phải có audit log.

## File
| File | Vai trò |
|---|---|
| `server/src/infra/db/schema.ts` | `SCHEMA_SQL`: toàn bộ 15 bảng, `CREATE TABLE IF NOT EXISTS`. Thêm `ALL_TABLES` |
| `server/src/infra/db/db.ts` | `openDb(path, existing?)`, `tx(db, fn)`, type `Db` (`DatabaseSync` của `node:sqlite`) |
| `server/src/infra/repos/appState.ts` | `createAppStateRepo(db)`: `get<T>(key)`, `set(key, v)`, `del(key)` |
| `server/src/infra/repos/confirmations.ts` | Sở hữu bảng `confirmations` và `audit_log`. Hàm: `insert/get/update/listPending/linkedPending/audit/auditAll` |
| `server/src/infra/gate/actionGate.ts` | `createActionGate(deps)`, `CONFIRMATION_TTL_MS`, các type `BookParams`, `MessageParams`, `ActionGate` |

## Interface của gate
```ts
const gate = createActionGate({ db, realNow, actor: () => viewer, executors: { book_viewing, send_message } });
gate.create(action, params, { linked_to?, options?: { slots } }) → ConfirmationCard   // tài chính → throw 'blocked'
gate.edit(id, patch) → ConfirmationCard        // chỉ sửa được field editable; luôn cấp token mới
gate.execute(id, token) → { ok:true, result } | { ok:false, reason: ExecuteFailure }
gate.cancel(id) · gate.listPending() · gate.get(id) · gate.audit()
```

**Params:**
- `book_viewing`: `{ listing_id, slot, note? }`. Field sửa được: `slot`, `note`.
- `send_message`: `{ listing_id, text_template /* chứa {{slot}} */, text, slot? }`. Field sửa được: `text`.

**Thứ tự kiểm tra khi execute** (kiểm tra nào trượt trước thì trả lý do đó):
1. `not_found`
2. `cancelled`
3. `used`
4. `invalid_token`
5. `expired`
6. `hash_mismatch`
7. `dependency_pending`

Qua hết các bước trên thì chạy executor trong transaction, **dùng params đọc từ DB**, rồi đánh dấu `used`. Nếu executor throw thì rollback và trả `executor_failed`; xác nhận vẫn ở trạng thái pending.

**Liên kết giữa thẻ đặt lịch và tin nhắn:**
- Tin nhắn có `linked_to` trỏ tới booking và lấy `slot` từ booking đó. `text = text_template` với `{{slot}}` được thay bằng `slotLabel(slot)`.
- Sửa slot của booking → mọi tin nhắn đang pending liên kết với booking đó được render lại và cấp token mới.
- User sửa nội dung tin → nhãn slot hiện tại trong nội dung được đổi ngược về `{{slot}}`, nên liên kết vẫn giữ được.
- Tin nhắn chỉ execute được sau khi booking đã `used`.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/infra` | **22 passed** (db 4, appState 2, confirmations repo 2, gate 14) |
| `npm test` | 114/114 |
| `npm run typecheck` | sạch |

Gate có 7 test theo plan, cộng thêm các ca biên:
- Sửa field không cho phép sửa.
- Params sai ngay khi tạo.
- Xác nhận đã huỷ.
- Id không tồn tại.
- Executor lỗi thì rollback, xác nhận vẫn pending.
- Sửa nội dung tin vẫn giữ liên kết `{{slot}}`.
- `options` không bị đưa vào hash.

## Lệch so với plan (rulings)
1. **Schema viết dạng chuỗi TS (`schema.ts`) thay vì `schema.sql`.** Cách này tránh phải nạp file asset riêng trong tsx, vitest và Docker. Nếu sai thì không mất gì.
2. **Thêm `invalid_params` và `executor_failed` vào `ExecuteFailure`.** Trường hợp đặt trùng slot, tức bị vi phạm UNIQUE, cần một lý do rõ ràng.
3. **Bảng `confirmations` có thêm cột `options_json` và `editable_json`.**
4. **Chỉ dùng một repo `confirmations` cho cả hai bảng `confirmations` và `audit_log`.** Lý do là audit gắn chặt với gate. Ngoại lệ có chủ đích so với luật "mỗi bảng một repo": dù dùng chung, bảng `audit_log` vẫn chỉ có một repo duy nhất ghi vào.

## Hạn chế
- TTL tính theo giờ thực, không theo đồng hồ giám khảo đặt. Như vậy là đúng theo spec §17.7.
- `actor` lấy viewer tại thời điểm gọi hàm. Nếu đổi vai giữa lúc tạo và lúc thực thi xác nhận, audit ghi đúng người thực thi.

## Task sau cần biết
- **Task 17 và 18 nối executors thật:**
  - `book_viewing` insert vào `bookings`. Bảng này có UNIQUE trên (listing, slot), nên đặt trùng slot sẽ ra `executor_failed`.
  - `send_message` insert vào `sent_messages`.
- **HTTP (Task 18):**
  - `invalid_token`, `used`, `expired`, `hash_mismatch`, `dependency_pending`, `executor_failed` trả mã 409.
  - `blocked` trả mã 403.
- **`options.slots`** dùng cho dropdown chọn slot trên thẻ ở UI (Task 20).
