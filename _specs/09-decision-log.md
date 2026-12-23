# 09 — Nhật ký quyết định chi tiết

> Bản đầy đủ của các ruling trong lúc làm (23/12/2026), kèm "sai thì mất gì". Bản tóm tắt để đọc trước là [DECISIONS.md](../DECISIONS.md). Các handover ghi "DECISIONS §n" là trỏ tới mục n của file này. Mục 7 và 8 (hạn chế, phần còn thiếu) đã được thay bằng mục 5 và 6 của DECISIONS.md.

---

## 1. Stack và những thứ cố ý không dùng

### 1.1 Stack đã chọn

| Lớp | Lựa chọn | Lý do |
|---|---|---|
| Runtime | Node 26, TypeScript strict, npm workspaces `shared/`, `server/`, `web/` | Một ngôn ngữ cho cả server, web và hợp đồng dữ liệu; `shared/src/contracts` dùng chung thật sự, không phải sao chép kiểu |
| Backend | Fastify 5, zod 3, `fetch` thuần cho LLM | Nhẹ, `inject()` để test API không cần mở cổng; zod validate mọi output của model |
| DB | `node:sqlite` (có sẵn trong Node) | Không cần build native (`better-sqlite3` dễ hỏng khi build Docker); một file DB trên volume |
| Frontend | React 19 + Vite + Tailwind 4 + TanStack Query, không router | Build nhanh, Fastify phục vụ bản build tĩnh trong cùng container |
| Test | Vitest (+ jsdom cho web) | Một runner cho cả ba workspace |
| Đóng gói | Dockerfile multi-stage, compose 1 service, cổng 8080 | Giám khảo chỉ cần Docker; một container ít điểm hỏng |

**Các hướng đã cân nhắc** (design §2):

| Hướng | Đánh đổi | Kết quả |
|---|---|---|
| **A. Fastify + React/Vite + SQLite, 1 container** | Ít điểm hỏng, build nhanh; phải tự nối frontend với API | **Chọn** |
| B. Next.js fullstack | Một codebase, nhưng build Docker chậm và dễ vướng ranh giới server/client khi phải giữ key chỉ ở RAM backend | Loại |
| C. Python FastAPI + React | Hai ngôn ngữ trong 8 giờ, thêm một service | Loại |

### 1.2 Cố ý không dùng

| Không dùng | Vì sao |
|---|---|
| Python | Thêm ngôn ngữ thứ hai và một service; mọi việc đều làm được bằng TS |
| LangChain hoặc SDK của provider | Đề yêu cầu chạy với mọi provider OpenAI-compatible và đo **mọi** lần gọi. Một hàm `llm.call()` gọi `fetch` thuần dễ kiểm soát hơn: biết chắc request đi đâu, ghi log ở mọi nhánh, không có retry hay telemetry ẩn |
| ORM | 15 bảng đơn giản; SQL viết tay trong repo, mỗi bảng một repo sở hữu. ORM thêm lớp phụ thuộc mà không giảm rủi ro |
| Redis | Cache chỉ cần `Map` trong RAM (prototype một tiến trình) |
| Next.js | Xem hướng B ở trên |
| Streaming | Không bắt buộc; nhiều provider không trả `usage` khi stream, mà đo token là cổng loại |
| Function calling / tools API | Schema tools tốn token mỗi lần gọi và không phải provider nào cũng hỗ trợ giống nhau. Dùng `response_format: {type: "json_object"}` khi provider nhận; bị từ chối thì gọi lại không có nó (có `retry_of`) và bóc JSON từ text (`extractJson`) |

---

## 2. Kiến trúc agent và cách gọi model

| Quyết định | Phương án khác | Lý do | Giá phải trả |
|---|---|---|---|
| **Một orchestrator viết bằng code + công cụ xác định + 2 module model (`nlu`, `composer`)** | Multi-agent (planner/searcher/scheduler/writer, mỗi agent gọi model) | Rẻ, kiểm soát được; đề trừ điểm khi spawn nhiều agent cho việc đơn giản. Lõi an toàn nằm hết trong code | Kém linh hoạt với yêu cầu lạ ngoài template |
| **Soạn trả lời theo cách B (hybrid)**: template cho lượt thường, model chỉ cho đoạn so sánh và tin nhắn chủ nhà (gộp 1 lần gọi) | A. Model viết mọi câu trả lời (~4–5 lần gọi cho nhiệm vụ mẫu) | ~2 lần gọi cho nhiệm vụ mẫu; câu chữ cố định nằm ở `server/src/core/reply/copy.ts`, test được (tối đa 1 dấu `?`, không có "trong ngân sách") | Văn của lượt thường hơi khô |
| **Fast path bằng rule, khớp chặt** (nút bấm, "căn thứ N", "có căn mới?", sửa đúng 1 tiêu chí); câu tự do luôn gọi nlu | Rule hiểu rộng hơn để tiết kiệm thêm token | Rule bắt sai nguy hiểm hơn tốn thêm 1 lần gọi; câu ghép trả null để nlu xử lý | Bỏ sót vài cách nói ngắn lạ |
| **Rule parser đủ để chạy nhiệm vụ mẫu ở mock mode** | Mock trả JSON cố định | Giám khảo chạy được ngay khi chưa nhập key; rule parser cũng là fallback khi nlu lỗi | Phải bảo trì hai đường hiểu câu cùng schema |
| **Plan sinh từ template DAG trong code** (0 token) | Model planner sinh plan mỗi lượt | Ổn định, rẻ, không hard-code: DAG thay đổi theo `goals[]` và Brief. `validatePlan` sẵn sàng kiểm tra plan do model đề xuất nếu sau này thêm fallback | Ý định ngoài template chưa có plan (model planner fallback chưa làm) |
| **Model trích cụm gốc**; ngày, mốc do code tính. Riêng khu vực, ngân sách và thú cưng, model gửi kèm `value`, code kiểm tra rồi mới dùng (`normalizePatch`). Điều câu nói rõ (căn nào, ngày nào, bao nhiêu căn, trừ quận nào) thì code tự đọc và thắng model (`reconcile`) | Chỉ lấy cụm gốc (cách ban đầu); tin hẳn số của model | Rule không đọc được "chục triệu", "Thảo Điền"; model nhỏ có thể sai số 0 hoặc sai ngày, nên code thắng khi đọc được, còn lại là giả định có nút Sửa | Prompt nlu dài thêm ~60 token (ước lượng) mỗi lần gọi; khi không có model vẫn không hiểu các cách nói này |
| **Gọi model từ backend**, key chỉ ở RAM backend | Gọi từ trình duyệt (đề cho phép giữ key trong tab) | Tránh lỗi CORS với Ollama/gateway; che SĐT và đo token tập trung một chỗ | Restart server là mất key (chấp nhận được) |
| **Không tự sửa base URL** (`localhost` → `host.docker.internal`) | Tự đổi để "chạy được" | Đề yêu cầu key chỉ gửi tới URL user nhập. Chỉ gợi ý trong màn Cài đặt; compose có `extra_hosts: host.docker.internal:host-gateway` | Giám khảo phải tự nhập đúng URL |

---

## 3. Giả định nghiệp vụ

| # | Câu hỏi | Trạng thái | Quyết định |
|---|---|---|---|
| Q1 | "Thứ 7 này" khi hôm nay là T7 hoặc CN | Chốt nội bộ | Hôm nay là T7 → hôm nay (kèm `alt_date` là T7 tuần sau, dùng khi hôm nay hết slot); hôm nay CN → T7 kế tiếp. "Thứ X này" đã qua trong tuần → tuần sau. Luôn nêu ngày đã hiểu thành giả định sửa được (ví dụ "Thứ 7, 19/12/2026") |
| Q2 | Tin trùng | **BTC đã trả lời** | Gộp thành một tin đại diện (bản cập nhật gần nhất) kèm `merged_ids` và khoảng giá/lịch sử giá. **Chỉ tự gộp khi độ tin cậy cao**; giống một phần → nhãn "có thể trùng", không gộp. Có test bắt buộc chống gộp nhầm (cùng chung cư, cùng môi giới, khác tầng/mã căn). SĐT đối chiếu chỉ xử lý nội bộ dạng băm HMAC |
| Q3 | Tin giá cũ (`price_updated_at` > 30 ngày) | **BTC đã trả lời** | Vẫn hiện, nhãn "Giá có thể đã thay đổi", phạt −0.15 khi xếp hạng. Khi so ngân sách là **chưa xác nhận** (`budget_status = unconfirmed`), không bao giờ ghi "trong ngân sách". Lọt shortlist → tin nháp hỏi giá hiện tại, tình trạng còn trống, phí liên quan; gửi vẫn qua thẻ xác nhận. Trước đặt cọc/đề nghị giá bắt buộc xác nhận lại giá |
| Q4 | Vai owner là owner nào | Chốt nội bộ | Chọn vai owner phải nhập kèm `owner_id`. Chỉ tin có `contact.owner_id` khớp mới hiện số đầy đủ (cả trong `title`, `address_hint`, `description`); mọi tin khác vẫn che. Kiểm tra tại `listingService.toView()` |
| Q5 | `pet_policy: unknown` | Giả định | Không tính là khớp. Chỉ bổ sung khi có ít hơn 3 kết quả, kèm nhãn "Chưa rõ chính sách thú cưng — nên hỏi chủ nhà", phạt −0.20 khi xếp hạng, và tự thêm câu hỏi vào tin nháp |

**Giả định khác:**

- **Danh tính user:** không đăng nhập. Mỗi vai có một user demo cố định; Brief gắn với user đó. "Phiên mới" chỉ xoá ngữ cảnh hội thoại, Brief giữ nguyên.
- **Vai guest** được đặt lịch và gửi tin, vẫn qua thẻ xác nhận như renter. Đề chỉ yêu cầu phân quyền theo vai cho việc che SĐT.
- **Owner vẫn chat như renter**, chỉ khác ở quyền xem số của tin mình.
- **"Căn mới":** tin chưa có trong kho ở lần tìm trước, hoặc `posted_at > last_search_at`. Căn cũ chưa hiện ra chỉ gọi là "chưa xem".
- **Quãng đường:** haversine × 1.3, ghi "≈ X km (ước tính)", kèm thời gian xe máy ở 20 km/h. Mốc không có trong `places` → báo chưa có dữ liệu, không đoán.
- **Ngân sách "tối đa"** là trần cứng. Tin vượt ≤ 5% chỉ được gợi ý khi không còn kết quả nào, có nhãn.
- **Clock:** giờ hiện tại là giờ giám khảo đặt cộng thời gian thực đã trôi; mọi ngày giờ theo `+07:00`. Module lõi không gọi `Date.now()`, nhận `now` qua tham số. TTL token xác nhận tính theo giờ thực.
- **Slot xem nhà:** chỉ slot có trong `viewing_slots`, sau `now`, chưa có trong `bookings`. Giờ user muốn không có trong danh sách → hỏi lại kèm slot còn trống. Căn tốt nhất không còn slot đúng ngày → **không tự đổi căn**, hỏi 1 câu với 2 lựa chọn.
- **Hành động cam kết là mô phỏng:** ghi DB và audit, không gửi SMS/email thật.
- **Tin nhắn sửa trên thẻ xác nhận** được thực thi nguyên văn bằng code, không đưa lại cho model. Thiết kế yêu cầu nội dung sửa vẫn qua `scrubPii` (design §17.5). Route `POST /api/confirmations/:id/edit` lọc `text` và `note` bằng `scrubPii` trước khi gọi `actionGate.edit`.
- **"Model nhỏ cho việc đơn giản":** giám khảo chỉ nhập một model, nên việc đơn giản làm bằng code, không gọi model.

---

## 4. Tham số đã chốt

| Tham số | Giá trị | Ở đâu trong code | Ghi chú |
|---|---|---|---|
| Ngưỡng giá cũ | > 30 ngày (đúng 30 ngày chưa cũ) | `STALE_PRICE_DAYS` (`core/search/filter.ts`) | Theo đề |
| Tiêu chí Brief thành stale | > 14 ngày từ `confirmed_at` | `STALE_AFTER_MS` (`core/brief/stateMachine.ts`) | Tự quyết |
| Gộp tự động | < 30 m, diện tích lệch ≤ 3%, cùng chủ, cùng PN, không mâu thuẫn định danh căn | `MERGE_MAX_M`, `MERGE_MAX_SIZE` (`core/search/dedupe.ts`) | Tự quyết theo cảnh báo của BTC |
| "Có thể trùng" | < 100 m, diện tích lệch ≤ 10%, cùng chủ | `MAYBE_MAX_M`, `MAYBE_MAX_SIZE` | |
| Trọng số xếp hạng có mốc | `0.40·giá + 0.30·quãng đường + 0.15·diện tích + 0.15·độ mới` | `WEIGHTS_WITH_LANDMARK` (`core/search/rank.ts`) | Giá quan trọng nhất với người thuê; mốc được nêu rõ thì quãng đường đứng thứ hai |
| Trọng số không mốc | `0.55·giá + 0.25·diện tích + 0.20·độ mới` | `WEIGHTS_NO_LANDMARK` | |
| Phạt | giá cũ −0.15, pet `unknown` −0.20 | `PENALTIES` | Giá cũ xếp thấp hơn tin tương đương giá mới (BTC); pet chưa rõ là rủi ro bị từ chối |
| Nới điều kiện | pet `unknown` khi < 3 kết quả; ngân sách +5% khi 0 kết quả | `PET_UNKNOWN_MIN_RESULTS`, `BUDGET_RELAX_TOLERANCE` | Luôn có nhãn |
| TTL token xác nhận | 10 phút | `CONFIRMATION_TTL_MS` (`infra/gate/actionGate.ts`) | |
| Shortlist mặc định | 3 (tối đa 10) | `DEFAULT_SHORTLIST_N` (`core/planner/blocks.ts`) | Dùng khi goal cần shortlist mà không có `rank:N` |
| Budget nút model | nlu 700/200 token, composer 900/450 token | `BLOCK_BUDGETS` | Tổng plan + 20% dự phòng (`RESERVE_PCT`) |
| `max_tokens` | nlu 200, composer 450, composer chế độ ngắn 225 | `MAX_TOKENS` (`app/agents/prompts.ts`) | Retry lần 2 dùng ×1.5 |
| Áp lực ngân sách | ≥ 80% → composer chế độ ngắn; ≥ 100% → template, không gọi model | `createBudget` (`app/executor/budget.ts`) | |
| Timeout request model | 20 giây | `infra/llm/client.ts` | |
| Ước lượng token khi provider không trả usage | ký tự / 3.5, làm tròn lên | `estimateTokens` (`infra/llm/usage.ts`) | `usage_source: "estimated"` |

---

## 5. Ruling khi triển khai (lệch so với plan)

Tóm tắt các mục "Lệch so với plan" trong `_specs/handover/task-*.md`. Mỗi ruling có lý do và cái giá nếu sai trong handover tương ứng.

| Task | Ruling chính |
|---|---|
| 1 — Contracts | Test chia 3 file theo module; `ExportLogSchema.plan` là `record \| null` để task không có plan vẫn hợp lệ |
| 2 — Tiền | Thêm `fold()` dùng chung (bỏ dấu, `đ → d`); hỗ trợ thêm số VND viết thường (`12.000.000đ`) và "trở lên/trở xuống"; chỉ lấy biểu thức tiền đầu tiên |
| 3 — Ngày | Thêm `toVnIso`, khung "trưa" 11–13, `explain` có giờ khi câu có giờ |
| 4 — PII | `scrubPii` tìm mọi khoảng PII trước rồi mới giải quyết chồng lấn theo ưu tiên email > STK > SĐT > CCCD (cùng kết quả với quét tuần tự) |
| 5 — DB, gate | Schema là chuỗi TS (`schema.ts`) thay vì file `.sql` để tsx, vitest, Docker nạp giống nhau; thêm `invalid_params`, `executor_failed`; thêm cột `options_json`, `editable_json`; một repo `confirmations` sở hữu cả `audit_log` |
| 6 — listingService | Xử lý phủ định khi trích đặc điểm ("không có máy giặt"); importer nhận cả mảng tin đăng trần |
| 7 — Khu vực | Viết tắt `bt`, `pn`… trong câu chỉ nhận khi đi sau `q.`/`quận` (vì "2PN" là 2 phòng ngủ); Quận 2, Quận 9 giữ riêng, không gộp vào Thủ Đức; nhãn quãng đường dùng dấu chấm thập phân |
| 8 — Gộp trùng | Phủ quyết theo từng loại định danh (tầng / mã căn / block), không so cả tập token; union-find có chốt chống gộp bắc cầu; `maybe_dups` trỏ tin đại diện; ngưỡng 30 m là khoảng cách, không phải thời gian đăng; chưa dùng độ giống chữ (dễ gộp nhầm) |
| 9 — Lọc, xếp hạng | Thêm `filterWithFallback` ở core; `budget_min_vnd` không dùng để lọc; `size_min_m2` là lọc cứng; không có ngân sách thì tin giá mới là `within` (UI chỉ nên nói "trong ngân sách" khi Brief có ngân sách); `score` làm tròn 4 chữ số để hoà ổn định |
| 10 — Brief | `brief_editor`/`quick_reply` ghi đè giá trị confirmed, không tạo conflict; giá trị explicit mới trên tiêu chí stale ghi đè thành confirmed; inferred khác giá trị confirmed bị bỏ qua; `save` dùng `SAVEPOINT` để lồng được trong transaction ngoài |
| 11 — Clarify | Thêm loại `stale_criterion` (ưu tiên thấp nhất); quy ước `value` của nút (`old`/`new`, `confirm`/`remove`, tên intent); bỏ `missing_required:areas` khi đã có `landmark`; cụm `raw` của user được bỏ `?` và cắt 40 ký tự để không thành 2 câu hỏi |
| 12 — Planner | `total_budget` = tổng × 1.2 (plan mẫu ra 1920/780/2/25680, khác số minh hoạ 2600/800/3/30000 ở design §8.4); câu chữ `goal`/`risks` viết chung chung, không chứa dữ kiện mẫu; tự thêm `search`/`rank` khi cần; thêm `call_ids` cho S1; `done_when.args` của `decide`/`compose` có thêm `target`, `parts` |
| 13 — LLM client | Lần gọi lỗi vẫn tính input ước lượng; `call()` trả thêm `call_ids` (fallback JSON mode sinh 2 bản ghi); chỉ fallback JSON mode khi 400/415/422 có nhắc `response_format`/`json`; `redirect: 'error'`; `chatCompletionsUrl` nhận cả URL đã có `/chat/completions`; `sanitizeError` chặt hơn plan; key bắt buộc không rỗng (Ollama nhập chuỗi bất kỳ); `DEFAULT_TASK_ID = 'T1'` |
| 14 — nlu, composer | Cache là wrapper `createCachedLlm` đứng trước `llm.call`; thêm `mockResponder` (mock vẫn đi qua `llm.call` nên vẫn được ghi log); agents dùng interface cấu trúc `LlmLike` (app không import infra); `ruleParse` tìm khu vực cả khi câu không có "ở/tại"; `normalizePatch` có thể đổi key (cận dưới → `budget_min_vnd`; "khoảng X" lấy cận trên +10%) |
| 15 — Dữ liệu mẫu | 24 tin với các nhóm ca khó chồng nhau; căn tốt thiếu slot T7 (L006) đặt ở hạng 2 để test e2e của căn hạng 1 vẫn có slot; cặp "có thể trùng" đặt ở Gò Vấp, ngoài tập ứng viên nhiệm vụ mẫu |
| 16 — Tools, executor | Thêm repo `commitLog` cho `bookings`/`sent_messages`; handler tra theo `subtask.id` (id sinh theo goals, orchestrator dựng map từ `agent` và `done_when`) |
| 19 — Web shell | Viết test cho web dù plan không yêu cầu; jsdom khai báo theo file; Tailwind 4 qua `@tailwindcss/vite`; lưu cấu hình model không dùng `useMutation` (mutation cache giữ biến request, tức giữ key) |
| 20 — Chat | Nhãn tin đăng chép nguyên văn sang `web/src/copy.ts` (web không import được code server); nút "Bỏ qua" chỉ ẩn thẻ ở trình duyệt (chưa có endpoint huỷ); khoá Xác nhận khi có sửa đổi chưa lưu; đổi vai/Phiên mới/Reset xoá hội thoại đang hiển thị (tránh lộ số đầy đủ của vai owner) |
| 21 — Brief, Kế hoạch & Log | Hiện cả tiêu chí `missing` để thêm được từ màn Brief; nút Xác nhận cho cả `inferred` và `stale`; tổng token tính ở client từ `calls` |

| 17 — Orchestrator | nlu và cập nhật Brief chạy trước khi lập plan (goals lấy từ nlu), S1/S2 trong plan chỉ trả lại kết quả đã có; tạo đề xuất mới thì huỷ thẻ đang chờ cũ (không để hai lịch hẹn treo cùng lúc); lượt chọn căn hoặc bấm nút soạn tin bằng template (0 token); đã chọn được slot thì không hỏi `viewing_time`, nêu thành giả định sửa được trên thẻ; câu ≥ 2 goal nhưng thiếu tiêu chí bắt buộc thì tìm rồi hỏi, chưa lập plan |
| 18 — HTTP | Reset seed lại `data/sample.json` và **giữ giờ giám khảo** (đặt lại giờ giữa các lần thử là việc của giám khảo, không nên mất khi reset); DB ở `var/` chứ không ở `data/` (volume sẽ che `sample.json`); vai mặc định `guest`, `user_id` suy ra từ vai; `hash_secret` cho hash SĐT tự sinh một lần và lưu trong `app_state` (không phải key, cần để gộp trùng ổn định qua restart); lọc PII nội dung sửa ở route; executor đặt lịch kiểm lại slot lúc thực thi; lịch sử trả về được che lại theo vai hiện tại |
| 22 — Docker | Volume gắn `/app/var`; chạy `node --import tsx` (không `npx`, tránh gọi mạng lúc khởi động); user `node`, không root; image giữ dev deps để không cần bước compile server; thêm `scripts/gate-check.sh` |
| Test tay | Suy số phòng từ số người ("2 người lớn và 1 em bé" → 2 PN): mỗi cặp người lớn 1 phòng, có trẻ em thêm 1 phòng. Luôn là giả định `inferred`, hiện kèm lý do và nút Sửa; số phòng nói rõ thì thắng. Sai thì user bấm Sửa một lần. "khoảng X" vẫn tìm ±10% nhưng giờ nói rõ trong giả định. Body JSON rỗng được chấp nhận (curl của giám khảo) |
| Test tay (value) | Thêm `value` vào `patch` cho khu vực và ngân sách (user duyệt 23/12/2026, sửa design §17.1). Sửa lỗi "thủ đức bình thạnh" chỉ giữ quận đầu. Khi code và model ra số tiền khác nhau thì lấy số của code, chưa hỏi lại |
| Test tay (intent) | Mọi nhãn `intent` phải có câu trả lời, chỉ hỏi ngược là chưa đủ (user duyệt 23/12/2026). Câu trả lời lấy từ `copy.ts` và dữ liệu tin, không gọi thêm model. Không liệt kê mẫu câu "bạn là ai", "xin chào"…: model gom câu về nhãn, code xử lý nhãn |
| Test tay (trả lời) | Model được đọc câu hỏi đang chờ và các nút, không đọc cả lịch sử chat (user duyệt 23/12/2026). Đủ để hiểu "cái mới đi", chỉ tốn thêm token ở lượt có câu hỏi, và không đưa nội dung tin đăng từ câu trả lời cũ vào prompt |
| Test tay (0 kết quả) | Luôn gợi ý thay đổi khác, nhưng chỉ gợi ý những gì chắc chắn có kết quả (user duyệt 23/12/2026). Không có thì chỉ báo chưa có căn khớp |
| Test tay (chưa có tiêu chí) | "Mình muốn thuê nhà": nêu số căn đang có rồi hỏi khu vực, không liệt kê vài căn bất kỳ (user duyệt 23/12/2026). Nhãn "Trong ngân sách" chỉ có khi user đã nêu ngân sách |
| Kịch bản (đổi giờ xem) | Đổi ngày hoặc giờ khi đang có thẻ đặt lịch: huỷ thẻ cũ, làm thẻ mới cho đúng căn đó, giữ tin nhắn đã sửa (user duyệt 23/12/2026). Còn đang hỏi giữ ngày cũ hay mới thì chưa huỷ |
| Test tay (điều kiện của từng hành động) | Model chỉ nói user muốn gì; làm được hay không do code xét theo bảng `NEEDS` (`core/flow/preconditions.ts`), xét lại lần nữa lúc bấm Xác nhận (user duyệt 23/12/2026). Căn đã có lịch xem thì "chốt căn" không tạo thẻ mới mà nhắc lịch đang có. Đổi vai sang user khác thì huỷ các thẻ đang chờ. Hai lịch cách nhau dưới 60 phút chỉ cảnh báo, không chặn. Sai thì mất gì: giám khảo đổi vai giữa chừng phải tạo lại thẻ |
| Test tay ("lấy căn này nha") | Chọn một căn luôn đi tới đặt lịch, kể cả khi model kèm thêm việc soạn tin; chỉ soạn tin riêng khi user nhờ nhắn. Hỏi ngày và giờ trong một câu, nút là slot trống thật (tối đa 6). Gửi tin xong mà chưa có lịch xem căn đó thì gợi ý các slot (user duyệt 23/12/2026). Đề: đặt lịch và gửi tin là hai hành động riêng, "thiếu giờ thì hỏi kèm các khung giờ còn trống". Sai thì mất gì: user chỉ muốn đánh dấu một căn vẫn bị hỏi giờ xem; bỏ qua được |
| Rà mục 3 của đề (tiền và ngày) | Model không trả số tiền hay ngày; cụm khó đọc thì viết lại bằng chữ số (`plain`), code tính. Đo trên gemini-3.5-flash-lite, 14 cụm × 3 lần: model viết thẳng 12, 13, 12/14; viết lại rồi code tính 14/14 cả 3 lần. Sai thì mất gì: prompt nlu dài thêm khoảng 40 token ước lượng mỗi lần gọi; không có key thì cụm lạ bị hỏi lại |
| Rà mục 3 của đề ("căn đó") | Model chỉ ghi số căn khi user nói số (đo 3/8 → 8/8 cụm); không có số thì là căn đang xem, chưa xem căn nào thì hỏi. Không dùng danh sách từ. Sai thì mất gì: user tả căn bằng lời khác ("căn có ban công") khi đang xem một căn thì app hiểu là căn đang xem; thẻ đặt lịch vẫn hiện rõ căn trước khi xác nhận |
| Rà mục 3 của đề (JSON của model) | Trường rỗng được phép thiếu, chỉ `intent` bắt buộc: JSON ngắn hơn (~58 token ra) và không bị cắt ở 200 token rồi phải gọi lại |
| Test tay (giá trị nói sau cùng) | User nói lại một tiêu chí (giá, khu vực, ngày xem…) thì dùng ngay giá trị mới, nêu cả hai và có nút "Dùng lại …"; chỉ hỏi khi không chắc user nói giá trị nào (user duyệt 23/12/2026, **thay** luật "không ghi đè, luôn hỏi" ở các dòng cũ). Sai thì mất gì: một lần bấm nút; giám khảo chờ một câu hỏi trước khi đổi sẽ thấy app đổi trước rồi cho quay lại |
| Test tay (thẻ đặt lịch đi theo user) | Chuyển sang căn khác thì huỷ thẻ của căn cũ, kể cả khi căn mới hết lịch. Đổi ngày sau khi đã xác nhận: tạo thẻ mới và báo rõ lịch cũ vẫn còn, vì app chưa huỷ được lịch đã xác nhận |
| 50 hành trình (câu gốc thắng model) | Model trả sai chỉ số căn, bỏ sót ngày, tự thêm `rank:1` hoặc thêm quận: code đối chiếu với câu gốc trước khi dùng (`core/nlu/reconcile.ts`). Sai thì mất gì: câu nói lạ mà rule đọc nhầm sẽ đè lên cách hiểu đúng của model; đã giới hạn ở những mẫu rất rõ (mã tin có trong dữ liệu, "căn N", tên thứ, "trừ/không thích") |
| 50 hành trình (thu hẹp khu vực) | "trừ Quận 7", hoặc chọn lại một phần các quận đã chốt, được áp thẳng, không hỏi "cũ hay mới" (lệch design §8.4: chỉ giá trị **mâu thuẫn** mới hỏi; thu hẹp thì không mâu thuẫn). Đổi sang quận khác vẫn hỏi. Hiện ở dòng giả định kèm nút Sửa |
| 50 hành trình (chỉ nói ngày xem) | Câu chỉ đổi ngày/giờ xem khi đang có danh sách: đặt lịch cho căn câu đó nói tới, không rõ căn nào thì hỏi chọn căn, không tìm lại. "Căn tốt nhất" chỉ được tự chọn khi user nói vậy hoặc khi vừa tìm trong cùng câu |
| 50 hành trình (prompt) | Prompt nlu dài thêm ~70 token ước lượng mỗi lần gọi (quy ước đếm căn, `exclude_areas`, `value` cho thú cưng); composer thêm ~55 (giá dạng chữ, `facts`). Đổi lại bớt các lượt hỏi lặp, mỗi lượt là một lần gọi nlu |
| Test tay (ngữ nghĩa do model gắn nhãn) | User chốt 23/12/2026: việc hiểu nghĩa (câu này hỏi gì, cụm nào là địa điểm) do model gắn nhãn, code chỉ kiểm tra dữ kiện. Bước đầu áp cho địa điểm: bỏ luật "địa điểm phải đứng sau tới/đến/gần/cách" trong `reconcile` (luật này làm mất "…xa hơn **từ** ngã tư thủ đức"). Code còn giữ 3 phép kiểm: cụm có trong câu hoặc có trong `places`; không chỉ là từ so sánh ("gần nhất", "xa hơn"); không trùng quận mà chính câu đó nêu là nơi muốn ở. Các danh sách từ khác trong `reconcile` (đặt lịch, tin mới, loại trừ quận) **chưa gỡ**: chờ số đo từ `scripts/nlu-eval`. Sai thì mất gì: model gắn nhầm một cụm có thật trong câu thành địa điểm thì app báo "chưa có dữ liệu địa điểm" sai chỗ |
| Test tay (câu hỏi quãng đường) | "Căn nào gần X hơn?" khi đang có danh sách do code trả lời: cùng các căn, xếp từ gần đến xa, nêu km từng căn; không tìm lại và không gọi composer (user duyệt 23/12/2026). Mốc không có dữ liệu thì câu báo thiếu là toàn bộ câu trả lời. Sai thì mất gì: user muốn vừa so sánh vừa hỏi một mốc không có dữ liệu thì chỉ nhận câu báo thiếu, phải hỏi so sánh lại |
| Test tay (model biết màn hình đang có gì) | Mỗi lần gọi nlu gửi kèm `state` = số căn đang hiện, vị trí căn đang xem, giờ của thẻ đặt lịch đang chờ, cùng một luật ngắn: câu nói về các căn đang hiện không phải là tìm mới; có thẻ chờ mà nêu ngày giờ khác là đổi lịch (user duyệt 23/12/2026). Vì sao: trước đó model không biết đang có danh sách hay thẻ nào, nên "so sánh đi", "căn đó", "đổi sang chủ nhật" dễ bị gắn nhãn tìm kiếm. `state` chỉ gồm con số và nhãn giờ do code dựng, không có nội dung tin đăng. Sai thì mất gì: ~117 token ước lượng mỗi lần gọi khi màn hình có nội dung, và model có thể dựa vào `state` để bỏ goal `search` ở câu thật sự đổi tiêu chí; khi đó app không tìm lại, user phải nói rõ hơn. Chưa đo với model thật |
| Test tay (đường tắt chỉ tắt tạm) | Bước đường tắt (`fastPath`: "căn thứ 2 đi", "Có căn nào mới không?", "giá dưới 13tr") **vẫn nằm trong code và mặc định bật**, đúng design §9. Khi thử "mọi câu đều do model đọc" thì tắt bằng `DISABLED_STEPS=shortcuts` (user chốt 23/12/2026: "tạm tắt thôi"). Vì sao chưa bỏ hẳn: mỗi câu ngắn sẽ tốn thêm một lần gọi model, đề có chấm token, và chưa có số đo model đọc các câu này tốt tới đâu; bộ `scripts/nlu-eval` có nhãn `shortcut` để đo. Bấm nút, chặn đặt cọc (`finance`) và đối chiếu câu gốc (`reconcile`) không tắt trong bản thử |
| Test tay (báo sau khi xác nhận) | Bấm Xác nhận xong, server ghi một dòng vào cuộc chat ("Đã đặt lịch xem L… lúc …", "Đã gửi tin nhắn cho chủ nhà căn L…") và trả dòng đó trong `blocks` của `execute` (user duyệt 23/12/2026). Trước đó thẻ chỉ đổi chữ thành "Đã thực hiện" nên user phải hỏi lại "xong chưa". Dòng này do code viết từ tham số đã lưu của thẻ, 0 token. Lệch design §11: `execute` trả thêm `blocks`; đường thực thi vẫn chỉ là `actionGate.execute(id, token)` |
| Test tay ("xong chưa?") | Thêm nhãn `ask_status` (thành 12 nhãn) và trường `state.booked` (giờ của lịch đã xác nhận). Model chỉ gắn nhãn; code trả lời từ bảng `bookings`, `sent_messages` và các thẻ còn chờ, không tạo thẻ, không tìm lại, và bỏ mọi patch/goal model gắn kèm nhãn này (user duyệt 23/12/2026). Sai thì mất gì: luật `state` dài thêm ~36 token ước lượng mỗi lần gọi khi màn hình có nội dung; model gắn nhầm `ask_status` cho một yêu cầu đặt lịch thật thì app chỉ báo tình trạng, user phải nói lại. Không có model thì bộ luật không nhận ra câu này (ra "chưa hiểu"); dòng báo sau khi xác nhận vẫn có |
| Test tay ("CN còn lịch k?") | Thêm 2 nhãn `ask_slots` (hỏi ngày giờ còn trống) và `ask_distance` (hỏi quãng đường), thành 14 nhãn (user duyệt 23/12/2026). Lý do: số đo với Gemini cho thấy model xếp các câu này vào nhãn gần nhất (`ask_status`, `ask_listing_info`, `compare`) vì không có nhãn vừa. Cả hai do code trả lời: khung giờ trống của căn đang nói tới (liệt kê để chọn; câu hỏi không tạo thẻ, không lưu ngày, không huỷ thẻ đang chờ), quãng đường từ toạ độ. Bước đường tắt cũng không còn đọc câu hỏi ("ngày 22/12 còn giờ nào") thành lệnh đổi ngày. Kèm một phép kiểm dữ kiện: câu có ngày giờ khi app đang hỏi giờ xem, hoặc khi chưa có lịch nào để hỏi tình trạng, là `ask_slots` dù model gắn `ask_status`. Sai thì mất gì: mỗi nhãn thêm một ranh giới model có thể chọn nhầm và khoảng 20–30 token prompt mỗi lần gọi; chưa đo lại với model thật (hết quota). |
| Test tay ("căn của a Phúc", "căn nào cho nuôi thú cưng") | (1) Bước đọc câu nhận tên chủ nhà của các căn đang hiện (`state.owners`); model trả vị trí căn (user chọn 23/12/2026, thay cho hướng code tự tra tên). Đề chỉ cấm gửi SĐT; composer vốn đã nhận `owner_name`. Tên chỉ giữ chữ cái, 30 ký tự, tối đa 10. Sai thì mất gì: prompt đọc câu lần đầu có chuỗi lấy từ tin đăng (một đường chèn chỉ dẫn, đã giới hạn bằng `<data>`, chỉ chữ cái, và model chỉ trả JSON nhãn); thêm 15–20 token mỗi lần gọi; model yếu có thể trả sai vị trí. (2) Câu hỏi thông tin trên cả danh sách được trả lời cho mọi căn đang hiện, bằng chữ, không kèm thẻ (để số thứ tự "căn 1..N" không đổi). (3) App hỏi lại "căn nào" lần hai thì vẫn giữ câu hỏi đầu, trừ khi câu mới hỏi điều khác. |
| Test tay ("lấy căn này đi" ra nhầm căn; "căn 7.5 tr của a Tài" bị trả lời cho cả danh sách) | (1) `refs[].by`: model gắn nhãn cách chỉ căn (đang mở, thứ tự, chủ nhà, cả danh sách, mô tả), code tra ra căn; không dò cụm "căn này/căn đó" bằng code (user bác hướng đó 23/12/2026). Sai thì mất gì: model gắn nhầm nhãn thì vẫn sai (chưa đo với model thật); model không ghi `by` và cụm không có số hay tên chủ thì vị trí nó ghi bị bỏ, nên "căn ở giữa" từ model như vậy thành căn đang mở. (2) Vị trí model tự đếm cho chủ nhà bị bỏ, code tra theo tên; rủi ro: tên trùng từ thường trong cụm model trích ("Khoa" và "Bách Khoa"). (3) Bảng `nlu_readings` lưu cách đọc từng lượt để truy lỗi: đã che PII, chỉ ở `/api/log`, không vào file xuất; lệch câu "telemetry không lưu phản hồi" nên để ở bảng và repo riêng. |
| Chạy 50 hành trình với model thật (24/12/2026, `easylang`: 31/50) | Sửa theo gốc từng lỗi, ưu tiên nhãn của model và để code tra dữ kiện, không thêm danh sách cụm từ (user yêu cầu 24/12/2026). (1) Tiêu chí model ghi mà chữ không có trong tin nhắn thì bỏ (model chép lại Brief khi nghe "tìm lại lần nữa"); chữ lệch một ký tự vẫn tính là có. Sai thì mất gì: một con số model tự suy ("đắt quá" → 10 triệu) cũng bị bỏ. (2) Thêm nhãn `cancel` (15 nhãn): bỏ thẻ còn chờ, lịch đã xác nhận thì nói chưa huỷ được và giữ nguyên. Sai thì mất gì: user muốn huỷ thật phải tự báo chủ nhà. (3) Bốn mệnh đề prompt (cancel; muốn tới xem dù hỏi "được không" là `book`; `new_listings` chỉ khi hỏi căn mới; câu kể về người thuê là tiêu chí): +66 token ước lượng mỗi lần gọi (nhiệm vụ mẫu 944 → 1010 input), **chưa đo với model thật** vì phát lại không đo được prompt mới. (4) Nút "Dùng lại …" được gửi cho model như một lựa chọn; chỉ áp dụng khi tin nhắn không nêu gì khác. Sai thì mất gì: lượt ngay sau khi đổi tiêu chí tốn thêm ~60 token; model chọn nhầm thì một tiêu chí quay về giá trị cũ (có ghi trong giả định). (5) Code tra dữ kiện có sẵn: quận viết lệch một chữ hoặc viết gọn trong cụm model gắn là khu vực (không chọn giữa hai quận); số trần khi app đang hỏi ngân sách là số triệu; chỉ một ngày khi app đang hỏi giờ xem và ngày đó có đúng một khung thì lấy khung đó; "gần chợ" là tiện ích của căn chứ không phải nơi để đo. (6) Câu trả lời: hỏi tình trạng mà chưa có gì thì hiện kèm các căn còn khớp; chuyện phiếm thì nhắc tiêu chí đang nhớ; câu hỏi dữ liệu không trả lời được thì nêu lại câu hỏi; hiện ít căn hơn số tìm được thì nói rõ; quãng đường của "căn này" chỉ đo căn đó. Công cụ: `REPLAY=<thư mục>` phát lại câu trả lời của model từ một lần chạy thật, chỉ kiểm tra được thay đổi ở code (phát lại: 43/50) |
| User hỏi vì sao tìm được 7 căn mà chỉ hiện 5 (24/12/2026) | Danh sách sau một lần tìm hiện tối đa 10 căn thay vì 5; so sánh cả màn hình chỉ lấy 5 căn xếp hạng cao nhất. Vì sao: 5 là mặc định do code đặt, đề và thiết kế không quy định; 10 bằng số tên chủ gửi model. Giá: thêm 5–8 token mỗi căn ở các lần gọi nlu sau; so sánh giữ ở 5 để lần gọi composer không gấp đôi |
| Test tay 24/12/2026: "xin sđt căn của a Long", "làm sao để đặt lịch với a này" ra mẫu chung; thẻ căn duy nhất không có nút đặt lịch | (1) `topic` cho `ask_listing_info` (contact, price, pet, other): model gắn chủ đề, code trả lời; câu về số điện thoại nói rõ số đã che và việc app làm được. (2) Prompt: hỏi cách đặt lịch là `book`. (3) Web: thẻ nào cũng có nút "Đặt lịch xem", trừ khi cùng câu trả lời đã có thẻ đặt lịch hoặc đang hỏi giờ xem căn đó. Vì sao: user muốn nghĩa của câu do model gắn nhãn, không dò cụm từ. Giá: prompt +23 token ước lượng mỗi lần gọi (nlu của nhiệm vụ mẫu 685/700); chưa đo với model thật |
| Review cuối (minor) | Nút "Bỏ qua" gọi `POST /api/confirmations/:id/cancel` (huỷ cả tin nhắn liên kết, có audit); lịch sử phiên hiện thẻ ở trạng thái hiện tại (token mới sau khi sửa); fixture chuyển ra `server/test/`, thêm `no-hardcode.test.ts` chặn id dữ liệu trong code production; chế độ JSON tự lùi cả khi provider trả 400 không nêu lý do (chỉ khi chưa dò được) |
| Review cuối | Câu mới mâu thuẫn Brief đã chốt: không chạy gì trên giá trị cũ, hỏi 1 câu gộp mọi thay đổi, giữ goals rồi chạy tiếp khi user chọn; nhận diện SĐT rộng hơn (tối đa 3 ký tự ngăn cách, tiền tố `84` trần, số bàn `02x`), che cả `contact.name` và `area`, xoá hẳn SĐT (kể cả đã che) khỏi dữ liệu gửi model; tin nhắn không kèm lịch hẹn không có `{{slot}}`; "căn N" là tham chiếu; soạn tin / so sánh một bước chạy đúng việc; đặt cọc và trả giá bắt bằng code trước nlu, luôn chặn, có ghi audit |

---

## 6. Chỗ thiết kế, plan và code chưa khớp

Khi mâu thuẫn, thứ tự ưu tiên là design > plan > code. Các chỗ dưới đây là khác biệt về tên/chi tiết đã biết, không ảnh hưởng luật an toàn:

| Chỗ | Thiết kế / plan ghi | Code hiện có | Ghi chú |
|---|---|---|---|
| Tên file | design: `pii/scrub.ts`, `planner/templates.ts`, prompt ở `server/src/prompts/` | `core/privacy/pii.ts`, `core/planner/blocks.ts` + `build.ts`, `app/agents/prompts.ts` | Chỉ là tên |
| Bảng `users` | design §12 có bảng `users` | Schema không có; mỗi vai là user demo cố định | Đúng với giả định "mỗi vai một user demo" |
| `total_budget` plan mẫu | design §8.4: 2600/800/3/30000 (minh hoạ) | 1920/780/2/25680 | Ruling Task 12 |
| Số tin gần nhất gửi nlu | design §4.1: 2 tin | `runNlu` nhận tối đa 3 (`MAX_RECENT`); orchestrator truyền tối đa 3 tin user gần nhất (không tính tin hiện tại) | Mỗi tin cắt 120 ký tự nên thêm 1 tin tốn ≤ ~35 token |
| Chữ ký `llm.call` | design §11: `{agent, purpose, subtask_id, messages, max_tokens, json}` | `{agent, purpose, subtask_id?, system, user, max_tokens, json, retry_of?}` | Luôn đúng 2 message: system + user |
| Trạng thái subtask | design §8.1 không có `degraded` | `SubtaskStatus` có `degraded` | Dùng khi composer rơi về template do hết ngân sách (design §8.3 có nhắc) |
| Volume Docker | design §15: `./data:/app/data` | Named volume `gofind-data:/app/var` | Volume ở `/app/data` sẽ che `data/sample.json`; named volume chạy giống nhau trên Windows/WSL/macOS |
| Image runtime | design §15: chỉ `dist` + production deps | Copy source + node_modules, chạy `node --import tsx server/src/main.ts` | Không có bước compile server; đổi lại image lớn hơn |
| Vị trí tài liệu | plan Task 23: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` | Đặt ở gốc repo | Đề yêu cầu nộp `ARCHITECTURE.md`, `README`, `DECISIONS.md`; để ở gốc cho giám khảo thấy ngay |
| Chú thích trong `mock.ts` | ghi "metered as an estimated call" | `llm.call` ghi mock với `usage_source: "mock"`, 0 token | Chỉ chú thích code lệch, hành vi đúng thiết kế |
| PII trong tin nhắn sửa trên thẻ | design §17.5: nội dung vẫn qua PII scrub | Route edit gọi `scrubPii` trước `actionGate.edit` | Gate giữ vai trò kiểm tham số + token; lọc PII là việc của lớp nhận input |

---

