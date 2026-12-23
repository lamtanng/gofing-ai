# Handover — Task 18: HTTP API, export nhật ký, công cụ giám khảo

**Trạng thái:** ✅ Xong

| Commit | Nội dung |
|---|---|
| `ea1d0bf` | Gate executor nhận id của thẻ |
| `4bb1a67` | `plans.byTask` |
| `ed5c347` | Thêm fastify |
| `fc9bd91` | Export |
| `13f46ed` | Dọn DB khi reset |
| `a4766ba` | Các route HTTP |
| `229d6c8` | `main.ts` |

## Mục tiêu
Đưa toàn bộ backend ra REST theo spec §12, đúng với các shape mà web (Task 19–21) đang dùng.

## File
| File | Vai trò |
|---|---|
| `server/src/app.ts` | `buildApp({ dbPath, secret?, fetch?, seed?, realNow?, webDist?, logger? })`. Error handler trả mã lỗi cố định. Export `LOGGER_REDACT` |
| `server/src/main.ts` | Đọc các biến môi trường bên dưới. Lắng nghe `0.0.0.0` |
| `server/src/http/context.ts` | `createContext`: dựng mọi module một lần. Có `onReplace`, `importData`, `reset` |
| `server/src/http/routes/*.ts` | chat (gồm session, listings), brief, confirmations, log, settings, admin |
| `server/src/infra/log/export.ts` | `exportLog({ telemetry, plans, keys })` |
| `server/src/infra/db/db.ts` | `wipe(db, keepAppStateKeys)` |
| `server/src/infra/repos/plans.ts` | Thêm `byTask`, `taskIds` |
| `server/src/infra/gate/actionGate.ts` | Executor giờ nhận thêm tham số `(params, confirmation_id)` |

**Biến môi trường của `main.ts`:**

| Biến | Mặc định |
|---|---|
| `PORT` | 8080 |
| `DB_PATH` | `var/gofind.db` |
| `SEED_PATH` | `data/sample.json` |
| `WEB_DIST` | `web/dist` |
| `LOG_LEVEL` | (tuỳ chọn) |

## Endpoint
| Endpoint | Hành vi |
|---|---|
| `POST /api/chat` | Body là `{text?, quick_reply?}`, kiểm bằng zod `strict`. Sai kiểu trả 400 `invalid_input` |
| `GET /api/session` | Trả `{messages, viewer, task_id, now}`. Block listings trong lịch sử được **dựng lại bằng `toView` theo vai hiện tại** |
| `GET /api/listings` | Toàn bộ tin, đã che theo vai |
| `GET /api/brief` | Brief hiện tại |
| `PATCH /api/brief/:key` | Body `{value}`. Mỗi key có kiểu value riêng. Ghi `confirmed` với source `brief_editor` |
| `DELETE /api/brief/:key`, `DELETE /api/brief` | Xoá một key, hoặc xoá Brief và seen ids |
| `POST /api/confirmations/:id/edit` | Body `{slot?, note?, text?}`. Chỉ nhận slot còn trống của đúng tin đó. `text` và `note` qua `scrubPii`. Body `{}` thì cấp token mới |
| `POST /api/confirmations/:id/execute` | Body `{token}`. Thành công trả 200 `{ok, result}`. `not_found` trả 404, `blocked` trả 403, mọi lỗi khác trả 409 `{ok:false, reason}` |
| `POST /api/confirmations/:id/cancel` | (thêm sau review) Thẻ đang chờ thì chuyển sang `cancelled`, huỷ luôn thẻ tin nhắn liên kết. Không tìm thấy trả 404; đã dùng hoặc đã huỷ trả 409 |
| `GET /api/log` | `{task_id, latest_plan_id, calls}` |
| `GET /api/plans/:id` | Plan, hoặc 404 |
| `GET /api/audit` | Nhật ký audit |
| `GET /api/log/export` | File JSON (attachment) |
| `GET`, `POST`, `DELETE /api/settings/llm` | Chỉ trả dạng che. Sai input trả 400 `invalid_base_url` hoặc `invalid_settings` |
| `POST /api/settings/llm/test` | `{ok, json_mode, error?}` |
| `POST /api/admin/import?mode=append\|replace` | Body lỗi cấu trúc ở cấp trên cùng trả 400 |
| `POST /api/admin/new-session` | Mở phiên mới |
| `POST /api/admin/reset` | Reset dữ liệu |
| `POST /api/admin/role` | `{role:'guest'}`, `{role:'renter', user_id?}` hoặc `{role:'owner', owner_id}` |
| `POST /api/admin/clock` | `{iso}` có offset, hoặc `{iso:null}` để bỏ |
| `POST /api/admin/task` | `{task_id}` |

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/http` | **16 passed** (7 theo plan, 9 ca biên) |
| `npm test` | 636/636 |
| `npm run typecheck` | Sạch |

**Ca biên đã có test:**
- Mã lỗi khi execute.
- Tin nhắn đã sửa được lọc PII.
- Slot sửa phải còn trống.
- Lịch sử được che lại theo vai. Đã thử mutation: bỏ remask thì test fail.
- Input không hợp lệ.
- Brief editor.
- Log và plan.
- Phiên mới.
- Key chỉ được gửi tới base URL đã cấu hình.

**Smoke test:** `PORT=8099 npx tsx server/src/main.ts`, rồi `curl /api/listings`. Kết quả là JSON với số đã che (`090****567`).

## Lệch so với plan (rulings)
1. **Reset nạp lại `data/sample.json`.** Comment test của plan ghi "listings 0", trong khi Step 3 ghi seed lại. Mình theo Step 3. Reset **giữ đồng hồ của giám khảo** và `hash_secret`; key vẫn nằm trong RAM.
2. **`exportLog` nhận `{telemetry, plans, keys}`** thay vì `(db, keys)`, vì mỗi bảng chỉ có một repo sở hữu.
3. **DB mặc định nằm ở `var/` thay vì `data/`.** Volume mount vào `data/` sẽ che mất `sample.json`. Task 22 phải mount volume vào `/app/var`.
4. **Vai mặc định là `guest`.** user_id được suy ra từ vai:

   | Vai | user_id |
   |---|---|
   | guest | `guest` |
   | renter | `renter` (hoặc `user_id` truyền vào) |
   | owner | `owner_id` |

   Brief và session gắn theo user_id.
5. **`hash_secret`** cho hash SĐT tự sinh một lần rồi lưu trong `app_state`. Không phải API key; cần giữ để dedupe ổn định qua các lần restart.
6. **Lọc PII khi sửa tin nhắn** nằm ở route edit, không nằm trong gate. Đây là phát hiện của Task 23 (DECISIONS §6).
7. **Executor đặt lịch kiểm lại slot lúc thực thi:** slot phải nằm trong `viewing_slots`, ở sau giờ hiện tại và chưa bị đặt. Không thoả thì gate trả `executor_failed` (409).
8. **Test đổi vai** dùng renter `U045` sau owner `U045`, vì session gắn theo user và guest có session riêng.

## Hạn chế
- Không có xác thực, vì đây là bản demo cho giám khảo: ai mở được trang cũng đổi được vai.
- `POST /api/settings/llm/test` tốn một lần gọi model, có ghi vào `llm_calls` với agent `settings`.

## Task sau cần biết
- **Docker (Task 22):**
  - Lệnh chạy: `npx tsx server/src/main.ts`, hoặc `node node_modules/tsx/dist/cli.mjs`.
  - Volume mount vào `/app/var`.
  - Cần có `web/dist` (chạy build web) và thư mục `data/`.
  - Port 8080.
- **Docs (Task 23):** bảng endpoint ở trên là nguồn đúng.
