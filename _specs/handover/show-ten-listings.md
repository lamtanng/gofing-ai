# Danh sách hiện tối đa 10 căn thay vì 5 (24/12/2026)

**Mục tiêu:** user hỏi "tìm thấy 7 căn mà sao chỉ hiện 5". Giới hạn 5 là mặc định do code đặt, không phải yêu cầu của đề hay thiết kế. Đổi để danh sách vừa phải thì hiện hết.

**Nhánh:** `feat/post-deadline` (sau hạn nộp; không commit vào `feat/prototype`, không push).

## Hành vi

| Tìm được | Trước | Giờ |
|---|---|---|
| 7 căn | 5 căn + "Đây là 5 căn xếp hạng cao nhất." | Cả 7 căn, không có câu thêm |
| Trên 10 căn | 5 căn | 10 căn + "Đây là 10 căn xếp hạng cao nhất." |
| User nêu số ("3 căn tốt nhất") | Đúng số đó | Không đổi |

So sánh **cả màn hình** (không chỉ căn nào) khi đang hiện hơn 5 căn: chỉ 5 căn xếp hạng cao nhất được gửi cho composer, và câu trả lời ghi "So sánh 5 căn xếp hạng cao nhất trong N căn đang hiện." Căn được chỉ rõ ("so sánh căn 2, căn 6, căn 7") thì so đúng các căn đó.

## File sửa

- `server/src/app/orchestrator/turn.ts`: `SEARCH_SHOW` 5 → 10; `COMPARE_MAX = 5` trong `compareFlow`.
- `server/src/core/reply/copy.ts`: `compare_top`.
- `server/src/app/orchestrator/turn.test.ts`: 2 test (thay 1 test cũ), viết trước và đã thấy fail.

Không đổi contract, không đổi prompt.

## Lệnh test và kết quả (trên `feat/post-deadline`)

| Lệnh | Kết quả |
|---|---|
| `npx vitest run` | 78 file, 1.118 test pass |
| `npm run typecheck` | sạch |
| `MOCK=1 node --import tsx scripts/journeys/run.ts` | 18/50, 0 lỗi cổng loại (không đổi) |
| `REPLAY=.superpowers/journeys-v2 node --import tsx scripts/journeys/run.ts` | 43/50, 0 lỗi cổng loại (không đổi) |

## Ruling

1. **Mặc định 10 căn.** Vì sao: 10 bằng số tên chủ nhà gửi cho model (`MAX_OWNERS`), nên căn nào đang hiện cũng chỉ được bằng tên chủ. Sai thì mất gì: danh sách dài hơn phải cuộn nhiều; mỗi lần gọi nlu ở các lượt sau tốn thêm khoảng 5–8 token cho mỗi căn hiện thêm.
2. **So sánh cả màn hình dừng ở 5 căn.** Vì sao: mỗi căn là một thẻ trong lần gọi composer, 10 căn sẽ gấp đôi token vào và dễ tràn 450 token ra. Sai thì mất gì: user muốn so cả 8 căn phải chỉ rõ căn (contract cho tối đa 5 căn mỗi câu).

## Hạn chế

- Nhiệm vụ mẫu không đổi (đề nêu "3 căn tốt nhất").
- Nút "Xem N căn còn lại" khi có hơn 10 căn chưa làm.
- Không có model, câu liệt kê quận bằng dấu phẩy ("ở Bình Thạnh, Thủ Đức, Gò Vấp") chỉ nhận quận đầu; dạng "A hoặc B hoặc C" nhận đủ. Có từ trước, lộ ra khi viết test.

## Task sau cần biết

- Kỳ vọng nào đếm số thẻ sau một lần tìm phải tính theo 10.
- Docker cổng 8080 đã build lại từ `feat/post-deadline` sau thay đổi này.
