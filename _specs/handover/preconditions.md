# Điều kiện của từng hành động

**Mục tiêu:** user yêu cầu code phải xét điều kiện từng trường hợp, không làm theo model vô điều kiện. Đã chạy 10 hành động × 6 giai đoạn (trống, có danh sách, đang xem 1 căn, thẻ chờ, đã đặt lịch, danh sách rỗng) và 8 tình huống lúc xác nhận.

| Lỗi tìm được | Sửa |
|---|---|
| Căn đã có người thuê vẫn chọn, đặt lịch, nhắn tin được | `isForRent` trong `availableSlots`, `stopped` và hai executor |
| Thẻ của user này, user khác xác nhận được | `setViewer` huỷ thẻ đang chờ khi đổi user |
| Tin hẹn một giờ đã qua vẫn gửi được | Executor `send_message` xét `slot` |
| Đã có lịch mà "chốt căn" → báo "không có lịch trống" (vì chính mình đã đặt) | `keptViewing` → nhắc lịch đang có |
| "Nhắn chủ nhà" khi chưa rõ căn → lấy căn đầu danh sách | Hỏi căn, `resume_goals = ['draft']` |
| Nhờ soạn tin khi có thẻ lịch chờ → mất thẻ lịch | Hiện lại cả hai thẻ |
| Hai lịch trùng giờ không ai báo | `clashOf`: tự chọn slot khác nếu có, không thì cảnh báo |
| Hỏi quãng đường khi chưa có danh sách → liệt kê 22 căn bất kỳ | Nói cần danh sách |
| Đặt lịch căn khác → huỷ âm thầm tin nhắn đang chờ của căn đã đặt | Chỉ huỷ thẻ lịch cũ và tin của chính căn đó |
| Đổi ngày thì vẫn bị buộc theo giờ của ngày cũ | Giờ cũ chỉ là ưu tiên |

**Interface:** `NEEDS`, `firstUnmet(action, facts)`; `ExecuteFailure` thêm `listing_unavailable`, `slot_unavailable`; `Turn.when`.

**Test:** server+shared 911/911, web 69/69, typecheck sạch; `MOCK=1` 50 hành trình 18/50, 0 vi phạm cổng loại.

**Hạn chế**
- Chưa huỷ hoặc dời được lịch đã xác nhận; app tạo thẻ mới và nhắc lịch cũ còn.
- Trùng giờ chỉ cảnh báo, không chặn.
- Danh sách trên màn hình không tự cập nhật khi một căn vừa được thuê; chỉ biết khi user chọn căn đó.
