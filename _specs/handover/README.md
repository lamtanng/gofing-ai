# Handover — trạng thái các task

Mỗi task có một file `task-NN-<slug>.md`: mục tiêu · file tạo/sửa · interface công khai · test (lệnh + kết quả) · lệch so với plan (ruling) · hạn chế/TODO · điều task sau cần biết.

| Task | Nội dung | Trạng thái | Test | Handover |
|---|---|---|---|---|
| 1 | Khung monorepo + hợp đồng chung | ✅ Xong | `npx vitest run shared/src/contracts` → 11/11 | [task-01](task-01-scaffold-contracts.md) |
| 2 | Chuẩn hoá tiền tiếng Việt (+ fold) | ✅ Xong | `npx vitest run shared/src/normalize` → 25/25 | [task-02](task-02-money.md) |
| 3 | Chuẩn hoá ngày giờ tiếng Việt | ✅ Xong | `npx vitest run shared/src/normalize/date.test.ts` → 31/31 | [task-03](task-03-date.md) |
| 4 | Che SĐT + lọc PII | ✅ Xong | `npx vitest run server/src/core/privacy` → 25/25 | [task-04](task-04-privacy.md) |
| 5 | SQLite, repos, actionGate | ✅ Xong | `npx vitest run server/src/infra` → 22/22 | [task-05](task-05-db-gate.md) |
| 6 | listingService + nạp dữ liệu | ✅ Xong | `npx vitest run server/src/infra/listings` → 15/15 (+features 5, repo 1) | [task-06](task-06-listings.md) |
| 10 | State machine Search Brief + repo | ✅ Xong (agent song song) | `npx vitest run server/src/core/brief server/src/infra/repos` → 35/35 | [task-10](task-10-brief.md) |
| 11 | Phát hiện chỗ chưa rõ, chọn câu hỏi, copy | ✅ Xong (agent song song) | `npx vitest run server/src/core/clarify server/src/core/reply` → 28/28 | [task-11](task-11-clarify.md) |
| 7 | Khu vực, mốc địa điểm, quãng đường | ✅ Xong (agent song song) | `npx vitest run server/src/core/geo` → 64/64 | [task-07](task-07-geo.md) |
| 9 | Lọc, xếp hạng, slot xem nhà | ✅ Xong (agent song song) | `npx vitest run server/src/core/search` → 52/52 | [task-09](task-09-filter-rank-slots.md) |
| 19 | Khung web, toolbar giám khảo, Cài đặt | ✅ Xong (agent song song) | `npm test` (web) + `npm run build -w web` | [task-19](task-19-web-shell.md) |
| 20 | Màn hình Chat | ✅ Xong (agent song song) | `npm test` (web) | [task-20](task-20-web-chat.md) |
| 21 | Màn hình Brief, Kế hoạch & Log | ✅ Xong (agent song song) | `npm test` (web) | [task-21](task-21-web-brief-plan.md) |
| 8 | Gộp tin trùng (dedupe) | ✅ Xong (agent song song) | `npx vitest run server/src/core/search/dedupe.test.ts` → 21/21 | [task-08](task-08-dedupe.md) |
| 15 | Dữ liệu mẫu `data/sample.json` | ✅ Xong (agent song song) | `npx vitest run server/src/infra/listings/sample.test.ts` → 17/17 | [task-15](task-15-sample-data.md) |
| 12 | Planner (template DAG) | ✅ Xong (agent song song) | `npx vitest run server/src/core/planner` → 31/31 | [task-12](task-12-planner.md) |
| 13 | LLM client, kho key, đo token | ✅ Xong (agent song song) | `npx vitest run server/src/infra/llm server/src/infra/repos/telemetry.test.ts` → 51/51 | [task-13](task-13-llm-client.md) |
| 14 | Hiểu câu (rule/nlu) + composer | ✅ Xong | `npx vitest run server/src/core/nlu server/src/app/agents` → 78/78 | [task-14](task-14-nlu-composer.md) |
| 16 | Tools registry + DAG executor | ✅ Xong | `npx vitest run server/src/app/executor server/src/app/tools` → 17/17 | [task-16](task-16-tools-executor.md) |
| 17 | Orchestrator một lượt | ✅ Xong | `npx vitest run server/src/app/orchestrator` → 16/16 | [task-17](task-17-orchestrator.md) |
| 18 | HTTP API, export, công cụ giám khảo | ✅ Xong | `npx vitest run server/src/http` → 16/16 | [task-18](task-18-http-api.md) |
| 22 | Docker + kiểm tra cổng loại | ✅ Xong | clone sạch → build+up 24s; `scripts/gate-check.sh` 4/4 OK | [task-22](task-22-docker.md) |
| 23 | ARCHITECTURE, DECISIONS, README | ✅ Xong | docs khớp code; token log ước lượng 2 calls 612/244 | [task-23](task-23-docs.md) |
| — | 50 hành trình người dùng với model thật | ⚠️ 10/50 đạt, 0 vi phạm cổng loại | `node --import tsx scripts/journeys/run.ts` (cần LLM_BASE_URL, LLM_MODEL, LLM_API_KEY) | [journeys](journeys-real-model.md) |
| — | Sửa 15 lỗi từ 50 hành trình | ✅ Xong, chưa chạy lại với model thật | `npm test` → 815/815; `MOCK=1 node --import tsx scripts/journeys/run.ts` → 17/50 (trước 11/50), 0 lỗi cổng loại | [journeys-fixes](journeys-fixes.md) |
| — | Giá trị nói sau cùng được dùng ngay, thẻ đặt lịch đi theo user | ✅ Xong, chưa chạy lại với model thật | server+shared 774/774, web 67/67 | [last-value-wins](last-value-wins.md) |
| — | Bộ dữ liệu cỡ app thật (5.000 tin) | ✅ Xong | `npx vitest run server/src/infra/listings/realistic.test.ts` → 16/16; `npm test` → 841/841 | [realistic-dataset](realistic-dataset.md) |
| — | Câu hỏi quãng đường do code trả lời; công cụ đo nhãn của model | ✅ Xong, chưa chạy với model thật | `npm test` → 854/854; `MOCK=1 node --import tsx scripts/nlu-eval/run.ts` → bộ luật 35/73 | [distance-answers-nlu-eval](distance-answers-nlu-eval.md) |
| — | Quãng đường nhiều nơi, nhãn giá cũ, giờ không trống, lỗi gọi model | ✅ Xong, chưa chạy lại 50 hành trình | server+shared 813/813, web 68/68 | [places-price-hour-errors](places-price-hour-errors.md) |
| — | `DISABLED_STEPS` để so bước code với model | ✅ Xong | cùng lượt test trên | [disabled-steps](disabled-steps.md) |
| — | Model biết màn hình đang có gì (`state`); đưa `DISABLED_STEPS` và 9 bản sửa vào `feat/prototype` | ✅ Xong, chưa chạy với model thật | `npm test` → 883/883; `MOCK=1` nlu-eval 42/81 → 45/81 sau khi code kiểm tra | [screen-state](screen-state.md) |
| — | Báo sau khi xác nhận; nhãn `ask_status` trả lời "xong chưa?" | ✅ Xong, chưa chạy với model thật | `npm test` pass; `MOCK=1` nlu-eval 42/85 → 45/85 | [confirm-note-status](confirm-note-status.md) |
| — | Hỏi đúng chỗ chưa rõ (mục 3 của đề) | ✅ Xong, chưa chạy lại 50 hành trình với model thật | server+shared 883/883, web 69/69 | [ask-the-right-thing](ask-the-right-thing.md) |
| — | Chọn căn thì đi tới đặt lịch | ✅ Xong | server+shared 888/888, web 69/69 | [choose-then-view](choose-then-view.md) |
| — | Hai bộ đo chờ và gửi lại khi provider giới hạn gọi | ✅ Xong, chưa chạy với model thật | `pacedFetch.test.ts` 7/7; provider giả: 2 lần chờ, 0 lần gọi lỗi | [paced-measuring-runs](paced-measuring-runs.md) |
| — | Điều kiện của từng hành động (`NEEDS`) | ✅ Xong | server+shared 936/936, web 70/70 | [preconditions](preconditions.md) |
| — | Kiểm tra trước khi nộp, viết lại README và DECISIONS | ✅ Xong | 1002/1002; container 32/32, gate-check đạt | [submission-check](submission-check.md) |
| — | Ba lỗi lộ ra khi chạy với Gemini thật (A08, so sánh 2 căn, địa điểm nói rời) | ✅ Xong, chưa chạy lại với model thật (hết quota) | 76 file, 1.008 pass; phát lại JSON thật của Gemini ra đúng | [real-model-replay-fixes](real-model-replay-fixes.md) |
| — | Hai nhãn mới `ask_slots`, `ask_distance`; câu hỏi khung giờ không tự đặt lịch | ✅ Xong, chưa chạy với model thật (hết quota) | 23 test mới; phát lại cuộc chat "CN còn lịch k?" ra đúng | [slot-and-distance-labels](slot-and-distance-labels.md) |
| — | Giao diện dễ nhìn, giống chatbot | ✅ Xong | 1.023 pass trên nhánh riêng; sau khi gộp với hai nhãn mới: 76 file, 1.046 pass, web build được; ảnh chụp 1366 px và 390 px | [ui-polish](ui-polish.md) |
| — | Model được biết tên chủ nhà của các căn đang hiện; câu hỏi "căn nào…?" trả lời cho cả danh sách | ✅ Xong, chưa chạy với model thật | 76 file, 1.060 pass; phát lại 3 lượt sai của phiên test tay ra đúng | [owner-names-list-questions](owner-names-list-questions.md) |
| — | Model gắn nhãn cách chỉ căn (đang mở, thứ tự, chủ nhà, cả danh sách), code tra ra căn; nhật ký lưu cách model đọc từng lượt | ✅ Xong, chưa chạy với model thật | 77 file, 1.083 pass; phát lại 2 lượt sai của phiên test tay ra đúng | [pointing-at-a-listing](pointing-at-a-listing.md) |
| — | Sửa các lỗi lộ ra khi chạy 50 hành trình với model thật (31/50); nhãn `cancel`; công cụ phát lại | ✅ Xong trên `feat/post-deadline`; 4 mệnh đề prompt mới chưa đo với model thật | 78 file, 1.117 pass; phát lại câu trả lời thật: 43/50, 0 lỗi cổng loại | [real-run-fixes](real-run-fixes.md) |
| — | Danh sách hiện tối đa 10 căn thay vì 5; so sánh cả màn hình lấy 5 căn tốt nhất | ✅ Xong trên `feat/post-deadline` | 78 file, 1.118 pass; phát lại 43/50 không đổi | [show-ten-listings](show-ten-listings.md) |
| — | Nhãn chủ đề cho câu hỏi về căn (xin số, giá, thú cưng); hỏi cách đặt lịch là `book`; nút đặt lịch trên thẻ đơn | ✅ Xong trên `feat/post-deadline`; 2 mệnh đề prompt chưa đo với model thật | 78 file, 1.128 pass; phát lại 43/50 không đổi | [question-topic-and-book-button](question-topic-and-book-button.md) |
| — | Thẻ tin dễ đọc: khung riêng, thông số có tên, hiện chính sách thú cưng | ✅ Xong; đã gộp vào `feat/post-deadline` | 1.126 pass | [listing-cards](listing-cards.md) |
