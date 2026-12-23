# Handover — Task 2: Chuẩn hoá tiền tiếng Việt

**Trạng thái:** ✅ Xong · **Commits:** `f32daf4` (fold), `17aa039` (money)

## Mục tiêu
Đổi các cách viết tiền tiếng Việt thành số VND bằng code, để model không bao giờ phải tự tính tiền (đề yêu cầu chuẩn hoá tiền "bằng code ở đâu, để model không tự tính").

## File đã tạo
| File | Vai trò |
|---|---|
| `shared/src/normalize/text.ts` | `fold(s)`: viết thường, bỏ dấu, đổi `đ` → `d`, gộp khoảng trắng. **Mọi module rule (ngày, khu vực, fast-path) dùng chung hàm này** |
| `shared/src/normalize/money.ts` | `parseMoney`, `formatVnd`, type `MoneyParse` |

## Interface
```ts
import { parseMoney, formatVnd, type MoneyParse } from '@gofind/shared/normalize/money';
import { fold } from '@gofind/shared/normalize/text';
parseMoney(text: string): { min?: number; max?: number; approx: boolean; raw: string } | null
formatVnd(n: number): string        // 12_000_000 → "12 triệu", 11_500_000 → "11,5 triệu", 1_200_000_000 → "1,2 tỷ"
fold(s: string): string             // "Tối Đa 12 Triệu" → "toi da 12 trieu"
```

**Quy tắc:**
- **Đơn vị:** `củ`, `tr`, `triệu`, `m` = 1e6; `tỏi`, `tỷ` = 1e9; `k`, `nghìn`, `ngàn` = 1e3.
- **Số VND viết thường:** dạng có dấu phân cách hoặc kèm "đồng"/"đ", chỉ nhận khi ≥ 100.000.
- **Dạng ghép:** `12tr5` = 12,5 triệu; `1 tỏi 2` = 1,2 tỷ; `rưỡi` = +0,5 đơn vị.
- **Khoảng giá:** `10-12tr`, `từ 8 đến/tới 10 triệu` cho ra `{min, max}`. Khoảng giá được nhận trước số đơn, để chữ "tới" không bị hiểu thành "tỏi".
- **Từ chỉ mức:**
  - `tối đa`, `dưới`, `không quá`, `trở xuống` → `max`
  - `trên`, `ít nhất`, `tối thiểu`, `trở lên` → `min`
  - `khoảng`, `tầm`, `cỡ` → `approx: true`, khoảng ±10%
  - Số không kèm từ chỉ mức hiểu là `max`
- **Chỉ trả về biểu thức tiền đầu tiên** tìm thấy trong câu.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run shared/src/normalize` | **2 files, 25 tests passed** (money 23, fold 2) |

Ngoài các ca có trong plan, có thêm các ca biên:
- `62m2` không phải tiền.
- "từ 8 tới 10 triệu" là khoảng giá.
- "12 triệu 2 phòng" không bị hiểu thành 12,2 triệu.
- Số thập phân viết bằng dấu phẩy hoặc dấu chấm.
- `12.000.000đ`, `12000000 đồng`.
- "trở lên".
- Số tiền nằm giữa một câu dài.

## Lệch so với plan (rulings)
1. **Thêm `fold()` vào `text.ts`**, commit riêng. Plan chỉ ghi "bỏ dấu" bên trong money, nhưng ngày, khu vực và fast-path đều cần cùng thao tác này. Gom về một chỗ để tránh lặp code (DRY).
2. **Thêm hỗ trợ số VND viết thường** (`12.000.000đ`) và "trở lên/trở xuống". Plan không ghi, nhưng dữ liệu hoặc câu của giám khảo rất dễ có các dạng này.
3. **Hai test thêm (VND viết thường, "trở lên") được viết cùng lúc với code**, nên không có bước nhìn thấy fail trước. Để bù lại, mình đã kiểm tra bằng mutation: tắt tính năng thì đúng 2 test này fail, bật lại thì 25/25 pass.

## Hạn chế
- Chỉ nhận biểu thức tiền đầu tiên. Câu có hai mức giá (ví dụ "12 triệu, hoặc 15 triệu nếu có nội thất") chỉ lấy mức đầu.
- Chữ "m" được coi là triệu (`12m`). Ngoại lệ là `m2`/`m²` và khi chữ "m" dính liền với một chữ cái phía sau.
- Chưa hỗ trợ tiền viết bằng chữ ("mười hai triệu").

## Task sau cần biết
- **Task 3 (ngày) và Task 7 (khu vực)** nên dùng `fold()` từ `@gofind/shared/normalize/text`.
- **Task 11 (copy)** dùng `formatVnd` cho câu hỏi về mâu thuẫn ngân sách, ví dụ "12 triệu" và "15 triệu".
- **Task 14 (`normalizePatch`)** gọi `parseMoney(raw)` cho patch có key `budget_max_vnd`/`budget_min_vnd`.
  - Kết quả `approx` thì đưa vào `vague`.
  - Có cả `min` và `max` thì tạo 2 patch item.
