# Thẻ tin dễ đọc hơn

**Mục tiêu:** user nhìn danh sách căn mà thấy rối, thông tin không rõ. Mỗi căn thành một khung riêng, mỗi thông tin có tên và luôn nằm cùng một chỗ để so các căn với nhau.

**File sửa**
- `web/src/components/ListingCard.tsx`: giá và trạng thái ngân sách ở góc phải; ô thông số có tên (Phòng ngủ, Diện tích, Thú cưng, Quãng đường); Tiện ích; cảnh báo; Chủ nhà cùng hai nút Mô tả và Đặt lịch xem.
- `web/src/screens/Chat.tsx`: các căn cách nhau thay vì chung một khung.

**Interface:** props của `ListingCard` không đổi. Server và API không đổi; `pet_policy`, `price_updated_at` vốn đã có trong `ListingView`.

**Test:** `npx vitest run web/src/components/ListingCard.test.tsx` 11 pass (8 test fail trước khi sửa). Toàn bộ: server 921, web và shared 205. Đã xem ảnh chụp ở 1000 px và 390 px (mock mode), không tràn ngang, không lỗi JS.

**Ruling:** "Trong ngân sách" đổi từ nhãn màu sang chữ nhỏ dưới giá, vì gần như căn nào cũng có nên không giúp so sánh; màu vàng chỉ dành cho điều cần chú ý. Sai thì mất: người dùng khó thấy trạng thái này hơn một chút. Giá cũ vẫn không bao giờ ghi "Trong ngân sách", và nay kèm ngày cập nhật.

**Hạn chế:** thẻ cao hơn trước, nên danh sách 10 căn phải cuộn nhiều hơn. Tiện ích do code rút từ mô tả của chủ nhà, thiếu trong mô tả thì không hiện.
