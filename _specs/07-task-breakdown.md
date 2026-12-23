# 07 — Chia module và task (ít phụ thuộc nhau nhất)

## 1. Nguyên tắc tách module

1. **Hợp đồng trước, code sau:** mọi kiểu dữ liệu đi qua ranh giới module nằm trong `shared/contracts` (zod và type). Module chỉ phụ thuộc vào hợp đồng, không phụ thuộc vào module khác.
2. **Lõi thuần (pure) không đụng IO:** không import DB, không `fetch`, không `Date.now()`. Thời gian truyền vào qua tham số `now`. Nhờ vậy test được độc lập và chạy song song được.
3. **Phụ thuộc truyền vào từ ngoài (DI):** `Clock`, `Repo`, `LlmPort`, `ToolRegistry` là interface, chỉ được nối ở `server/src/app.ts`.
4. **Mỗi bảng DB có đúng một repo sở hữu.** Module khác không viết SQL.
5. **Ba điểm chặn duy nhất:**
   - `listingService`: lối ra duy nhất của tin đăng.
   - `llm.call`: lối duy nhất để gọi model.
   - `actionGate`: lối duy nhất để thực hiện hành động cam kết.
6. **Một module xong khi** test của nó pass và `tsc` sạch. Không cần chờ module khác.

## 2. Sơ đồ phụ thuộc theo tầng

```mermaid
flowchart TB
  C0[L0 · shared/contracts] --> P[L1 · Lõi thuần<br/>money · date · area · phone · pii · geo · dedupe · rank · brief · clarify · planner · fastpath · replyTpl]
  C0 --> I[L2 · Hạ tầng<br/>db+repos · llm client+meter · gate · listingService · import · export]
  P --> O[L3 · Điều phối<br/>tools registry · executor · nlu/composer · orchestrator]
  I --> O
  O --> A[L4 · API Fastify]
  C0 --> W[L5 · Web UI]
  A -.HTTP.-> W
  A --> D[L6 · Docker · seed data · docs]
```

- **L1 và L2** không phụ thuộc lẫn nhau, nên làm song song được.
- **L5 (UI)** chỉ dựa vào hợp đồng API trong `shared`. Có thể làm song song với L1–L4 bằng dữ liệu giả.
- Điểm tích hợp duy nhất là **L3**.

## 3. Cấu trúc thư mục

```
shared/src/contracts/        # L0: zod schemas + types
shared/src/normalize/        # money.ts, date.ts, area.ts      (dùng chung server + web)
server/src/core/             # L1 thuần
  privacy/ phone.ts pii.ts
  geo/ distance.ts places.ts
  search/ filter.ts dedupe.ts rank.ts
  brief/ stateMachine.ts summary.ts
  clarify/ detect.ts pick.ts
  planner/ blocks.ts templates.ts validate.ts
  fastpath/ rules.ts
  reply/ templates.ts
server/src/infra/            # L2
  db/ schema.sql db.ts repos/*.ts
  llm/ keyStore.ts client.ts meter.ts mock.ts redact.ts
  gate/ actionGate.ts
  listings/ listingService.ts
  admin/ import.ts reset.ts
  log/ export.ts
server/src/app/              # L3
  tools/ registry.ts
  executor/ run.ts budget.ts
  agents/ nlu.ts composer.ts prompts/
  orchestrator/ turn.ts
server/src/http/             # L4: routes/*.ts (mỗi nhóm 1 file)
web/src/                     # L5: api/ components/ screens/
data/ sample.json
docs/ ARCHITECTURE.md DECISIONS.md
```

## 4. Danh sách task

Ký hiệu cột **Phụ thuộc**: `C` là task T0 (hợp đồng chung).

### L0 — Hợp đồng (làm trước tiên, khoảng 30 phút)
| ID | Task | Output | Phụ thuộc | Xong khi |
|---|---|---|---|---|
| T0 | Khung monorepo (npm workspaces, tsconfig, vitest) + `shared/contracts`: Listing, Place, ListingView, Viewer/Role, BriefCriterion, BriefPatch, NluOutput, ComposerOutput, Plan, Subtask, Confirmation, LlmCall, ExportLog, API request/response | Các file zod và type | — | `tsc` sạch, `npm test` chạy được |

### L1 — Lõi thuần (song song hoàn toàn, mỗi task có test riêng)
| ID | Module | Input → Output | Phụ thuộc | Xong khi |
|---|---|---|---|---|
| T1 | `normalize/money` | text → `{min?,max?,approx}` | C | test các dạng củ/tr/tỏi/k/12tr5/khoảng |
| T2 | `normalize/date` | text, now → `{date,time?,vague?,explain}` | C | test thứ 7 này (T7/CN), tuần sau, giờ chiều |
| T3 | `normalize/area` + `geo/places` | text → area chuẩn / place_id \| no_data | C | test bỏ dấu, alias "q1" |
| T4 | `privacy/phone` | text → các số tìm thấy; mask; `canView(viewer, listing)`; `hash` | C | test dấu cách/chấm/+84, owner khác bị che |
| T5 | `privacy/pii` | text → text đã che (SĐT, email, CCCD) | T4 | test |
| T6 | `geo/distance` | 2 toạ độ → km ước tính, thời gian | C | test |
| T7 | `search/dedupe` | listings[] → groups (gộp / có thể trùng) | C, T4 (hash) | test chống gộp nhầm, khoảng giá |
| T8 | `search/filter` + `rank` | brief, listings, now → candidates có nhãn, top N | C, T6 | test giá cũ chưa xác nhận, pet unknown |
| T9 | `brief/stateMachine` + `summary` | brief, patch, now → brief mới + conflicts | C | test inferred không tự confirmed, stale, conflict |
| T10 | `clarify/detect` + `pick` | brief, intent, refs, context → 0..1 câu hỏi + options | C | test thứ tự ưu tiên 5 loại |
| T11 | `planner/blocks` + `templates` + `validate` | intent, goals, brief → Plan (DAG) | C | test không vòng, đủ trường, ngân sách |
| T12 | `fastpath/rules` | text, session → intent/patch \| null | C, T1, T2 | test "căn thứ 2", "có căn mới", nút bấm |
| T13 | `reply/templates` | kết quả cấu trúc → text tiếng Việt | C | snapshot test |

### L2 — Hạ tầng (song song với L1)
| ID | Module | Phụ thuộc | Xong khi |
|---|---|---|---|
| T14 | `db`: schema.sql, kết nối `node:sqlite`, repos (mỗi bảng một repo) | C | test repo dùng DB `:memory:` |
| T15 | `llm`: keyStore (RAM), client (fetch, json_object, fallback), meter (ghi mọi lần gọi), redact, mock | C, sink cho `llm_calls` (interface) | test với fetch giả: usage, estimated, retry_of, key không lọt vào lỗi/log |
| T16 | `gate/actionGate`: tạo / sửa / thực thi / từ chối + audit | T14 | test dùng 1 lần, sửa huỷ token, tham số lấy từ DB |
| T17 | `listings/listingService` | T14, T4 | test response của guest không có số đầy đủ |
| T18 | `admin`: import (append/replace, zod), new-session, reset, role, clock, task_id | T14 | test import lỗi từng bản ghi |
| T19 | `log/export` đúng schema đề | T14 | test validate bằng schema ExportLog |

### L3 — Điều phối (điểm tích hợp)
| ID | Module | Phụ thuộc | Xong khi |
|---|---|---|---|
| T20 | `tools/registry`: bọc T3, T6–T8, T17, slots; mỗi tool khai báo `risk` | L1, T17 | test tool `commit` không gọi được ngoài gate |
| T21 | `executor`: topo-sort, `Promise.all` theo tầng, budget 80%/100%, replan trigger, ghi `subtasks` | T11, T20, T14 | test với tool giả |
| T22 | `agents/nlu` + `composer` + prompts + kiểm tra output | T15 | test với LLM giả: JSON hỏng → retry → fallback template |
| T23 | `orchestrator/turn`: pii → fastpath → nlu → brief → clarify → plan → execute → reply | T5, T9, T10, T12, T13, T21, T22 | test e2e nhiệm vụ mẫu ở mock mode, test injection |

### L4 — API
| ID | Task | Phụ thuộc | Xong khi |
|---|---|---|---|
| T24 | Routes: chat, brief, confirmations, plans/log/audit, settings, admin, listings + static | T16–T19, T23 | test `fastify.inject` cho từng nhóm; quét mọi response tìm SĐT đầy đủ và key |

### L5 — Web UI (song song với L1–L4, chỉ dựa vào hợp đồng)
| ID | Task | Phụ thuộc | Xong khi |
|---|---|---|---|
| T25 | Khung Vite + Tailwind + TanStack Query, `api/client.ts` có kiểu từ `shared` | C | build pass |
| T26 | Thanh công cụ giám khảo (vai + owner_id, giờ, task, phiên mới, reset, nạp JSON) | T25 | chạy được với API thật |
| T27 | Màn hình Chat (tin nhắn, thẻ tin, nút nhanh, thẻ xác nhận sửa được tham số) | T25 | chạy được với API thật |
| T28 | Màn hình Brief (xem, sửa, xoá, xoá toàn bộ) | T25 | |
| T29 | Màn hình Kế hoạch & Log (DAG, token dùng/ngân sách, calls, audit, xuất JSON) | T25 | |
| T30 | Màn hình Cài đặt (base URL, model, key che, test, xoá, gợi ý host.docker.internal) | T25 | |

### L6 — Dữ liệu, đóng gói, tài liệu
| ID | Task | Phụ thuộc | Xong khi |
|---|---|---|---|
| T31 | `data/sample.json` từ 20 tin (trùng, chống gộp nhầm, có thể trùng, giá cũ, SĐT trong mô tả, ≥3 injection) + places | C | validate zod; test dedupe và phone dùng chính file này |
| T32 | Dockerfile multi-stage + compose + `.dockerignore` + `.gitattributes` + tự seed | T24, T25 | `docker compose up` từ clone sạch chạy được |
| T33 | `ARCHITECTURE.md` (từ `06-design.md`) + nhật ký token mẫu thật | T23 (để lấy log thật) | đủ 5 mục + phụ lục |
| T34 | `README.md` + `DECISIONS.md` | — (viết dần) | |

## 5. Thứ tự làm cho một người (dùng Claude Code)

| Mốc | Làm | Ghi chú |
|---|---|---|
| 1 | **T0** | Chặn mọi thứ phía sau, phải xong trước |
| 2 | **T4, T5, T1, T2, T16 (cùng T14 tối thiểu)** | Lõi của các cổng loại và test bắt buộc. Xong mốc này là đã an toàn |
| 3 | T15, T17, T7, T8, T6, T3, T31 | Tìm kiếm, gộp trùng và LLM |
| 4 | T9, T10, T11, T12, T13 | Ba năng lực và planner |
| 5 | T20 → T21 → T22 → T23 | Tích hợp, chạy được nhiệm vụ mẫu ở mock mode |
| 6 | T18, T19, T24 | API và công cụ giám khảo |
| 7 | T25 → T26–T30 | UI |
| 8 | T32, T33, T34 | Đóng gói và tài liệu; chạy với Ollama để lấy log thật |

## 6. Nếu chạy song song bằng nhiều agent

Sau khi T0 xong, hợp đồng đã cố định nên tách được thành 4 luồng độc lập (mỗi luồng chỉ sửa thư mục của mình):

| Luồng | Task | Thư mục được sửa |
|---|---|---|
| A — Lõi thuần | T1–T13 | `shared/src/normalize`, `server/src/core` |
| B — Hạ tầng | T14–T19 | `server/src/infra` |
| C — UI | T25–T30 | `web/` |
| D — Dữ liệu và tài liệu | T31, T34 (bản nháp) | `data/`, `docs/` |

Sau đó luồng chính làm T20–T24, rồi T32–T33. **Quy tắc:** không luồng nào được sửa `shared/contracts`. Cần đổi hợp đồng thì phải báo luồng chính để cập nhật một chỗ.
