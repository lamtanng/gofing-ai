# Handover — Task 23: Tài liệu

**Trạng thái:** ✅ Phần tài liệu xong · ⏳ Còn phần nhật ký token thật (cần app chạy thật, coordinator làm)

**Commits:**

| Commit | Nội dung |
|---|---|
| `14a030e` | `ARCHITECTURE.md` |
| `058cc1f` | `DECISIONS.md` |
| `683c0e6` | `README.md` |

## Mục tiêu
Viết ba tài liệu nộp bài (`ARCHITECTURE.md` có sơ đồ luồng, `DECISIONS.md`, `README.md`) bằng tiếng Việt, mọi tên hàm/hằng/file trích dẫn đều có thật trong code hoặc trong design. Phần cần app chạy thật (nhật ký token với model thật) để lại chỗ trống có đánh dấu.

## File đã tạo
| File | Nội dung chính |
|---|---|
| `ARCHITECTURE.md` | Nguyên tắc (1 orchestrator + 2 module model); sơ đồ tổng thể; bản đồ thư mục và repo sở hữu bảng; sequence diagram một lượt chat kèm bảng bước → hàm thật; Search Brief (state diagram, luật chuyển, câu ngắn 0 token, PII); phân tầng rủi ro, làm trước một bước, thiết kế đặt cọc; clarify (6 loại, ưu tiên, nút từ dữ liệu thật, ma trận); lọc/gộp trùng/xếp hạng (ngưỡng và trọng số lấy từ hằng trong code); **DAG**: cơ chế, goal → khối, schema subtask, sơ đồ DAG nhiệm vụ mẫu, bảng S1–S10 đủ 11 trường, cấp kế hoạch, replan; chiến lược token L1–L11, áp lực ngân sách, số lần gọi theo loại lượt, ước lượng kích thước prompt; ba điểm chặn an toàn (sơ đồ gate), chống chèn chỉ dẫn, key RAM; đo token và export; bảng SQLite, clock, API; kiểm thử; **Phụ lục A** là JSON plan thật; **Phụ lục B** "Nhật ký token thật" để trống |
| `DECISIONS.md` | Stack và những thứ không dùng (kèm lý do); quyết định kiến trúc agent (bảng phương án khác / lý do / giá phải trả); Q1–Q5 và giả định khác; bảng tham số ↔ hằng trong code; tóm tắt ruling của mọi handover (Task 1–16, 19–21); chỗ design/plan/code chưa khớp; hạn chế; phần còn thiếu theo ưu tiên; cách đã dùng AI |
| `README.md` | Chạy bằng Docker, mock mode, nhập model (key chỉ ở RAM), ví dụ Ollama với `host.docker.internal`, thanh công cụ giám khảo, xuất log, thử nhanh nhiệm vụ mẫu, test/typecheck/dev, cấu trúc thư mục, tóm tắt an toàn |

## Nguồn số liệu (không bịa)
- Bảng subtask và Phụ lục A: chạy `ruleParse(SAMPLE)` → `buildPlan({ task_id: 'T1', goals })` → `validatePlan` (`ok: true`) bằng một script tạm (đã xoá, không commit). `plan_id` thay bằng `<uuid>`.
- Ước lượng kích thước prompt (§9.4): chạy `estimateTokens` của dự án trên `NLU_SYSTEM`, `COMPOSER_SYSTEM` và payload `wrapData` dựng từ `data/sample.json` (3 thẻ L002, L006, L001). Ghi rõ là ước lượng ký tự / 3.5, không phải số đo.
- Số test: `npm test` → 58 file, 589 test pass; `npm run typecheck` sạch (trên nhánh này, trước khi merge Task 17/18/22).

## Test
| Lệnh | Kết quả |
|---|---|
| `npm test` | 58 file, **589 passed** |
| `npm run typecheck` | sạch |

Task này không sửa code nên không có test mới.

## Những chỗ còn TODO cho coordinator
Tìm `TODO(coordinator)` trong ba file:

1. **`ARCHITECTURE.md` → mục "Nhật ký token thật"** (Phụ lục B): chạy Ollama/model thật theo hướng dẫn ngay trong mục, lưu export thành `docs/sample-token-log.json` (đường dẫn theo plan), điền 4 bảng (thông tin lần chạy, calls, subtasks, totals), so với `total_budget` 1920/780.
2. **`ARCHITECTURE.md` §9.4:** thay bảng ước lượng bằng số đo thật, ghi chênh lệch.
3. **`ARCHITECTURE.md` §2, §3, §8.4, §10.3, §10.5, §11, §12.3:** đối chiếu với Task 17/18 thật: tên file `server/src/app/orchestrator/turn.ts`, `server/src/http/routes/`, repo `sessions.ts`, chủ sở hữu bảng `plans`/`subtasks`, thứ tự bước trong `handleTurn`, mã HTTP 409/403, Fastify `redact`, các trường thêm của export, danh sách endpoint, kết quả mong đợi của nhiệm vụ mẫu.
4. **`ARCHITECTURE.md` §13:** cập nhật số test sau khi merge.
5. **`README.md` §1:** chưa có `Dockerfile`/`docker-compose.yml` trong nhánh này; đối chiếu tên volume, lệnh `docker compose down -v`, thời gian build từ clone sạch.
6. **`README.md` §4, §5:** đối chiếu `server/src/main.ts` (biến `PORT`, `DB_PATH`), thư mục `orchestrator/` và `http/`.
7. **`DECISIONS.md`:** thêm ruling của Task 17/18/22 (§5); xác minh 4 dòng TODO ở §3 và §6 (scrubPii cho tin nhắn sửa trên thẻ, số tin gần nhất gửi nlu, volume và image Docker); cập nhật §8 sau khi chạy thật.

## Lệch so với plan (rulings)
1. **Tài liệu đặt ở gốc repo, không ở `docs/`.**
   - *Đã quyết:* `ARCHITECTURE.md`, `DECISIONS.md`, `README.md` ở gốc (theo yêu cầu của coordinator).
   - *Vì sao:* đề yêu cầu nộp đúng ba file này; để ở gốc giám khảo thấy ngay. Plan (File Structure và Task 23) ghi `docs/`.
   - *Sai thì mất gì:* chỉ cần `git mv` và sửa link tương đối giữa ba file.
2. **Không làm Step 1 (nhật ký token thật) và không tạo `docs/sample-token-log.json`.** Cần app chạy thật (Task 17/18/22 chưa có trong nhánh này). Để placeholder có sẵn cột.
3. **Phụ lục A là plan sinh từ code**, không chép JSON minh hoạ của design §8.4. Hai bản khác nhau ở `total_budget` và câu chữ `goal` (ruling Task 12); khác biệt được giải thích ở ARCHITECTURE §8.5.
4. **Bảng "Chỗ thiết kế, plan và code chưa khớp"** (DECISIONS §6) là phần thêm ngoài plan, để giám khảo/coordinator thấy các khác biệt về tên và chi tiết.

## Chỗ thiết kế, plan và code chưa khớp (phát hiện khi viết tài liệu)
- design §4.4/§8.1/§16 dùng tên `pii/scrub.ts`, `planner/templates.ts`, `server/src/prompts/`; code là `core/privacy/pii.ts`, `core/planner/blocks.ts` + `build.ts`, `app/agents/prompts.ts`.
- design §12 có bảng `users`; `schema.ts` không có.
- design §4.1 gửi nlu 2 tin gần nhất; `runNlu` nhận tối đa 3 (`MAX_RECENT = 3`); `_specs/05` ghi "N=6 tin gần nhất" cho phiên.
- design §11 chữ ký `llm.call({… messages …})`; code dùng `system` + `user`.
- design §15 volume `./data:/app/data` và runtime chỉ `dist`; plan Task 22 dùng named volume `gofind-data` và chạy `npx tsx`.
- design §17.5: tin nhắn sửa trên thẻ vẫn qua PII scrub; `actionGate.edit` không gọi `scrubPii` (cần Task 17/18 làm ở route/orchestrator).
- Chú thích trong `server/src/app/agents/mock.ts` ghi "metered as an estimated call", nhưng `llm.call` ghi mock với `usage_source: "mock"`, 0 token (hành vi đúng design, chỉ chú thích sai).

## Hạn chế
- Sơ đồ Mermaid chưa được render thử bằng công cụ (không có mermaid-cli trong repo); đã tránh các ký tự hay gây lỗi (`;`, `<tag>`, nhãn không có ngoặc kép).
- Các mục mô tả orchestrator/HTTP/Docker dựa trên design và plan, chưa đối chiếu với code thật.

## Task sau cần biết
- Coordinator xử lý danh sách TODO ở trên sau khi merge Task 17/18/22, rồi thêm dòng Task 23 vào `_specs/handover/README.md` (task này không sửa README handover).

## Hoàn thiện bởi coordinator (sau Task 17, 18, 22)
- **Đã xử lý toàn bộ 23 chỗ `TODO(coordinator)`.** Phần tóm tắt đổi trong commit `docs: reconcile…`:
  - **Chủ sở hữu bảng:** `sessions.ts` sở hữu `sessions` và `messages`; `plans.ts` sở hữu `plans` và `subtasks`.
  - **Điều kiện lập plan:** cần ≥ 2 goal và đủ các tiêu chí bắt buộc.
  - **HTTP:** mã lỗi, `LOGGER_REDACT`, các trường export.
  - **Ngữ nghĩa reset:** giữ giờ giám khảo đã đặt.
  - **Số test:** 65 file / 638 test.
- **Nhật ký token:** ước lượng, tạo lại được bằng `scripts/estimate-token-log.ts`, file ở `docs/sample-token-log.estimated.json`.
  - Kết quả: **2 lần gọi, 612 input / 244 output**, tức 32% / 31% của `total_budget` 1920/780.
  - Đây **không phải** số đo của provider: máy dựng không có key hay Ollama. Các bước lấy số thật vẫn nằm trong Phụ lục B.
- **Phát hiện của tài liệu đã được xử lý:**
  - Lọc PII cho tin nhắn sửa: thêm ở route edit (Task 18).
  - Comment sai trong `mock.ts`: đã sửa.
  - Phiên mới huỷ các thẻ đang chờ: sửa theo design §17.7, có test.
  - S1 ghi đúng token của lần gọi nlu: đã sửa, có test.
