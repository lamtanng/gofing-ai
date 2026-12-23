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

**Rà lần hai** (user yêu cầu kiểm lại): thẻ hết hạn, nút cũ, câu gộp, căn vừa bị thuê, sửa thẻ, ngày đã qua. Thêm:

| Lỗi tìm được | Sửa |
|---|---|
| Thẻ hết hạn vẫn nói "đang chờ", đưa ra bấm thì báo hết hạn | `gate.expired`, `gate.renew` |
| "So sánh + nhắn chủ nhà" → "Chưa có căn nào khớp" ở mọi giai đoạn | Kế hoạch không có bước tìm thì dùng danh sách trên màn hình; tin nhắn đi qua `draftFlow` |
| Đã có lịch, nhờ "đặt lịch và nhắn" → mất phần nhắn tin | Đưa lại tin chưa gửi |
| Sửa tin thành rỗng vẫn gửi được | `text_empty` |
| Căn đã thuê vẫn được so sánh, đo quãng đường, trả lời như bình thường | `stillForRent` |
| Đã xem nhà xong, "chốt căn" → "không có lịch trống" | `viewingOver` |
| "15/12" nói ngày 17/12 → hiểu là 2027; hoặc âm thầm dùng ngày đã lưu | `isViewingDay`, `Turn.badDay` |
| Nói lại đúng giờ của thẻ → báo "đã huỷ thẻ vì bạn đổi giờ" | `dropOutdatedBooking` so với slot của thẻ |
| Nút nhận cả giá trị app không đưa ra | Kiểm `options` |

Ngoài test, đã chạy chuỗi hành động ngẫu nhiên (hơn 100.000 bước, xen thẻ hết hạn, đổi giờ, căn bị thuê) với 17 luật bất biến: 0 vi phạm; cùng bộ này trên code trước khi sửa tìm ra 3 loại lỗi.

**Interface:** `NEEDS`, `firstUnmet(action, facts)`; `ExecuteFailure` thêm `listing_unavailable`, `slot_unavailable`; `Turn.when`.

**Test:** server+shared 936/936, web 70/70, typecheck sạch; `MOCK=1` 50 hành trình 18/50, 0 vi phạm cổng loại.

**Hạn chế**
- Chưa huỷ hoặc dời được lịch đã xác nhận; app tạo thẻ mới và nhắc lịch cũ còn.
- Trùng giờ chỉ cảnh báo, không chặn.
- Chủ nhà vẫn đặt lịch được chính căn của mình (design §17.10: owner chat như renter).
- Lần rà hai chưa chạy được với model thật: Gemini báo hết hạn mức (429).
- Danh sách trên màn hình không tự cập nhật khi một căn vừa được thuê; chỉ biết khi user chọn căn đó.
