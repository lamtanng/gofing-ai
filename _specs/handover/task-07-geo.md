# Handover — Task 7: Khu vực, mốc địa điểm, quãng đường

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `6c154ee` | `area.ts`: chuẩn hoá khu vực, tìm khu vực trong câu, `matchArea`, `resolvePlace` |
| `eb43e1b` | `distance.ts`: haversine × 1.3, thời gian xe máy, nhãn hiển thị |

## Mục tiêu
Xử lý **Review Focus 1**: dữ liệu giám khảo ghi `area` khác chính tả ("Q. Bình Thạnh", "Binh Thanh", "quận bình thạnh") mà người dùng vẫn tìm ra tin. Map mốc địa điểm sang `places` mà không đoán. Ước tính quãng đường bằng code, 0 token.

## File
| File | Vai trò |
|---|---|
| `server/src/core/geo/area.ts` | `AREAS`, `normalizeArea`, `findAreasInText`, `matchArea`, `resolvePlace` |
| `server/src/core/geo/distance.ts` | `haversineKm`, `estimateRoute`, `routeLabel`, `ROUTE_FACTOR`, `MOTORBIKE_KMH`, `PLACE_NO_DATA`, type `LatLng`, `Route` |

Cả hai đều là code thuần (không IO, không `Date.now()`).

## Interface công khai
```ts
import { AREAS, normalizeArea, findAreasInText, matchArea, resolvePlace } from '../geo/area';
import { estimateRoute, haversineKm, routeLabel, PLACE_NO_DATA } from '../geo/distance';

AREAS: readonly string[]                       // 24 tên chuẩn: 'Quận 1'…'Quận 12', 'Bình Thạnh', 'Phú Nhuận', 'Gò Vấp', 'Tân Bình',
                                               // 'Tân Phú', 'Bình Tân', 'Thủ Đức', 'Củ Chi', 'Hóc Môn', 'Bình Chánh', 'Nhà Bè', 'Cần Giờ'
normalizeArea(text: string): string | null     // 'Q. Bình Thạnh, TP.HCM' → 'Bình Thạnh'; 'q.1' → 'Quận 1'; 'PN' → 'Phú Nhuận'; 'Dĩ An' → null
findAreasInText(text: string): string[]        // theo thứ tự xuất hiện, không trùng
matchArea(listingArea: string, wanted: string[]): boolean
resolvePlace(raw: string, places: Place[]): { place_id: string } | { no_data: true; raw: string }

haversineKm(a: LatLng, b: LatLng): number      // R = 6371
estimateRoute(a: LatLng, b: LatLng): { km: number; minutes: number }   // km = round1(haversine × 1.3); minutes = round(km / 20 × 60)
routeLabel(r: Route): string                   // '≈ 4.2 km (ước tính), ~13 phút xe máy'
```

## Quy tắc so khớp
- Mọi so khớp chạy trên `fold()` (bỏ dấu, `đ → d`, viết thường), rồi đổi mọi ký tự không phải chữ/số thành dấu cách. Nhờ vậy `Q.1`, `q. 1`, `q 1`, `Q1`, `Quận 01`, `District 1` đều là `Quận 1`.
- **`normalizeArea`** thử theo thứ tự:
  1. Cả chuỗi là một quận: bỏ hậu tố thành phố (`TP.HCM`, `tphcm`, `Hồ Chí Minh`, `Sài Gòn`…), rồi khớp dạng số `quận|q|district + 1..12`, hoặc tên (bỏ tiền tố `quận|q|huyện|h|thành phố|tp`), hoặc viết tắt `bt|pn|gv|tb|td`.
  2. Nếu không, lấy khu vực đầu tiên mà `findAreasInText` tìm được.
- **`findAreasInText`** quét một lượt từ trái sang phải, không chồng lấn, tên dài thử trước. Vì vậy "Tân Bình Tân Phú" ra `['Tân Bình', 'Tân Phú']`, không lòi ra "Bình Tân". Số quận không nuốt nhau ("quận 10" ≠ "quận 1", "quận 15" bị bỏ qua).
- **`matchArea`** so key của hai bên. Key là tên chuẩn nếu có trong bảng; nếu không thì là chuỗi đã fold (bỏ tiền tố, hậu tố thành phố). Nhờ vậy khu vực ngoài bảng mà có trong dữ liệu (ví dụ "Dĩ An") vẫn khớp với chính nó.
- **`resolvePlace`**: bỏ giới từ đầu câu (`gần|tới|đến|ở|tại`), rồi khớp **nguyên cụm** với `name` hoặc `aliases` của place. Nếu cụm là một quận thì cũng khớp với alias là cùng quận đó viết khác (`Q.1` ↔ alias `quận 1`). Nhiều place cùng khớp thì lấy place đầu tiên theo thứ tự trong danh sách. Không khớp một phần, không đoán.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/geo` | **2 files, 64 tests passed** (6 nhóm ca của plan + ca biên) |
| `npm run typecheck` | sạch |

Ca biên đáng chú ý: 26 biến thể chính tả (`Q.1`, `Quận 01`, `Q.BT`, `H. Củ Chi`, `TP. Thủ Đức`, `BÌNH THẠNH`…); `Quận 13`, `Q.0`, `2PN` trả null; Bình Tân / Tân Bình / Bình Thạnh khác nhau; "2PN", "2 pn" trong câu không bị hiểu là Phú Nhuận; `resolvePlace` không khớp "trung tâm thương mại Vạn Hạnh" dù có alias "trung tâm".

## Lệch so với plan (rulings)
1. **Viết tắt (`bt`, `pn`, `gv`, `tb`, `td`) trong câu chỉ được nhận khi đi sau `q.`/`quận`** (ví dụ "q.pn", "q bt"). Còn khi cả giá trị là viết tắt (ô nhập khu vực, nút nhanh, trường `area` của tin) thì nhận luôn, như plan yêu cầu `normalizeArea('PN')`.
   - Vì sao: "2PN" / "2 pn" là "2 phòng ngủ", câu nào của user cũng có.
   - Nếu sai: user gõ "tìm ở bt" sẽ không ra Bình Thạnh từ rule; nlu vẫn trả `areas` nên chỉ mất đường fast-path.
2. **Giữ Quận 2 và Quận 9 là khu vực riêng**, không gộp vào Thủ Đức.
   - Vì sao: plan yêu cầu bảng 24 quận/huyện kiểu cũ, và tin đăng vẫn ghi "Quận 2".
   - Nếu sai: user tìm "Thủ Đức" sẽ không thấy tin ghi "Quận 2"/"Quận 9". Muốn gộp thì thêm map vào `wholeArea`.
3. **Thêm `haversineKm`, `routeLabel`, `PLACE_NO_DATA`, `AREAS`** (plan không liệt kê). `minutes` tính từ `km` đã làm tròn, đúng với test của plan.
4. **`resolvePlace` bỏ giới từ đầu cụm** (`gần chợ Bến Thành` → khớp). Không bỏ `chỗ`, vì `chợ` cũng fold thành `cho`.
5. **Nhãn quãng đường dùng dấu chấm thập phân** (`4.2 km`), đúng như mẫu "≈ X km (ước tính)" của plan.

## Hạn chế
- "Cần Giờ" fold thành `can gio`, nên câu không dấu kiểu "can gio xem nha" có thể bị nhận là Cần Giờ. Hiếm, chấp nhận.
- Chỉ có quận/huyện TP.HCM. Phường, đường, khu vực tỉnh khác không có trong bảng (vẫn khớp bằng chuỗi fold nếu dữ liệu ghi giống hệt).
- `findAreasInText` không phân biệt "ở X" (khu vực) với "gần X" (mốc). Phân biệt là việc của rule/nlu (§17.1), test của plan cũng mong trả cả "gần quận 1".

## Copy cần chuyển vào `server/src/core/reply/copy.ts`
- `PLACE_NO_DATA = 'chưa có dữ liệu địa điểm này'` (`distance.ts`)
- Mẫu `routeLabel`: `≈ {km} km (ước tính), ~{minutes} phút xe máy` (`distance.ts`)

## Task sau cần biết
- **Task 9** dùng `matchArea(listing.area, brief.areas)` và `estimateRoute(listing, place)`.
- **Task 10/14 (brief, normalizePatch):** lưu `areas` dưới dạng tên chuẩn (`normalizeArea(x) ?? x`), để Brief hiển thị đẹp. `matchArea` vẫn chịu được giá trị chưa chuẩn.
- **Task 14 (rule parse):** dùng `findAreasInText` cho `areas`; cụm sau "gần/tới/đến" thì đưa vào `places_raw` rồi `resolvePlace`. `no_data` thì báo bằng `PLACE_NO_DATA`, không đoán.
- **Khu vực không có trong bảng lẫn dữ liệu** (§17.4): `normalizeArea` trả null → phía gọi báo "không có tin ở khu vực này".
