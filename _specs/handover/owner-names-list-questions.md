# Tên chủ nhà cho model, và câu hỏi trên cả danh sách

**Mục tiêu:** sửa 3 lượt trả lời sai trong một phiên test tay ngày 23/12/2026 (model `easylang`):

| Câu | Trước | Sau |
|---|---|---|
| "căn 2pn bình thạnh của a Phúc có cho nuôi pet k" | "Mình chưa rõ bạn nói căn nào" | "L007: không nhận thú cưng." |
| Chọn căn sau khi app hỏi lại "căn nào" hai lần | Mô tả chung của căn | Trả lời đúng câu hỏi đầu (thú cưng) |
| "căn nào cho nuôi thú cưng nữa?" khi đang mở L007 | "L007: không nhận thú cưng." | "Trong 5 căn đang hiện: cho nuôi mèo: L023, L012, L013; chưa rõ chính sách thú cưng, nên hỏi chủ nhà: L005; không nhận thú cưng: L007." |

**Gốc:** code chỉ biết 4 cách chỉ căn (số thứ tự, mã tin, tên chủ viết đủ "anh Phúc", căn đang mở). Ngoài ra thì hỏi lại cả danh sách hoặc lặng lẽ lấy căn đang mở; và luồng trả lời thông tin chỉ nhận một căn.

## File

- `server/src/app/agents/nlu.ts` (+ test): `ScreenState.owners`; tên chỉ giữ chữ cái, bỏ phần trong ngoặc, 30 ký tự, tối đa 10, không gửi khi chưa có căn nào.
- `server/src/app/agents/prompts.ts` (+ test): `NLU_STATE_RULE` nói về `owners` và goal `list`.
- `server/src/core/reply/listingInfo.ts` (+ test), `copy.ts`: `listAnswer`, `hasTopic`.
- `server/src/app/orchestrator/turn.ts` (+ test): `screenState` gửi tên chủ; nhánh trả lời nhiều căn trong `runGoals`; giữ `resume` của câu hỏi đầu.
- `shared/src/contracts/nlu.ts`: ghi chú goal `list`. `server/src/core/nlu/reconcile.ts`: sửa một chú thích đã sai.
- `scripts/nlu-eval/{cases,grade,run}.ts`, `nluEval.test.ts`: 4 câu mới (93 câu), ngữ cảnh có `owners`.
- `ARCHITECTURE.md`, `_specs/06-design.md`, `_specs/09-decision-log.md`, `README.md`.

## Kiểm tra

- 14 test mới; 11 fail trước khi sửa, 2 khoá hành vi cũ pass sẵn (căn model chỉ bằng số được trả lời thẳng; một căn được chỉ thì thắng goal `list`), 1 tách ra từ test "hỏi lại hai lần".
- `feat/prototype`: 76 file, 1.060 pass; typecheck sạch.
- `MOCK=1`: 50 hành trình 18/50, 0 lỗi cổng loại (không đổi).
- Phát lại các câu trong bảng với model giả trả vị trí căn theo tên chủ: ra đúng cột "Sau". Dữ liệu gửi model lúc đó: `"state":{"list":5,"owners":["Anh Tài","Anh Phúc","Anh Tuấn","Anh Khoa","Anh Tuấn"]}`.
- **Chưa chạy với model thật:** chưa biết `easylang` hay Gemini có trả đúng vị trí theo tên chủ không.

## Lệch so với plan (ruling)

- **Bước đọc câu nhận tên chủ nhà.** User chọn hướng này (23/12/2026) thay cho hướng code tự tra tên. Căn cứ: đề chỉ cấm gửi số điện thoại; composer đã nhận `owner_name` từ thiết kế gốc. Sai thì mất gì: prompt đọc câu lần đầu chứa chuỗi do chủ tin tự nhập (một đường chèn chỉ dẫn, đã giới hạn: trong `<data>`, chỉ chữ cái, 30 ký tự, và bước này chỉ trả JSON nhãn mà code kiểm tra lại); thêm 15–20 token mỗi lần gọi cho 5 căn; model yếu có thể trả sai vị trí, khi đó app trả lời về nhầm căn (câu trả lời luôn ghi mã căn nên user thấy được).
- **Code không kiểm tra lại vị trí model trả theo tên chủ.** Vì sao: tên gọi bỏ dấu dễ trùng từ thường ("Tài" và "tại"), tự so bằng code sẽ bắt nhầm. Code vẫn kiểm tra vị trí có trong danh sách và cụm model trích có trong câu.
- **Câu hỏi trên cả danh sách trả lời bằng chữ, không kèm thẻ căn.** Vì sao: giao diện đánh số "Căn 1, 2…" theo thứ tự thẻ trong câu trả lời; hiện một phần danh sách sẽ làm lệch số so với danh sách server đang giữ.
- **Vẫn có một phép dò chữ "căn nào"** bên cạnh goal `list` của model, để model không gắn goal thì câu vẫn được trả lời cho cả danh sách. Chỉ áp dụng khi câu không chỉ căn nào và hỏi về thú cưng hoặc một tiện nghi có trong dữ liệu.
- **Prompt dài thêm:** `NLU_STATE_RULE` 183 → 247 token ước lượng (trần test 270). Lượt đầu của nhiệm vụ mẫu không đổi (941), vì chưa có gì trên màn hình.

## Hạn chế

- Không có model: bộ luật vẫn chỉ nhận tên chủ viết đủ ("anh Phúc"); "a Phúc" vẫn bị hỏi lại.
- Câu hỏi trên danh sách chỉ trả lời được về thú cưng và 7 tiện nghi (`FEATURES`). "căn nào rẻ nhất" vẫn đi đường so sánh.
- Danh sách dài hơn 10 căn: model chỉ biết tên chủ của 10 căn đầu.

## Task sau cần biết

- Đo `ask_listing_info-d4`, `-d5`, `-n4`, `-n5` bằng `scripts/nlu-eval` khi có key còn quota.
- Muốn hiện thẻ căn kèm câu trả lời danh sách thì phải để server gửi số thứ tự của từng thẻ, không để giao diện tự đếm.
