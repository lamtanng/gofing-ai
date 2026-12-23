# Câu hỏi quãng đường do code trả lời, và hai công cụ đo model

**Mục tiêu:** sửa các lỗi user gặp khi test tay ngày 23/12/2026 với câu "3 căn này thì căn nào xa hơn từ ngã tư thủ đức á", và chuẩn bị số đo trước khi chuyển việc hiểu nghĩa sang cho model (user chốt: ngữ nghĩa do model gắn nhãn, code kiểm tra dữ kiện).

| # | Lỗi | Sửa |
|---|---|---|
| 1 | "…xa hơn **từ** ngã tư thủ đức": mất địa điểm, không báo thiếu dữ liệu | `reconcile` không còn đòi địa điểm đứng sau "tới/đến/gần/cách". Model nêu cụm nào là địa điểm; code kiểm tra cụm đó có trong câu hoặc trong `places` |
| 2 | Mốc không có dữ liệu vẫn kèm đoạn so sánh cũ | Câu báo thiếu là toàn bộ câu trả lời, không gọi composer |
| 3 | "vậy so với quận 1": liệt kê lại căn, không nói căn nào gần hơn | `distanceFlow`: cùng các căn, xếp từ gần đến xa, câu trả lời nêu km từng căn |

Lỗi 1 do chính bản sửa `reconcile` trước đó gây ra (xem `journeys-fixes.md`).

## File

- Sửa: `server/src/core/nlu/reconcile.ts`, `server/src/core/reply/copy.ts`, `server/src/app/orchestrator/turn.ts`, `scripts/journeys/run.ts` (+ test của chúng).
- Mới: `scripts/nlu-eval/{cases,grade,run}.ts`, `server/src/app/agents/nluEval.test.ts`.
- Tài liệu: `ARCHITECTURE.md` (§3, §7, §13), `DECISIONS.md` (§5), `_specs/06-design.md`, `README.md` (§4).

## Interface

- `reconcile`: một cụm là địa điểm khi (a) có trong câu hoặc khớp `places`, (b) không chỉ gồm từ so sánh (`NOT_A_PLACE`: gần, xa, nhất, hơn, bao, nhiêu, lâu, khoảng, cách, quãng, đường), (c) không trùng quận mà patch `areas` của chính câu đó nêu.
- `Turn.placeAsked`: câu này nêu một mốc có dữ liệu. `Turn.sayDistance`: đang có danh sách và chỉ có mốc thay đổi.
- `runGoals`, nhánh `aboutPlace` (đứng trước plan): có danh sách, tiêu chí thay đổi chỉ gồm `landmark` (hoặc không đổi gì), không có goal `search|rank|book|draft_message`, không phải `ask_listing_info`, và (mốc không có dữ liệu, hoặc đã biết mốc và câu nêu mốc / có goal `distance`).
  - mốc không có dữ liệu → không làm gì thêm; `COPY.no_place` là câu trả lời.
  - còn lại → `distanceFlow`; có goal `compare` thì chạy thêm `compareFlow` trên đúng thứ tự đó.
- `distanceFlow(t, ids)`: đặt `t.shown` theo thứ tự gần đến xa (nên "căn 1" sau đó là căn gần nhất), không ghi nhận là một lần tìm kiếm.
- `searchFlow`: khi `t.sayDistance`, nối thêm câu quãng đường (model gắn nhãn `search` cho câu hỏi quãng đường vẫn được trả lời).
- `screenViews(t, ids)`: view của các căn đang hiện, luôn có quãng đường khi Brief có mốc; `compareFlow` dùng chung.
- `COPY.distance_order`, `distance_one`, `distance_item`.
- `scripts/journeys/run.ts`: mỗi lần gọi model thêm 2 dòng vào transcript, `⇢ gửi model` (phần user của prompt) và `⇠ model trả`. Key bị che.
- `scripts/nlu-eval`: `Case { id, label, set: 'dev'|'new', text, ctx?, want }`; `grade(want, nlu, values?)` trả danh sách chỗ trượt; `run.ts` gọi `runNlu` thật rồi chấm hai cách đọc: của model, và sau `reconcile` + `normalizePatch`.

## Test

- `npm test` trên `feat/prototype` → 71 file, 854/854; `npm run typecheck` sạch. (Nhánh `feat/share-gateway` có thêm 1 file, 5 test của cổng chia sẻ: 859/859.)
- `MOCK=1 node --import tsx scripts/journeys/run.ts` → 18/50, 0 lỗi cổng loại, 79 kỳ vọng trượt (bằng trước khi sửa: không hành trình nào tệ đi).
- `MOCK=1 node --import tsx scripts/nlu-eval/run.ts` → bộ luật đọc đúng 35/73 câu; sau khi code kiểm 38/73 (câu đã thấy 20/36, câu mới 18/37). Đây là mốc của **bộ luật**, không phải của model.
- Hai script đã chạy thử với một provider giả trả JSON cố định để kiểm tra phần ghi log và báo cáo. **Chưa chạy với model thật**: cần key của user.

## Lệch so với plan / ruling

- **Địa điểm do model nêu** (thay luật giới từ). Đã quyết gì: bỏ kiểm tra "đứng sau tới/đến/gần/cách". Vì sao: user chỉ cần nói "từ" là trượt; user chốt ngữ nghĩa để model lo. Sai thì mất gì: model gắn nhầm một cụm có trong câu thành địa điểm thì app báo "chưa có dữ liệu địa điểm" sai chỗ.
- **Câu hỏi quãng đường không gọi composer.** Vì sao: số km là dữ kiện, code tính chính xác và không tốn token. Sai thì mất gì: câu trả lời là mẫu cố định, không nói riêng "gần hơn" hay "xa hơn" mà liệt kê từ gần đến xa.
- **Mốc không có dữ liệu thì bỏ luôn phần so sánh.** Sai thì mất gì: user muốn cả hai thì phải hỏi so sánh lại.
- **Test của script đặt trong `server/src`** (`nluEval.test.ts`), vì Vitest không quét `scripts/`; theo cách `realistic.test.ts` đã làm.

## Hạn chế

- Hỏi quãng đường khi chưa từng nêu mốc nào ("căn nào gần nhất vậy") vẫn chạy tìm kiếm lại; chưa có câu hỏi "tính tới đâu?".
- Khi không có model, bộ luật vẫn cần "tới/đến/gần/cách" mới thấy địa điểm, và không cắt chữ "hơn" ở cuối ("gần thủ đức hơn" → "thủ đức hơn").
- "là sao?" sau một câu trả lời vẫn bị coi là chuyện phiếm: model không thấy câu app vừa nói.
- Bộ 73 câu do một người viết; đáp án rộng ở nhãn (`select` hoặc `ask_listing_info`) và chặt ở chỗ gây hậu quả (đặt lịch thừa, quận bị loại). 36 câu "đã thấy" có thể đã ảnh hưởng tới code, nên chỉ 37 câu "mới" nói được app làm thế nào với câu lạ.
- Các danh sách từ khác trong `reconcile` (đặt lịch, tin mới, loại trừ, "tốt nhất") chưa gỡ.

## Task sau cần biết

1. Chạy `scripts/nlu-eval/run.ts` với model thật (cùng model `easylang` của mốc 10/50, và model user đang dùng) để có số đo theo nhãn; đọc `report.md` trước khi sửa prompt.
2. Đề xuất đã nêu với user, **chưa duyệt làm**: (a) gửi trạng thái màn hình cho model (`state: { list, focus, card }`); (b) gộp `intent` và `goals` thành một danh sách hành động, thêm nhãn hỏi quãng đường và hỏi lại; (c) gỡ dần danh sách từ trong `reconcile`, mỗi bước chạy lại hai bộ đo.
3. Không thêm câu vào nhóm "new" sau khi đã dùng nó để sửa; chuyển nó sang "dev" và viết câu mới.
4. Mỗi lần gọi nlu qua 9router vẫn khoảng 2.400 token vào (ước lượng 457). `nlu-eval` in trung bình token mỗi lần gọi, dùng được để tìm nguyên nhân.
