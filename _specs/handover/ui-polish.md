# Giao diện: dễ nhìn, dễ thao tác, giống chatbot

**Mục tiêu:** user yêu cầu làm lại UI cho dễ nhìn, dễ hiểu. Chỉ sửa `web/`, không đổi API hay server.

| Màn | Thay đổi |
|---|---|
| Khung chung | Thanh trên gọn; vai, giờ, task, nạp dữ liệu, reset nằm trong **Công cụ giám khảo** (mặc định đóng). Hiện model đang dùng |
| Chat | Ô nhập cố định ở đáy, Enter để gửi, Shift+Enter xuống dòng. Câu ví dụ khi chưa có hội thoại. Tiêu chí gộp một khối, một nút Sửa. Tin đánh số "Căn 1, 2…" và có nút Đặt lịch xem |
| Thẻ xác nhận | Có tên căn. Thẻ tin nhắn khoá tới khi lịch được xác nhận. Nút "n thẻ chờ bạn xác nhận" nhảy tới thẻ |
| Nhu cầu (tên cũ: Brief) | Nguồn, ngày, mốc địa điểm hiện bằng chữ thay cho mã nội bộ |
| Kế hoạch & Log | Tổng bước xong và token so với ngân sách, bước nào chờ bước nào |
| Cài đặt | Lỗi kết nối có kèm cách xử lý, vẫn hiện mã lỗi |

**Kiểm tra:** `npx vitest run`, `npm run typecheck`; xem ảnh chụp ở 1366 px và 390 px, không cuộn ngang, không lỗi JS.

**Ruling:**
- Nút Đặt lịch xem gửi câu "Đặt lịch xem căn <mã>" theo mã, không theo số thứ tự, vì danh sách cũ có thể không còn là danh sách server đang đếm. Đổi lại tốn 1 lần gọi model.
- "n thẻ chờ" chỉ tính thẻ của câu trả lời mới nhất, vì thẻ cũ có thể đã hết hạn.

**Hạn chế:** chưa thử với trình đọc màn hình; chưa có giao diện tối.
