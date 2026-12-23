# Handover — Task 19: Khung web, thanh công cụ giám khảo, Cài đặt

**Trạng thái:** ✅ Xong · **Commits:** `chore(web): web workspace…`, `feat(web): typed API client…`, `feat(web): judge toolbar`, `feat(web): model settings screen`, `feat(web): app shell…`

## Mục tiêu
Dựng workspace `web/` (React 19 + Vite + Tailwind 4 + TanStack Query), client API có kiểu, thanh công cụ giám khảo và màn hình Cài đặt. API key không được lưu lại ở trình duyệt.

## File
| File | Vai trò |
|---|---|
| `web/package.json`, `vite.config.ts` (proxy `/api` → `:8080`), `tsconfig.json`, `index.html`, `src/index.css` | cấu hình |
| `web/src/api/client.ts` | `createApi(fetchFn)`, `ApiError {status, reason}`, các type response chưa có trong contracts |
| `web/src/api/context.ts` | `ApiContext`, `useApi()` (test thay client giả) |
| `web/src/components/Toolbar.tsx` | vai, owner_id, giờ, Task ID, Phiên mới, Reset, Nạp JSON |
| `web/src/screens/Settings.tsx` | base URL, model, key, kiểm tra, xoá |
| `web/src/App.tsx`, `main.tsx` | 4 tab |
| `web/src/test/utils.tsx` | `mockApi()`, `renderWithApi()` |
| Gốc | `package.json` (workspace `web`, `typecheck` thêm `tsc -p web`), `vitest.config.ts` (include test web) |

## Endpoint UI gọi (Task 18 phải khớp)
Request có body thì gửi `content-type: application/json`; request không body thì **không** gửi header này. Lỗi: status khác 2xx, body `{ message? | error?, reason? }`.

| Endpoint | Request | Response |
|---|---|---|
| `GET /api/session` | — | `{ messages?: {role:'user'\|'assistant', text, blocks?: AssistantBlock[]}[], viewer?: Viewer, task_id?, now? }` (mọi trường đều tuỳ chọn) |
| `GET /api/settings/llm` | — | `{ hasKey, baseUrl?, model?, apiKeyMasked? }` |
| `POST /api/settings/llm` | `{ baseUrl, model, apiKey }` | bỏ qua |
| `POST /api/settings/llm/test` | — | `{ ok, message?, error?, latency_ms? }` |
| `DELETE /api/settings/llm` | — | bỏ qua |
| `POST /api/admin/import?mode=append\|replace` | nội dung file JSON đã parse (nguyên văn) | `{ listings: number, places: number, errors: {index, id?, message}[] }` |
| `POST /api/admin/new-session`, `/reset` | — | bỏ qua |
| `POST /api/admin/role` | `{ role, owner_id? }` | bỏ qua |
| `POST /api/admin/clock` | `{ iso: 'YYYY-MM-DDTHH:mm:00+07:00' }` | bỏ qua |
| `POST /api/admin/task` | `{ task_id }` | bỏ qua |

Các endpoint chat, brief, plan, log xem handover Task 20 và 21.

## Test
| Lệnh | Kết quả |
|---|---|
| `npm test` | 17 file, 156 test pass |
| `npm run typecheck` | sạch |
| `npm run build -w web` | thành công, ra `web/dist` (đã nằm trong `.gitignore` nhờ luật `dist`) |

## Lệch so với plan (rulings)
1. **Plan không yêu cầu test cho web; vẫn viết test** (client, Toolbar, Settings, App) theo TDD của `AGENTS.md`. Sai thì không mất gì.
2. **Môi trường jsdom khai báo theo file** (`// @vitest-environment jsdom`), không đổi môi trường chung. Nếu quên dòng này thì test web fail ngay.
3. **Tailwind 4 qua `@tailwindcss/vite`,** không có `tailwind.config`.
4. **Lưu cấu hình không dùng `useMutation`** vì mutation cache giữ lại biến request, tức là giữ key. Sai thì không mất gì.
5. **Lưu cấu hình bắt buộc có key.** Ollama thì nhập chuỗi bất kỳ. Nếu server cho phép lưu không key thì chỉ cần nới điều kiện disable của nút Lưu.
6. **Lệnh `grep localStorage|sessionStorage|document.cookie web/src`** chỉ ra hai dòng trong file test (assert rằng cookie rỗng); code chạy thật không có. Lọc bằng `--exclude=*.test.*`.

## Hạn chế
- Ô giờ không hiển thị giờ hiện tại của server, chỉ để đặt giờ.
- Chưa có endpoint đọc riêng vai/task hiện tại; toolbar lấy từ `GET /api/session` nếu server trả, không thì mặc định `renter`.

## Task sau cần biết
- Sau mọi thao tác giám khảo, `App` gọi `resetQueries()`.
- Task 22: Docker phải `npm run build -w web` và phục vụ `web/dist`.
