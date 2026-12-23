# 05 — Đối chiếu yêu cầu → quyết định kỹ thuật

Đọc lại toàn bộ đề (gồm footer/numbering/comment trong .docx — không có nội dung ẩn). Mỗi yêu cầu được map sang một quyết định cụ thể.

## 1. Điểm mới phát hiện khi đọc lại (ảnh hưởng thiết kế)

| # | Câu trong đề | Hệ quả | Quyết định |
|---|---|---|---|
| N1 | "Khóa chỉ giữ trong bộ nhớ của tiến trình backend **hoặc** trong biến của tab trình duyệt" | Gọi model từ browser → lỗi CORS với nhiều provider (Ollama, một số gateway), và không thể che SĐT / đo token tập trung | **Gọi model từ backend**, key ở RAM backend. Browser chỉ gửi key 1 lần qua `POST /settings/llm`, nhận lại dạng che |
| N2 | "chạy được bằng `docker compose up` trên máy chỉ cài Docker" + giám khảo có thể dùng model cục bộ | Base URL `http://localhost:11434/v1` **bên trong container** trỏ vào chính container → không kết nối được | `extra_hosts: ["host.docker.internal:host-gateway"]` trong compose; màn hình cài đặt + lỗi "Kiểm tra kết nối" gợi ý dùng `host.docker.internal`. **Không tự đổi URL** (khóa chỉ gửi tới URL giám khảo nhập) |
| N3 | "Dữ liệu cá nhân nào không bao giờ vào bộ nhớ hoặc gửi cho model" | Không chỉ SĐT trong tin đăng — **user có thể tự gõ SĐT/email/CCCD vào chat** | Bộ lọc PII chạy trên **mọi tin nhắn user** trước khi lưu DB và trước khi gửi model (SĐT, email, CCCD 9/12 số, số tài khoản) |
| N4 | "Giám khảo dùng model phổ biến có function calling **và** đầu ra JSON. Đừng phụ thuộc tính năng riêng" | Tools schema tốn token mỗi lần gọi; `response_format` có provider không hỗ trợ | Dùng `response_format: {type:"json_object"}` (rẻ hơn tools). Nút "Kiểm tra kết nối" dò năng lực 1 lần và nhớ; nếu provider trả 400 → gọi lại không có `response_format`, parse JSON từ text. **Mọi lần gọi lại đều ghi log với `retry_of`** |
| N5 | "nội dung tin đăng **hay tin nhắn** điều khiển được hệ thống" | Không chỉ mô tả tin — cả tin nhắn nháp/user sửa trên thẻ xác nhận | Tin nhắn trên thẻ xác nhận được thực thi **nguyên văn bằng code**, không đưa lại cho model; model không bao giờ quyết định hành động — chỉ trả JSON đề xuất, code kiểm tra & cổng chặn |

## 2. Bảng truy vết yêu cầu → quyết định

### Kiến trúc agent & model
| Yêu cầu | Quyết định |
|---|---|
| Không bắt buộc multi-agent; spawn nhiều agent bị trừ điểm | **1 orchestrator (code) + công cụ xác định.** "agent" trong log = module: `nlu`, `planner`, `composer` |
| Hiểu yêu cầu | **Fast-path bằng rule** (bấm nút nhanh, "căn thứ N", "có căn nào mới", sửa 1 tiêu chí rõ ràng) → 0 token. Câu tự do → model `nlu` trả JSON patch Brief + intent |
| Lập kế hoạch | **Template DAG trong code** theo intent, tham số từ Brief → 0 token. Model planner chỉ fallback cho intent ngoài template (ghi log `purpose: plan`) |
| Soạn trả lời | **Đã chốt cách B (hybrid):** lượt thường (báo kết quả, hỏi 1 câu + nút nhanh, nêu giả định, xác nhận lịch) = **template code, 0 token**. Model `composer` chỉ gọi khi cần văn thật: so sánh top N + tin nhắn chủ nhà (gộp 1 lần gọi). Mục tiêu nhiệm vụ mẫu ≈ **2 lần gọi model** (nlu + composer); "Có căn nào mới?" / "Căn thứ 2" = 0 token |
| Streaming | Không dùng (không bắt buộc; tránh rủi ro thiếu usage) |

### Bộ nhớ
| Yêu cầu | Quyết định |
|---|---|
| Tầng bộ nhớ | Lượt (RAM) · Phiên (`sessions`: N=6 tin gần nhất đã che PII, `last_results` cho tham chiếu) · Hồ sơ (`brief_criteria`, `seen_ids`, `last_search_at` — bền qua phiên) · Audit (append-only) |
| Brief có trạng thái | Bảng `brief_criteria(user_id, key, value_json, status, source, confirmed_at, updated_at)` — state machine bằng code |
| Mâu thuẫn | Code so giá trị mới vs confirmed → không ghi đè, sinh câu hỏi nêu cả hai giá trị |
| Inferred → confirmed | Không bao giờ tự động |
| Xem/sửa/xoá trí nhớ | Màn hình Brief: sửa/xoá từng tiêu chí + "Xoá toàn bộ trí nhớ" |
| User theo vai | Mỗi vai có user demo cố định (guest / renter / owner theo `owner_id`); Brief gắn với user |

### Làm trước một bước & hỏi đúng chỗ
| Yêu cầu | Quyết định |
|---|---|
| Phân tầng rủi ro | `read` (tự làm) · `draft` (tự làm) · `commit` (bắt buộc thẻ xác nhận) · `financial` (chặn trong prototype, chỉ thiết kế). Cổng duy nhất: `actionGate` |
| 5 loại chưa rõ | Rule-based detector chạy sau khi cập nhật Brief; ưu tiên: mâu thuẫn > thiếu bắt buộc > tham chiếu không rõ > ý định mơ hồ > giá trị mơ hồ |
| ≤1 câu/lượt + nút nhanh từ dữ liệu thật | Detector trả đúng 1 câu; options sinh từ DB (slot còn trống, khu vực có tin, mức giá phổ biến) |
| Ma trận rủi ro × độ chắc | `read/draft` + chắc vừa → làm luôn + nói giả định; `commit` → luôn hỏi qua thẻ |
| Tiền/ngày tiếng Việt | `shared/normalize/money.ts`, `date.ts` — gọi trước model; model không tự tính |
| Giờ hiện tại | `clock` service duy nhất, giá trị do giám khảo đặt, UTC+7 |

### An toàn
| Yêu cầu | Quyết định |
|---|---|
| Cổng xác nhận | `confirmations(id, action, params_json, params_hash, token, expires_at, used_at)`; thực thi lấy params **từ DB**, so hash; sửa params → token mới; dùng 1 lần |
| Audit | `audit_log` cho mọi commit (kể cả bị từ chối) |
| Che SĐT | `listingService` là lối ra duy nhất; che cả `contact.phone` và số trong `description`; chỉ `owner` có `owner_id` khớp thấy đầy đủ |
| Model không nhận số đầy đủ | Mô tả tin không gửi model; feature mô tả (thang máy, ban công…) trích bằng code |
| SĐT đối chiếu trùng | HMAC-SHA256 với salt nội bộ, chỉ dùng trong `dedupe` |
| API key | RAM backend; pino `redact`; error sanitizer xoá chuỗi key khỏi message; không trả lại key qua API |

### Đo token & công cụ giám khảo
| Yêu cầu | Quyết định |
|---|---|
| Đo mọi lần gọi | Mọi request model qua 1 hàm `llm.call()` → ghi `llm_calls` trước khi trả kết quả (kể cả lỗi, retry) |
| Nguồn số token | `usage` provider; thiếu → ước lượng ký tự/3.5, `usage_source: "estimated"`; mock → `"mock"`; ghi `cached_input_tokens` từ `prompt_tokens_details.cached_tokens` nếu có |
| Nhật ký JSON | `GET /api/log/export` đúng schema đề + trường thêm; `provider_host` chỉ host |
| Task ID | Biến toàn cục backend `currentTaskId`; mọi call gắn mã này tới khi đổi |
| Nạp JSON | `POST /api/admin/import?mode=append|replace`, validate zod, báo lỗi từng bản ghi |
| Phiên mới / Reset | Phiên mới: session mới, giữ Brief; Reset: xoá toàn bộ DB (trừ key trong RAM) |

## 3. Stack chốt

| Lớp | Lựa chọn |
|---|---|
| Runtime | Node 26 (Docker `node:26-slim`), TypeScript strict, npm workspaces `shared/ server/ web/` |
| Backend | Fastify + `@fastify/static`, zod, `node:sqlite` (không native build), `node:crypto`, `fetch` thuần cho LLM |
| Frontend | React 19 + Vite + Tailwind + TanStack Query, không router |
| Test | Vitest + `fastify.inject()` |
| Đóng gói | Dockerfile multi-stage, compose 1 service, port 8080, volume DB, `extra_hosts` host-gateway |
| Tài liệu | Markdown + Mermaid |
| Không dùng | Python, LangChain/SDK, ORM, Redis, Next.js, streaming |
