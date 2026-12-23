# Chọn căn thì đi tới đặt lịch

**Mục tiêu:** user nói "lấy căn này nha", app soạn tin nhắn rồi dừng, không hỏi giờ xem.

- `runGoals`: `intent = select` mà `goals` chỉ có `draft_message` (không có `book`) thì bỏ goal đó và đi luồng đặt lịch; thẻ đặt lịch vốn đã kèm tin nhắn.
- `slotQuestion(text, slots)`: một câu cho cả ngày và giờ, `id = missing_required:viewing_time`, `value` là slot ISO, tối đa `SLOT_BUTTONS = 6`. Thay câu hỏi chỉ hỏi ngày trong `askViewing`. User đã nói giờ mà chưa nói ngày thì chỉ đưa các slot đúng giờ đó (nếu có).
- `confirmed(card)`: gửi tin riêng xong, căn đó chưa có lịch và không có thẻ đang chờ thì thêm khối `question` (`COPY.offer_viewing`) và lưu `pending_question`.

**Test:** `npx vitest run server shared` → 888/888, web 69/69, typecheck sạch; `MOCK=1` 50 hành trình 18/50, 0 vi phạm cổng loại. Diễn lại cuộc trò chuyện của user với gemini-3.5-flash-lite: đúng luồng.

**Hạn chế**
- Ngày giờ xem đã chốt được nhớ trong Brief, nên chọn căn khác sau đó sẽ dùng lại ngày cũ nếu căn mới còn trống. Thẻ vẫn hiện rõ ngày trước khi xác nhận.
- Gợi ý sau khi gửi tin mà user bấm thì tạo thêm một thẻ tin nhắn (có giờ hẹn); tin trước đã gửi không thu hồi được.
