# Handover — Task 17: Orchestrator xử lý một lượt

**Trạng thái:** ✅ Xong

| Commit | Nội dung |
|---|---|
| `771ab45` | sessions repo |
| `0b958c9` | plans repo |
| `9d406e6` | render + copy |
| `5223b28` | fix ruleParse |
| `d6eb9a9` | orchestrator |

## Mục tiêu
Ghép mọi module thành một lượt chat, với ba yêu cầu bắt buộc của đề làm bằng cơ chế hệ thống:
- **Nhớ user:** Search Brief được giữ lại qua các phiên.
- **Làm trước 1 bước:** tự chuẩn bị thẻ đặt lịch và tin nhắn nháp; tự nêu giả định kèm nút sửa.
- **Chỉ hỏi chỗ chưa rõ:** mỗi lượt tối đa 1 câu hỏi.

## File
| File | Vai trò |
|---|---|
| `server/src/app/orchestrator/turn.ts` | `createOrchestrator(deps)` cung cấp `handleTurn`, `newSession`, `clearCache` và các repo `sessions`, `briefs`, `plans`, `commits` (để Task 18 dùng) |
| `server/src/core/reply/render.ts` | `renderBlocks(outcome)`, `TurnOutcome` |
| `server/src/core/reply/copy.ts` | Thêm `result_*`, `select_*`, `new_*`, `booking_*`, `slot_assumption`, `best_no_slot`, `opt_book_at`, `ask_*` |
| `server/src/infra/repos/sessions.ts` | Sở hữu bảng `sessions` và `messages` |
| `server/src/infra/repos/plans.ts` | Sở hữu bảng `plans` và `subtasks`. `get(plan_id)` trả về plan kèm trạng thái subtask mới nhất. `latest(task_id)` |

## Luồng một lượt
1. **Làm sạch:** `scrubPii(text)`, rồi lưu message của user.
2. **Hiểu câu:**
   - **Có quick reply** khớp câu hỏi đang chờ → đi thẳng sang bước 4.
   - **Không có quick reply** → gọi `fastPath`. Kết quả:

     | `fastPath` trả về | Xử lý |
     |---|---|
     | `select` | Luồng chọn căn |
     | `new_listings` | Luồng tin mới |
     | `patch` | Coi như kết quả nlu |
     | `answer` | Coi như quick reply |
     | `null` | Gọi `runNlu`, đi qua prompt cache |
3. **Cập nhật Brief:** `normalizePatch` → `applyPatch`. Mỗi tiêu chí thay đổi tạo một mục `assumptions` có `key`, để UI gắn nút Sửa. Mốc địa điểm lạ tạo notice `no_place`.
4. **Chọn luồng xử lý:**
   - **Có ≥ 2 goal và đủ tiêu chí bắt buộc:** `buildPlan` → `validatePlan` → lưu plan → `runPlan`. Mỗi block có một handler riêng.
   - **Thiếu tiêu chí bắt buộc:** chỉ tìm với các tiêu chí đang có. Không lập plan, không gọi composer.
   - **Còn lại:** tuỳ trường hợp là tìm kiếm, chọn căn, tin mới, hoặc câu hỏi `vague_intent`.
5. **Câu hỏi:** câu hỏi do luồng tự sinh được ưu tiên (ví dụ `best_no_slot`). Không có thì dùng `detectAmbiguities` → `pickQuestion`. Tối đa 1 câu.
6. **Lưu và trả lời:**
   - Lưu Brief, `seen_ids`, `last_results`, `focus`, `pending_question`.
   - `renderBlocks`, rồi lưu message của assistant.
   - Ghi `finishTurn(ms)`.
   - `usage` lấy từ `llm_calls` của lượt này.

## Quy tắc đặt lịch
- **Chọn slot:** slot còn trống vào ngày xem, khớp giờ user muốn (đúng giờ, hoặc nằm trong khoảng giờ). Nếu user chưa nói giờ thì lấy slot sớm nhất, kèm giả định "Giờ xem: … đổi được trên thẻ" và `options.slots` trên thẻ.
- **Không có slot đúng ngày** (§17.5): không tự chuyển sang căn khác. Hỏi 1 câu `best_no_slot:<id>` với 2 lựa chọn:
  - căn đó vào ngày gần nhất còn slot;
  - căn kế tiếp có slot đúng ngày.

  Giá trị trả về có dạng `book|<id>|<slot>`.
- **Giờ muốn không còn trống:** replan `time_unavailable`. Câu hỏi `missing_required:viewing_time` sẽ liệt kê các slot còn trống.
- **Thẻ xác nhận:** tạo thẻ `book_viewing`, cùng thẻ `send_message` có `linked_to` trỏ tới thẻ đặt lịch. Nội dung tin nhắn qua `scrubPii`. Các thẻ pending cũ bị huỷ để mỗi lúc chỉ còn một đề xuất.
- **`ask` của tin nhắn:**

  | Tình trạng tin | Các ý cần hỏi |
  |---|---|
  | Giá cũ | giá hiện tại, còn trống, phí liên quan |
  | Pet unknown, user có nuôi | còn trống, có cho nuôi thú cưng không |
  | Còn lại | còn trống |

- **Chọn căn hoặc trả lời bằng nút:** tin nhắn soạn bằng template (0 token).

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/app/orchestrator` | **16 passed** (11 theo plan, 5 ca biên) |
| `npm test` | 614/614 |

**Ca biên:**
- Xác nhận thẻ thì đặt lịch đúng 1 lần, sau đó tin nhắn liên kết mới gửi được.
- Nhiệm vụ mẫu dùng ≤ 2 lần gọi model và tất cả đều có trong log.
- Chọn căn không có slot đúng ngày → hỏi 1 câu kèm 2 lựa chọn, sau đó tạo thẻ.
- Owner U045 thấy SĐT đầy đủ của tin mình, tin của người khác vẫn bị che.
- PII của user bị lọc trước khi lưu.

## Lệch so với plan (rulings)
1. **Sửa test "unknown landmark".** `JSON.stringify` escape dấu `"`, nên câu kiểm tra của plan không bao giờ khớp. Test giờ kiểm tra trên text của notice.
2. **Thêm repo `sessions` và `plans`**, cùng commitLog từ Task 16.
3. **Bước nlu và brief_update chạy trước khi lập plan**, vì goals lấy từ nlu. Trong plan, S1 và S2 chỉ trả lại kết quả đã có và không tốn token.
4. **Thẻ pending cũ bị huỷ khi tạo đề xuất mới.** Tránh hai lịch hẹn mâu thuẫn còn treo cùng lúc.
5. **Lượt chọn căn hoặc trả lời bằng nút soạn tin bằng template.** Lượt thường giữ 0 token, đúng tinh thần reply B.
6. **Đã có thẻ đặt lịch thì không bắt buộc `viewing_time`.** Slot đã được chọn sẵn và nêu thành giả định.
7. **Bỏ qua hai mục của plan:**
   - `prune` cho `pickQuestion`: thứ tự theo `BRIEF_KEYS` là đủ.
   - Gọi lại `filterListings` với các tuỳ chọn nới lỏng: `filterWithFallback` của Task 9 đã làm đúng việc này.

## Hạn chế
- Câu có từ 2 goal trở lên nhưng thiếu tiêu chí bắt buộc thì không lập plan. User cần trả lời câu hỏi trước.
- Block trong blocks của message được lưu theo vai lúc trả lời. Task 18 phải che SĐT lại theo vai hiện tại khi trả lịch sử.

## Task sau cần biết (Task 18)
- **Khởi tạo:** `createOrchestrator({ db, svc, gate, llm, tools, telemetry, clock, viewer, secret })`.
  - `llm = createLlm({ fetch, keys, telemetry, mock: mockResponder })`.
  - Executor của gate dùng `orchestrator.commits.book` và `commits.sendMessage`. Khi đặt trùng slot sẽ gặp lỗi UNIQUE, gate trả `executor_failed`.
- **Import, reset, đổi model:** gọi `orchestrator.clearCache()`. Import ở chế độ `replace` gọi thêm `sessions.resetResultsAll()`, `briefs.clearSeenAll()` và huỷ các thẻ pending.
- **`GET /api/log`:** `latest_plan_id = orchestrator.plans.latest(task_id)`.
- **`GET /api/plans/:id`:** `plans.get(id)`.

## Bổ sung sau khi hoàn thành (2026-12-23)
- **Lỗi đã sửa:** khi chưa có danh sách căn, 8/11 nhãn `intent` chỉ trả về câu hỏi, không có câu trả lời ("bạn là ai" bị hỏi ngược khu vực). Giờ đủ 11 nhãn; test chạy qua toàn bộ `INTENTS`.
- **File mới:** `server/src/core/reply/listingInfo.ts` (`listingAnswer(view, question)`), trả lời câu hỏi về một căn, 0 token.
- **Căn đang nói tới:** căn được nêu → căn đang xem (`focus_listing_id`, chỉ khi còn trong danh sách) → căn duy nhất → hỏi căn nào.
- **Đặt lịch không còn bị cụt:** thiếu ngày hoặc giờ thì hỏi kèm slot thật; trả lời bằng chữ ("thứ 7 này") thì tiếp tục đặt căn đó.
- **`ruleParse` (Task 14):** "ở gần X quận N" là mốc, không phải khu vực; tên mốc dừng ở "thì".
- **Rulings:**
  - `goals` trống thì lấy theo nhãn. *Vì sao:* model hay quên `goals`. *Sai thì mất gì:* một câu trả lời lạc đề, không có hành động nào tự chạy.
  - "Chưa có dữ liệu địa điểm" chuyển từ notice lên đầu câu trả lời. *Vì sao:* đó là điều user hỏi. *Sai thì mất gì:* mất màu cảnh báo.
- **Test:** `npm test` → 730/730; `npm run typecheck` sạch.
- **Hạn chế:** khi không có model, `ruleParse` không gắn được `smalltalk` và `ask_listing_info`, nên câu chào nhận câu trả lời của `unknown`. Chưa thử với model thật.

## Bổ sung lần 2 (2026-12-23): trả lời bằng chữ và khi không có kết quả
- **Lỗi đã sửa:** đang hỏi "Bình Thạnh hay Quận 11?" mà gõ "quận 11 á" thì bị hỏi lại y hệt; tìm ra 0 căn thì chỉ báo rồi dừng (thiếu so với design §8.4).
- **File mới:** `server/src/core/search/suggest.ts` (`suggestChanges`, `applyChanges`); `relaxQuestion` trong `core/clarify/pick.ts`.
- **Interface đổi:** `NluOutput.answer?: number` (bắt đầu từ 1); `runNlu` nhận thêm `pending?: { question, options }`; loại câu hỏi mới `relax`, giá trị nút là `relax|<JSON các thay đổi>`, chỉ nhận giá trị server đã đưa ra.
- **Rulings:**
  - Khi đang hỏi mâu thuẫn hoặc gợi ý, giá trị user nêu cho tiêu chí đó ghi thẳng, không tạo mâu thuẫn mới. *Sai thì mất gì:* đổi nhầm một tiêu chí; app hiện lại kèm nút Sửa.
  - Giá trị user nêu thắng `answer` của model nếu hai bên trái nhau. *Sai thì mất gì:* câu phủ định ("không lấy X") có thể bị hiểu là chọn X khi model gắn sai.
  - Gợi ý giữ khu vực đứng trước gợi ý đổi khu vực; chỉ lấy nhóm cần ít thay đổi nhất. *Sai thì mất gì:* thiếu một lựa chọn, user vẫn gõ được.
- **Test:** `npm test` → 746/746; `npm run typecheck` sạch.
- **Hạn chế:** khi không có model, "cái mới đi" không hiểu được (`ruleParse` không có `answer`), user bấm nút hoặc nêu giá trị. `answer` mới thử bằng model giả lập.

## Bổ sung lần 3 (2026-12-23): khi chưa có tiêu chí
- **Lỗi đã sửa (Task 9, `filter.ts`):** chưa có ngân sách mà căn nào cũng mang nhãn "Trong ngân sách". Giờ `budget_status` là `unconfirmed` khi không có `budget_max_vnd`.
- **Ruling:** chưa có tiêu chí nào về căn nhà (ngày giờ xem không tính) thì `searchFlow` chỉ nêu số căn và để clarify hỏi khu vực; không ghi `seen_ids`. *Vì sao:* danh sách lúc đó là ngẫu nhiên. *Sai thì mất gì:* user muốn "xem đại" phải nêu một tiêu chí trước.
- **Test:** `npm test` → 749/749; `npm run typecheck` sạch.

## Bổ sung lần 4 (2026-12-23): thẻ đặt lịch lỗi thời và "căn mới"
- **Lỗi đã sửa:**
  - Đổi ngày xem khi đang có thẻ: thẻ cũ vẫn xác nhận được, không có thẻ mới. Giờ `runOrRebook` huỷ thẻ cũ và đặt lại đúng căn đó.
  - "Có căn nào mới không?" gọi căn cũ chưa hiện ra là "mới".
  - "đổi **sang** thứ 3" bị đọc thành "**sáng** thứ 3" (`mentionsMorning` trong `shared/src/normalize/date.ts`).
- **DB:** thêm bảng `user_known_listings` (repo `brief` sở hữu). DB cũ mở được, không cần migrate.
- **Rulings:**
  - Đổi ngày cùng lúc với đổi tiêu chí nhà thì chỉ huỷ thẻ cũ rồi tìm lại, không đặt lại căn cũ. *Sai thì mất gì:* user phải chọn căn thêm một lần.
  - Import `replace`: coi cả kho là mới. *Sai thì mất gì:* báo thừa căn mới ngay sau khi thay dữ liệu.
- **Test:** `npm test` → 767/767; `npm run typecheck` sạch.
- **Hạn chế:** sửa ngày xem ở tab Brief không huỷ thẻ đang chờ (thẻ vẫn ghi rõ giờ của nó).
