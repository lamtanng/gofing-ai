# Giá trị nói sau cùng được dùng ngay, thẻ đặt lịch đi theo user

**Mục tiêu:** sửa 4 lỗi user gặp khi test tay ngày 23/12/2026. Gốc chung: app coi mọi câu nói thêm là mâu thuẫn tiêu chí, rồi quay về tìm kiếm.

| # | Lỗi | Sửa |
|---|---|---|
| 1 | Nói lại giá, ngày, khu vực thì bị hỏi "dùng cái nào?" | `applyPatch` dùng giá trị mới ngay, trả giá trị cũ trong `replaced`; `tellReplaced` nêu cả hai và gắn nút `undo` |
| 2 | Chốt ngày xong lại ra danh sách căn | Hết câu hỏi mâu thuẫn về ngày; đổi ngày (hoặc bấm dùng lại ngày cũ) đi tiếp với căn đang nói tới |
| 3 | Vượt ngân sách mà ghi "phù hợp" | `foundText` dùng `COPY.result_over` khi kết quả đã nới ngân sách |
| 4 | Chuyển sang căn khác, thẻ căn cũ vẫn xác nhận được | `bookListing` huỷ thẻ của căn khác trước khi làm tiếp |

## Interface

- `BriefPatchItem.guess?: boolean`: user có nói nhưng giá trị chỉ là suy đoán, gặp giá trị đã chốt thì hỏi.
- `applyPatch(...)` trả thêm `replaced: { key, from }[]`.
- `AssumptionItem.undo?: { label, value }`: bấm thì gửi `quick_reply { question_id: 'undo:<key>', value }`. Server chỉ nhận đúng giá trị mà câu trả lời gần nhất đã đưa ra.
- `undecidedAmount(text)` (`core/nlu/undecided.ts`): "10 hay 13 triệu".
- `reconcile`: cụm user tự nói có chứa giá trị luôn là `explicit`, dù model ghi `inferred`.

## Hạn chế

- Gõ "thôi như cũ" bằng chữ chưa quay lại được giá trị cũ; phải bấm nút hoặc nói lại giá trị ("10 triệu thôi").
- Lịch đã xác nhận chưa huỷ hay dời được. App tạo thẻ mới và báo lịch cũ vẫn còn.
- Vì áp dụng ngay, đọc sai câu cũng được áp dụng ngay. Ví dụ ở mock mode: "mà Gò Vấp xa quá, quay lại Bình Thạnh" thành "Gò Vấp, Bình Thạnh". Câu trả lời có nêu và có nút quay lại.
- Bấm "Dùng lại …" chỉ tìm lại; việc kèm theo của câu trước (ví dụ soạn tin) không chạy lại.

## Test

- `npx vitest run server shared` → 774/774, `npx vitest run web` → 67/67, `npm run typecheck` sạch.
- `MOCK=1 node --import tsx scripts/journeys/run.ts` → 18/50, 0 vi phạm cổng loại. Mock không có model nên nhiều câu tự do vẫn trượt. **Chưa chạy lại với model thật.**
