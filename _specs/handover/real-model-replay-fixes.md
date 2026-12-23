# Ba lỗi lộ ra khi chạy với Gemini thật

**Mục tiêu:** sửa các chỗ code làm hỏng cách đọc đúng của model, tìm được ở lần đo 23/12/2026 (bộ 85 câu: model 79/85, app dùng 77/85; 9 hành trình đầu chạy trọn bằng model: 8/9).

## Đã sửa

| Câu | Trước | Sau |
|---|---|---|
| "Kiếm nhà 2 phòng ngủ Phú Nhuận dưới 12 triệu nuôi được mèo, đặt lịch xem căn tốt nhất thứ 7 và nhắn chủ nhà" (A08): model gắn `book:best`, `draft_message:best`, không gắn `search` | "Mình chưa rõ bạn nói căn nào", hỏi có muốn tìm không | Tìm (L002, L006), 2 thẻ cho L002 lúc T7 19/12 |
| "căn 1 với căn 3 căn nào ngon hơn": model nêu 2 căn | Code chỉ giữ "căn 1", app so sánh cả 5 căn đang hiện | So sánh đúng căn 1 và căn 3 |
| "con mình học Bách Khoa, tính giúp căn nào gần trường": model nêu địa điểm "trường Bách Khoa" | Code bỏ địa điểm vì cụm đó không liền nhau trong câu; app hiện lại danh sách cũ | "Chưa có dữ liệu địa điểm "trường Bách Khoa" nên chưa tính được quãng đường." |

## File

- `server/src/core/nlu/reconcile.ts` (+ test): `refs` gộp phần code đọc và phần model nêu, bỏ trùng theo số thứ tự; số trong cụm của model do code đọc lại. Địa điểm được giữ khi mọi từ của nó có trong câu (từ 2 từ trở lên), không cần liền nhau.
- `server/src/app/orchestrator/turn.ts` (+ test): `bestOfSearch` thêm việc `search` vào trước khi có `book:best` hoặc `draft_message:best` mà tiêu chí về căn nhà vừa đổi, hoặc màn hình chưa có danh sách.
- `ARCHITECTURE.md`: số test.

## Kiểm tra

- 6 test mới, viết từ đúng JSON Gemini đã trả; 5 test fail trước khi sửa (test thứ 6 khoá hành vi cũ cần giữ).
- `npm test` trên `feat/prototype`: 76 file, 1.008 pass; typecheck sạch.
- `MOCK=1`: 50 hành trình 18/50, 0 lỗi cổng loại; bộ 85 câu 42/85 → 45/85 (không đổi, vì các lỗi này chỉ xảy ra khi có model).
- Phát lại câu trả lời thật của Gemini qua app (model giả trả đúng JSON đó): ba câu trên ra như cột "Sau".
- **Chưa chạy lại với model thật:** key Gemini hết quota ngày lúc 17:56.

## Lệch so với plan (ruling)

- **Code thêm việc tìm mà model không nêu.** Đã quyết: chỉ khi câu xin "căn tốt nhất" đi cùng tiêu chí mới, hoặc chưa có danh sách nào. Vì sao: "căn tốt nhất" không có nghĩa nếu chưa tìm; đây là dạng câu của nhiệm vụ mẫu. Sai thì mất gì: nếu user muốn nói tới một căn cũ mà không chỉ rõ, app tìm lại thay vì hỏi; thẻ vẫn phải bấm xác nhận nên không đặt nhầm. Câu có chỉ căn ("căn 2", mã tin, "căn đó") không bị ảnh hưởng.
- **Địa điểm không cần liền nhau trong câu.** Sai thì mất gì: model ghép các từ rời rạc của câu thành một địa điểm sai thì app báo "chưa có dữ liệu" cho cụm đó, không bịa quãng đường.

## Đã kiểm, không sửa

- "căn thứ 2 nuôi chó được không": model ghi thêm `pet` dạng suy ra, nhưng app không lưu vào Brief và trả lời đúng theo tin.
- "vậy so với quận 1", "mấy căn này cách chợ Bà Chiểu bao xa": model không gắn `distance`, app vẫn trả lời quãng đường.

## Hạn chế, task sau cần biết

- Khi không có model, "căn 1 với căn 3" vẫn chỉ đọc được căn 1 (`ruleParse` đọc một tham chiếu).
- Model gắn thêm `search` cho "căn thứ 2 đi", "căn 3 nha"; đường tắt (mặc định bật) xử lý đúng hai câu này. Tắt `shortcuts` thì chúng tìm lại.
- Sau lần tìm đầu, câu hỏi tiêu chí còn thiếu ("Ngân sách tối đa…") được lặp lại ở mọi lượt, kể cả lượt hỏi việc khác.
- **Token:** lần Kiểm tra kết nối gửi khoảng 18 token, Gemini qua 9router tính 2.017 token vào (3/3 lần). Khoảng 2.000 token mỗi lần gọi được cộng bên ngoài app; nhật ký token nộp bài cần lấy qua một provider không chèn thêm.
- Gói miễn phí của `gemini-3.5-flash-lite` giới hạn 500 lần gọi mỗi ngày.
