# Handover — Task 3: Chuẩn hoá ngày giờ tiếng Việt

**Trạng thái:** ✅ Xong · **Commit:** `5f1c83b`

## Mục tiêu
Tính ngày giờ từ câu tiếng Việt bằng code, theo giờ Việt Nam và theo thời điểm hiện tại do giám khảo đặt. Model không bao giờ phải tự tính ngày.

## File
`shared/src/normalize/date.ts` và test `date.test.ts`

## Interface
```ts
import { resolveDateTime, slotLabel, vnParts, toVnIso, type DateParse } from '@gofind/shared/normalize/date';
resolveDateTime(text: string, now: Date): DateParse | null
// DateParse = { date?: 'YYYY-MM-DD'; alt_date?; time?: 'HH:mm'; time_range?: [from, to]; vague: boolean; explain: string }
slotLabel('2026-12-19T09:00:00+07:00') // "T7 19/12 09:00"  (CN cho chủ nhật)
vnParts(d: Date)                       // { y, m, d, weekday(0=CN..6=T7), hh, mm } theo UTC+7
toVnIso('2026-12-19', '09:00')         // "2026-12-19T09:00:00+07:00"
```

## Quy tắc
**Tuần và ngày trong tuần**
- Tuần bắt đầu từ thứ 2.
- **"thứ X (này)":** chọn ngày X của tuần hiện tại nếu ngày đó chưa qua. Nếu đã qua thì lấy ngày X của tuần sau.
- **Hôm nay đúng là ngày X:** trả về ngày hôm nay, kèm `alt_date` là cùng thứ đó của tuần sau. Bước lấy slot (Task 9/17) sẽ dùng `alt_date` khi hôm nay không còn slot. Đây là giả định Q1 đã chốt.
- **Chủ nhật gõ "T7 này":** lấy thứ 7 kế tiếp, cách 6 ngày.
- **"tuần sau" / "tuần tới":** ngày X của tuần kế tiếp.

**Các cách nói khác**
- **"cuối tuần":** `vague: true`, `date` là thứ 7, `alt_date` là chủ nhật.
- **Từ chỉ ngày:** "hôm nay", "mai"/"ngày mai", "mốt"/"ngày kia".
- **Dạng `dd/mm(/yyyy)`:** nếu ngày đã qua trong năm nay thì hiểu là năm sau.

**Giờ**
- **Cách viết giờ:** `9h`, `9g`, `9 giờ`, `15h30`.
- **Có buổi đi kèm:** "chiều" hoặc "tối" thì cộng 12 giờ (riêng 12 giờ giữ nguyên). "Trưa" kèm 1–2 giờ thì cộng 12.
- **Có buổi mà không có giờ:** trả `time_range`:

  | Buổi | Khoảng giờ |
  |---|---|
  | sáng | 08–12 |
  | trưa | 11–13 |
  | chiều | 13–18 |
  | tối | 18–21 |

**Bẫy khi bỏ dấu (đã xử lý)**
- "một" và "mốt" đều thành `mot`. Nên "mốt" được nhận diện trên văn bản **còn dấu**.
- "tối" (buổi tối), "tới" (đến), "tối đa" (mức trần) đều thành `toi`.
  - Văn bản có dấu: "tối" chỉ được tính là buổi tối khi không đi liền "đa" hoặc "thiểu".
  - Văn bản không dấu: `toi` chỉ được tính là buổi tối khi đứng sát ngay một mốc giờ.
- Giá như `12tr5` và diện tích như `62m2` không bị hiểu nhầm thành giờ.

**`explain`**
Ví dụ: `"Thứ 7, 19/12/2026 lúc 09:00"`. Với "cuối tuần": `"Cuối tuần: Thứ 7, … hoặc Chủ nhật, …"`. Chuỗi này dùng để nêu giả định cho người dùng.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run shared/src/normalize/date.test.ts` | **31 passed** (17 ca theo plan, 14 ca biên) |
| `npm test` | 67/67 |

## Lệch so với plan (rulings)
1. **Thêm `toVnIso`.** Task 5 (gate) và Task 17 (đặt slot) cần dựng ISO theo giờ Việt Nam.
2. **Thêm khung "trưa" 11–13.** Plan chỉ có sáng, chiều, tối.
3. **`explain` có thêm giờ** (`lúc HH:mm`) khi câu có giờ.

## Hạn chế
- Không hiểu "đầu tuần", "giữa tháng", "tuần sau nữa", hay ngày viết bằng chữ ("hai mươi tháng mười hai").
- Không hiểu "12h đêm" hay "nửa đêm".
- Câu có nhiều ngày thì chỉ lấy ngày đầu tiên khớp.

## Task sau cần biết
- **Task 5:** dùng `slotLabel(slot)` để thay `{{slot}}` trong tin nhắn.
- **Task 9:** lọc slot theo `date`. Nếu `alt_date` có giá trị và `date` hết slot thì dùng `alt_date`.
- **Task 14 (`normalizePatch`):** `viewing_date` lấy `date`; `viewing_time` lấy `time`, hoặc lấy `time_range` khi không có `time`. `vague: true` thì đưa vào `vague[]`. `explain` đưa vào khối assumptions.
