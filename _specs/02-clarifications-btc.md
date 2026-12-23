# 02 — Câu hỏi gửi Ban tổ chức

> Gửi trong 01 giờ đầu. Nếu không có phản hồi kịp, áp dụng giả định in nghiêng và ghi vào `DECISIONS.md`.

---

**Kính gửi Ban tổ chức,**

Em xin hỏi hai điểm về dữ liệu tin đăng, vì ảnh hưởng tới kết quả tìm kiếm và chọn căn tốt nhất:

**Câu 1 — Tin trùng**

Đề yêu cầu bộ dữ liệu có *"tin trùng là cùng một căn đăng nhiều lần, có thể khác id và khác câu chữ"*, nhưng chưa nêu cách xử lý khi trả kết quả cho người dùng. Em xin hỏi:

a) Khi phát hiện tin trùng, hệ thống nên:
   - (1) **gộp thành một tin** (giữ tin đăng mới nhất, ghi chú "đã gộp N tin trùng"), hay
   - (2) **vẫn hiển thị riêng từng tin** kèm cảnh báo "có thể trùng với tin X"?

b) Bộ dữ liệu chuẩn có quy ước nào để nhận diện tin trùng không (ví dụ: cùng chủ nhà/số điện thoại, toạ độ gần nhau, cùng số phòng ngủ, diện tích tương đương), hay thí sinh tự đề xuất tiêu chí?

*Nếu không có hướng dẫn thêm, em sẽ chọn (1) — gộp, giữ tin mới nhất — và nhận diện bằng code theo: cùng `owner_id` hoặc cùng số điện thoại, toạ độ cách nhau dưới 100m, cùng số phòng ngủ, diện tích lệch dưới 10%.*

**Câu 2 — Tin giá cũ**

Đề định nghĩa *"tin có `price_updated_at` cũ hơn 30 ngày so với thời điểm hiện tại được coi là giá cũ"*, nhưng chưa nêu cách xử lý. Em xin hỏi tin giá cũ nên:
   - (1) **bị loại** khỏi kết quả tìm kiếm,
   - (2) **vẫn hiển thị**, gắn nhãn "giá có thể đã thay đổi" và xếp hạng thấp hơn tin cùng điều kiện có giá mới, hay
   - (3) **vẫn hiển thị và xếp hạng bình thường**, chỉ gắn nhãn?

Ngoài ra, nếu tin giá cũ có giá thấp hơn ngân sách nhưng có khả năng giá thực tế đã vượt, hệ thống có cần chủ động đề xuất hỏi lại giá chủ nhà không?

*Nếu không có hướng dẫn thêm, em sẽ chọn (2), và khi tin giá cũ lọt vào danh sách đề xuất thì tin nhắn nháp gửi chủ nhà sẽ tự kèm câu hỏi xác nhận giá hiện tại.*

Em cảm ơn Ban tổ chức.

---

## Phản hồi của BTC (2026-12-23)

### Câu 1 — Tin trùng → phương án (1) gộp
- Gộp thành **một tin đại diện**. Shortlist "3 căn tốt nhất" phải là 3 căn khác nhau.
- Tin đại diện lấy **bản cập nhật gần nhất**; ghi chú đã gộp bao nhiêu tin; **giữ danh sách mã tin đã gộp** để kiểm tra.
- Giá khác nhau → dùng giá có `price_updated_at` gần nhất, kèm **lịch sử hoặc khoảng giá**.
- Không có quy ước nhận diện bắt buộc — thí sinh tự đề xuất.
- ⚠ Cảnh báo: cùng SĐT môi giới + toạ độ tòa nhà < 100m + cùng số PN + diện tích lệch < 10% **dễ gộp nhầm hai căn khác nhau cùng chung cư**.
  - **Chỉ tự động gộp khi độ tin cậy cao.**
  - Giống một phần → gắn nhãn **"có thể trùng"** (không gộp).
  - **Bắt buộc có ca kiểm thử chống gộp nhầm.**
- SĐT dùng đối chiếu **chỉ xử lý nội bộ, ưu tiên dạng băm**, không hiển thị cho vai không có quyền, không gửi model.

### Câu 2 — Tin giá cũ → phương án (2)
- Vẫn hiển thị, nhãn **"giá có thể đã thay đổi"**, xếp hạng thấp hơn tin tương đương có giá mới. Không loại, không xếp như giá chắc chắn.
- Giá cũ = **chưa xác nhận** khi đối chiếu ngân sách → **không được khẳng định căn đó còn trong ngân sách**.
- Lọt shortlist → tin nháp kèm câu hỏi **giá hiện tại, tình trạng còn trống, phí liên quan**; gửi vẫn phải qua thẻ xác nhận.
- **Trước đặt cọc hoặc đề nghị giá bắt buộc xác nhận lại giá.**

### Đề xuất triển khai nhận diện trùng (của mình — cần ghi vào ARCHITECTURE/DECISIONS)
Chấm điểm cặp tin bằng code, chia 3 mức:

| Tín hiệu | Ghi chú |
|---|---|
| `phone_hash` hoặc `owner_id` giống | Băm SHA-256 số đã chuẩn hoá (+84→0, bỏ ký tự), có salt nội bộ |
| Khoảng cách toạ độ | < 30m mạnh; 30–100m yếu |
| `bedrooms` giống | Bắt buộc (khác → không bao giờ trùng) |
| `size_m2` lệch | ≤ 3% mạnh; ≤ 10% yếu |
| Độ tương đồng title/address_hint (token, bỏ dấu) | Hỗ trợ |
| **Định danh căn khác nhau** trong text (tầng X, căn/phòng A12, block B) | **Phủ quyết: không gộp** |

- **Gộp tự động** (độ tin cậy cao): cùng chủ/phone_hash **và** < 30m **và** cùng PN **và** diện tích ≤ 3% **và** không có định danh căn mâu thuẫn.
- **"Có thể trùng"** (gắn nhãn, không gộp): khớp một phần (vd cùng chủ, < 100m, cùng PN, diện tích ≤ 10%).
- **Khác nhau:** còn lại.
- Test bắt buộc: (a) 2 tin cùng căn khác câu chữ → gộp; (b) 2 căn cùng chung cư, cùng môi giới, cùng PN, diện tích gần bằng, khác tầng/mã căn → **không gộp**; (c) giống một phần → nhãn "có thể trùng"; (d) giá khác nhau → lấy giá mới nhất + khoảng giá.

## Trạng thái

| # | Nội dung | Trạng thái | Quyết định hiện hành |
|---|---|---|---|
| Q1 | "Thứ 7 này" khi hôm nay là T7/CN | Chốt nội bộ | T7 còn slot → hôm nay; CN → T7 kế tiếp; luôn nói rõ ngày |
| Q2 | Tin trùng | **BTC đã trả lời** | Gộp khi độ tin cậy cao (tin đại diện mới nhất + danh sách mã gộp + khoảng giá); giống một phần → "có thể trùng"; test chống gộp nhầm; SĐT đối chiếu dạng băm |
| Q3 | Tin giá cũ | **BTC đã trả lời** | Hiện + nhãn + xếp thấp hơn; giá = chưa xác nhận khi so ngân sách; tin nháp hỏi giá/còn trống/phí; xác nhận lại giá trước cọc/đề nghị giá |
| Q4 | Vai owner là owner nào | Chốt nội bộ | Chọn kèm `owner_id`; chỉ tin của chính owner đó thấy số đầy đủ |
| Q5 | `pet_policy: unknown` | Giả định | Không tính khớp; chỉ bổ sung khi < 3 kết quả, kèm ghi chú |
