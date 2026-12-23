# Handover — Task 21: Màn hình Brief và Kế hoạch & Log

**Trạng thái:** ✅ Xong (kiểm thử tay với server thật **chưa làm** vì Task 18 chưa có)

## Mục tiêu
Cho user xem, sửa, xoá trí nhớ; cho giám khảo xem kế hoạch DAG, lần gọi model, token, audit và xuất JSON.

## File
| File | Vai trò |
|---|---|
| `web/src/screens/Brief.tsx` | 9 tiêu chí: giá trị, trạng thái, nguồn, chốt lúc; sửa, xác nhận, xoá, xử lý mâu thuẫn |
| `web/src/screens/PlanLog.tsx` | plan gần nhất, calls, tổng token, audit, Xuất JSON |
| `web/src/format.ts` | `vnDateTime(iso)` |
| `web/src/App.tsx` | gắn 2 tab |

## Endpoint UI gọi (Task 18 phải khớp)
| Endpoint | Request | Response |
|---|---|---|
| `GET /api/brief` | — | `Brief` (object theo key, **không** bọc `{ brief }`) |
| `PATCH /api/brief/:key` | `{ value }` | bỏ qua (UI tải lại) |
| `DELETE /api/brief/:key`, `DELETE /api/brief` | — | bỏ qua |
| `GET /api/log` | — | `{ latest_plan_id?: string \| null, calls: LlmCallRecord[] }` |
| `GET /api/plans/:id` | — | `Plan`, mỗi subtask có `status`, `tokens_used` |
| `GET /api/audit` | — | mảng `{ id, at, actor_json, action, confirmation_id, event, reason, params_json }` (đúng như `gate.audit()`) |
| `GET /api/log/export` | — | file JSON (link tải trực tiếp) |

**Ngữ nghĩa `PATCH`:** mọi `PATCH` là user nói rõ qua `brief_editor`, tức thành `confirmed`, ghi đè và xoá `pending_conflict`. Nút "Xác nhận", "Giữ …", "Dùng …" đều chỉ gửi lại giá trị tương ứng.

**Kiểu `value`:** `areas` là `string[]`; `budget_*` là số VND; `bedrooms`, `size_min_m2` là số; `pet` là `cat|dog|both|none`; `viewing_date` là `YYYY-MM-DD`; `viewing_time` là chuỗi user gõ; `landmark` là **chuỗi tên user gõ**, server phải map sang `place_id` (không có thì trả lỗi có `message`). Server phải validate lại mọi giá trị.

## Test
| Lệnh | Kết quả |
|---|---|
| `npm test` | 24 file, 181 test pass |
| `npm run typecheck` | sạch |
| `npm run build -w web` | thành công |

## Lệch so với plan (rulings)
1. **Hiện cả tiêu chí `missing`** với nút Sửa, để user thêm được từ màn hình Brief. Sai thì bảng dài hơn.
2. **Nút Xác nhận có cho cả `inferred` và `stale`** (design §4.2 yêu cầu xác nhận lại tiêu chí cũ).
3. **Tổng token tính ở client** từ `calls`, không thêm endpoint.
4. **Không dùng endpoint xác nhận riêng cho Brief;** dùng `PATCH` với giá trị hiện tại.

## Hạn chế
- `audit.params_json` hiển thị nguyên văn: server phải bảo đảm không chứa SĐT đầy đủ hay PII.
- Kế hoạch chỉ hiện plan gần nhất.
- Kiểm thử tay theo plan (S1–S10, "Có căn nào mới không?") cần làm sau khi merge Task 18.

## Task sau cần biết
- Task 18 phải trả `latest_plan_id` trong `GET /api/log`, vì UI không có cách nào khác để biết plan mới nhất sau khi tải lại trang.
