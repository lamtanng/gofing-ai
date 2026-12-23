# AGENTS.md — Luật làm việc cho mọi agent (Claude, Codex, Cursor…)

GoFind AI Assistant: prototype fullstack của trợ lý AI tìm nhà thuê.

| Tài liệu | Đường dẫn |
|---|---|
| Đề bài và phân tích | `_specs/01-requirements-analysis.md` |
| Phản hồi của BTC | `_specs/02-clarifications-btc.md` |
| Thiết kế (đã duyệt, là căn cứ cao nhất) | `_specs/06-design.md` |
| Kế hoạch triển khai | `_specs/08-implementation-plan.md` |
| Handover từng task | `_specs/handover/` |

Khi tài liệu mâu thuẫn nhau thì theo thứ tự ưu tiên: **design > plan > code hiện có**.

## Lệnh

| Việc | Lệnh |
|---|---|
| Chạy toàn bộ test | `npm test` |
| Chạy một file test | `npx vitest run <path>` |
| Typecheck | `npm run typecheck` |
| Chạy server khi dev | `npx tsx server/src/main.ts` (từ Task 18) |
| Chạy Docker | `wsl -d Ubuntu -- bash -lc "cd /mnt/c/Users/Windows/Documents/repos/prop-ai && docker compose up --build"` |

## Quy trình bắt buộc

1. **TDD:** viết test trước, chạy và thấy nó fail, viết code tối thiểu, chạy và thấy nó pass. Không có code production nào mà chưa có test fail trước đó.
2. **Commit nhỏ, theo từng module hoặc subtask.** Mỗi module (file nguồn cùng test của nó) là một commit. Không gộp cả task vào một commit.
   - Message theo dạng conventional: `feat(core): …`, `feat(infra): …`, `test(…): …`, `chore: …`, `docs(handover): …`, kèm vài dòng gạch đầu dòng mô tả.
   - Cuối message có dòng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` nếu commit do Claude tạo.
3. **Handover sau mỗi task.** Viết file `_specs/handover/task-NN-<slug>.md` gồm:
   - mục tiêu
   - các file đã tạo hoặc sửa
   - interface công khai
   - lệnh test và kết quả
   - các chỗ lệch so với plan
   - hạn chế
   - những gì task sau cần biết

   Sau đó thêm một dòng vào `_specs/handover/README.md` và commit riêng phần handover. **Thiếu test pass hoặc thiếu handover thì task chưa xong.**
4. **Nhánh:** làm việc trên `feat/prototype`. Không commit thẳng vào `main`. Không push hay merge khi user chưa đồng ý.
5. **Lệch so với plan** thì ghi lại thành một ruling (đã quyết gì, vì sao, sai thì mất gì) trong handover của task đó.

## Luật an toàn (cổng loại của đề, vi phạm là bị loại)

- **SĐT:** chỉ được che SĐT tại `listingService.toView()`. Chỉ vai `owner` có `owner_id` khớp với tin mới thấy số đầy đủ. Che cả số nằm trong `description`, `title` và `address_hint`. Định dạng che: `090****567`.
- **Model không bao giờ nhận** `description` của tin đăng, bất kỳ SĐT nào (kể cả đã che), hay PII của user. Mọi text của user phải qua `scrubPii` trước khi lưu hoặc gửi đi.
- **Hành động cam kết** (đặt lịch, gửi tin) chỉ đi qua `actionGate.execute(id, token)`. Khi thực thi, tham số đọc từ DB, không lấy từ client. Token chỉ dùng được một lần. Hành động tài chính hoặc pháp lý luôn bị chặn.
- **Mọi lần gọi model** đi qua `llm.call()` và được ghi vào `llm_calls`, kể cả lỗi, retry và kiểm tra kết nối. Không gọi `fetch` tới provider từ bất kỳ chỗ nào khác.
- **API key:** chỉ nằm trong RAM. Không được lưu vào DB, file, log, thông báo lỗi, export, localStorage, sessionStorage hay cookie. Chỉ gửi tới `baseUrl` mà user đã nhập.
- **Chống chèn chỉ dẫn:** dữ liệu từ tin đăng chỉ được đưa cho model trong khối `<data>` và đã cắt ngắn. Model chỉ đề xuất JSON; code validate rồi mới quyết định.
- **Không hard-code** dữ kiện của nhiệm vụ mẫu (khu vực, giá, id tin) trong code server hoặc web. Dữ kiện này chỉ được xuất hiện trong file test và `data/sample.json`.

## Ranh giới kiến trúc

- `shared/src/contracts`: nơi **duy nhất** định nghĩa kiểu dữ liệu dùng qua ranh giới module. Không định nghĩa lại kiểu ở chỗ khác.
- `server/src/core`: chỉ code **thuần**. Không gọi DB, không `fetch`, không `Date.now()`; thời gian nhận qua tham số `now`.
- `server/src/infra`: IO. Mỗi bảng DB có đúng một repo sở hữu; module khác không viết SQL.
- `server/src/app`: điều phối (tools, executor, agents, orchestrator), dùng dependency injection.
- Thời gian luôn lấy từ `clock` (giờ do giám khảo đặt), theo múi giờ `+07:00`.
- Mỗi lượt trả lời có tối đa **1 câu hỏi**.

## Không dùng

Python, LangChain hay SDK của LLM, ORM, Redis, Next.js, streaming. Lý do ghi trong `_specs/05-tech-decisions.md`.

## Quy ước

- Code, tên biến, commit message: tiếng Anh. Văn bản hiển thị cho user: tiếng Việt.
- Câu chữ cố định hiển thị cho user nằm trong `server/src/core/reply/copy.ts`.
- Chỉ dùng tên và số điện thoại giả.
