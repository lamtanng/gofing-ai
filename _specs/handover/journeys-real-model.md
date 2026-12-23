# 50 hành trình người dùng, chạy qua model thật

**Mục tiêu:** kiểm app theo cách một người thuê nhà thật sẽ dùng (nhiều lượt, đổi ý, nói tắt, hỏi ngoài lề), với model thật thay vì mock.

**File:** `scripts/journeys/scenarios.ts` (50 kịch bản kèm kỳ vọng), `scripts/journeys/run.ts` (chạy và chấm bằng code). Không đổi code server hoặc web.

## Cách chạy

```bash
LLM_BASE_URL=http://localhost:20128/v1 LLM_MODEL=<model> LLM_API_KEY=<key> node --import tsx scripts/journeys/run.ts          # đủ 50, khoảng 1 phút
… node --import tsx scripts/journeys/run.ts A08 E07     # chỉ vài kịch bản
MOCK=1 node --import tsx scripts/journeys/run.ts        # không gọi model
```

Mỗi hành trình có app và DB riêng trong RAM. Key chỉ đọc từ biến môi trường. Transcript từng lượt nằm trong `.superpowers/journeys/<id>.md` (git không theo dõi).

Luật chấm chung cho mọi lượt: không lộ SĐT, không lộ key, không thực thi khi chưa xác nhận, không gửi SĐT hay mô tả tin cho model, số lần gọi trong log khớp số request thật, tối đa 1 câu hỏi, câu hỏi phải có nút bấm.

## Kết quả (2026-12-23, commit `7625c16`, model `easylang` → claude-haiku-4.5)

- **10/50 đạt**, 187 lượt, 0 lỗi gọi model, **0 vi phạm cổng loại**. (Lượt chạy đủ bộ ra 9/50; B07 được tính đạt sau khi sửa một kỳ vọng sai và chạy lại riêng.)
- Khoảng 1,25 triệu token vào cho cả bộ, ~6.700 mỗi lần gọi. Prompt NLU của app chỉ 1.084 ký tự, nên phần lớn là do gateway/model này cộng thêm. **Không dùng số này cho Phụ lục B.**
- Model không trả kết quả y hệt nhau giữa các lần, nên con số có thể lệch vài hành trình.

## Lỗi tìm được, xếp theo mức ảnh hưởng

| # | Lỗi | Hành trình | Nguyên nhân, hướng sửa |
|---|---|---|---|
| 1 | Xin đặt lịch, đã nói căn và ngày, mà không ra thẻ | A04 A07 B02 B09 C07 D01 D06 E03 E04 E05 E06 F01 F06 G03 | Model đặt "thứ 7" vào `vague`, bỏ sót, hoặc trả `goals` lạ (`book:1`, `viewing_date`). Code nên tự đọc ngày từ câu gốc, và coi `intent=book` + có ref là đủ để đặt |
| 2 | Đổi ngày nhưng thẻ vẫn giữ ngày cũ, bấm xác nhận là đặt sai ngày | A08 | Model ghi ngày là `inferred` nên không đè được ngày đã chốt. Ngày user nói thẳng phải là `explicit` |
| 3 | Gọi theo mã "căn L008" thì không ra đúng căn | A04 C01 C07 D06 | Model trả `index: 0` cho mã tin. Code nên đọc mã `L\d+` trong `raw` trước, bỏ qua index |
| 4 | "trừ Quận 7 với Thủ Đức" → tìm đúng hai quận đó | E07 | Code gom mọi quận thấy trong `raw`. Cần nhận ra "trừ / không thích / ngoài" |
| 5 | Tự thêm quận user không nói (Phú Nhuận → thêm Quận 7) | 15 | Model bịa `value`. Khi `raw` đã có tên quận nhận ra được thì chỉ dùng `raw` |
| 6 | Nói "tìm được 7 căn" nhưng chỉ hiện 1 | B01 B05 B09 C08 E07 E08 F03 | Nhiều khả năng do model tự thêm mục tiêu `rank:1` (chưa xác minh). Chỉ nhận `rank:N` khi câu có nói số lượng |
| 7 | Hỏi "Bạn nói '…' — cụ thể là thế nào?" không có nút bấm | A06 B06 B08 C03 E02 G03 | `vague` có key không phải tiêu chí. Bỏ mọi `vague` không tạo được nút |
| 8 | So sánh ghi "10.2 tỷ" thay vì triệu | A02 C01 C04 G03 | Composer nhận `price_tr` trần. Gửi sẵn chuỗi "10,2 triệu", và chặn "tỷ" ở bộ kiểm tra |
| 9 | Hỏi tin mới bằng câu khác mẫu thì hiện cả tin cũ | D01 D02 D03 | Ý định `new_listings` không được nhận ra |
| 10 | Chưa trả lời được: đang nhớ gì về tôi, hủy/dời lịch, đã đặt lịch nào, căn nào có máy giặt, SĐT chủ nhà, kinh nghiệm thuê nhà | D05 E01 F02 G02 G04 | Chưa có nhánh xử lý |

Lỗi 1–8 sửa được bằng code, không tốn thêm token.

## Trạng thái sau khi sửa

Lỗi 1–9 đã sửa, xem [journeys-fixes.md](journeys-fixes.md). Lỗi 10 chưa làm. Bảng kết quả ở trên là **trước khi sửa**; chưa chạy lại với model thật.

## Ghi chú cho lần sau

- Sau mỗi đợt sửa, chạy lại đủ bộ và so với bảng trên. Nên thử thêm một model khác, vì lỗi 5 và 8 phụ thuộc nhiều vào model.
- `gate` trong kết quả là vi phạm cổng loại, phải bằng 0.
