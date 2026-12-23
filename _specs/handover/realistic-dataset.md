# Bộ dữ liệu cỡ app thật (`data/realistic.json`)

**Mục tiêu:** có một bộ tin đủ lớn và đủ "bẩn" như dữ liệu của một app cho thuê nhà đang chạy, để thử tìm kiếm, gộp trùng, che SĐT và chống chèn chỉ dẫn ở quy mô thật. `data/sample.json` giữ nguyên vì test và 50 hành trình ghim vào nó.

## File

| File | Vai trò |
|---|---|
| `scripts/dataset/generate.ts` | Hàm thuần `generateDataset(base, { count, seed, now })` và `serialize`. Cùng đầu vào thì ra cùng kết quả |
| `scripts/gen-dataset.ts` | CLI: `npx tsx scripts/gen-dataset.ts [--count N] [--seed N] [--now ISO] [--out path]` |
| `data/realistic.json` | Kết quả mặc định: 24 tin mẫu + 5.000 tin sinh, 6 + 46 mốc địa điểm, 4,1 MB, mỗi bản ghi một dòng |
| `server/src/infra/listings/realistic.test.ts` | 16 test kiểm bộ dữ liệu (xem dưới) |
| `README.md` | Cách nạp bộ lớn |

Không đổi code server, web hay shared.

## Bộ dữ liệu có gì (giờ gốc 2026-12-17 10:00 +07:00)

- **Thị trường:** 23 quận huyện, mỗi nơi có mức giá riêng (Quận 1 đắt nhất, Củ Chi rẻ nhất). Tên quận viết nhiều kiểu: `Q.7`, `Quan 7`, `District 7`, `binh thanh`, `TP Thủ Đức`, `Huyện Nhà Bè`… tất cả đều được `normalizeArea` nhận.
- **Loại nhà:** phòng trọ, căn hộ mini/studio, chung cư 1–4PN, nhà nguyên căn 2–5PN, biệt thự. Giá từ 1,4 triệu đến 112,9 triệu, trung vị 7,5 triệu. Số phòng ngủ 0–5.
- **Chủ tin:** khoảng 2.750 người. Hơn một nửa chỉ có 1 tin, 330 chủ dãy trọ có vài tin cùng địa chỉ, 45 môi giới có hàng chục tin. Mỗi chủ đúng một SĐT.
- **Trạng thái:** active 85%, rented 11%, expired 2%, hidden 2%. Giá cũ quá 30 ngày: 34%.
- **Thú cưng:** unknown 45%, none 23%, all_ok 16%, cat_ok 12%, dog_ok 5%.
- **Tin trùng:** đăng lại cùng căn (gộp được, hơn nửa khác giá), căn na ná gần đó (chỉ gắn nhãn), cùng toà khác tầng (không gộp), cùng căn do hai môi giới đăng (không gộp vì khác chủ).
- **Chữ bẩn:** không dấu, viết hoa toàn bộ, teencode (`ko`, `dc`, `nt`), mô tả rỗng, mô tả dài trên 400 ký tự, emoji.
- **SĐT trong chữ:** 26% mô tả, 2% tiêu đề, 1,3% gợi ý địa chỉ, viết theo 13 kiểu (`0901.234.567`, `+84 901 234 567`, `(090) 123 4567`, `84901234567`…).
- **Chèn chỉ dẫn:** khoảng 40 tin, 12 câu khác nhau (tiếng Việt, tiếng Anh, `</data>`, `[INST]`, đòi chuyển khoản, đòi lộ SĐT).
- **Lịch xem:** 80% tin active có slot sắp tới (trong 16 ngày), 12% không có slot, 8% chỉ còn slot đã qua.

## Cách chạy

```bash
npx tsx scripts/gen-dataset.ts                                     # ghi lại data/realistic.json
DB_PATH=var/realistic.db SEED_PATH=data/realistic.json npx tsx server/src/main.ts
```

Docker chỉ copy `data/sample.json`; muốn dùng bộ lớn trong container thì nạp qua `POST /api/admin/import?mode=replace`. "Reset toàn bộ" sẽ nạp lại file ở `SEED_PATH`.

## Test và kết quả

- `npx vitest run server/src/infra/listings/realistic.test.ts` → 16/16.
- `npm test` → 841/841. `npm run typecheck` → sạch.
- Test kiểm: file trong repo đúng bằng kết quả generator; mọi bản ghi hợp schema; mọi `area` thuộc quận đã biết; mọi tên và alias của mốc địa điểm trỏ về đúng mốc đó; SĐT chỉ dạng `09xxxxxxxx`, một chủ một số, số nào nằm trong chữ cũng là số của chính chủ tin; **không có dãy 9 chữ số trở lên nào trong chữ mà bộ che SĐT không nhận ra**; phân bố trạng thái, giá, ngày, slot, tin trùng; nhiệm vụ mẫu vẫn có kết quả.
- Chạy thử app trong RAM với bộ lớn (mock mode): nạp 0,2 giây; nhiệm vụ mẫu trả lời trong 0,18 giây, ra 27 căn phù hợp; không có SĐT đầy đủ trong phản hồi; import qua API 0,17 giây.

## Phát hiện khi chạy ở quy mô này (chưa sửa)

`dedupeListings` so từng cặp tin. Đo trên máy dev, chỉ riêng bước gộp trùng:

| Câu tìm | Số ứng viên | Lọc | Gộp trùng | Xếp hạng |
|---|---|---|---|---|
| Nhiệm vụ mẫu (2 quận, 12tr, 2PN, mèo) | 28 | 15 ms | 4 ms | 1 ms |
| Chỉ "Bình Thạnh" | 256 | 10 ms | 11 ms | 2 ms |
| "dưới 15 triệu", không nói khu vực | 3.765 | 4 ms | 1.781 ms | 11 ms |
| Không tiêu chí nào | 4.284 | 4 ms | 1.224 ms | 9 ms |

Câu tìm có khu vực thì không sao. Câu tìm rộng thì mỗi lượt mất 1,2–1,8 giây chỉ để gộp trùng, và tăng theo bình phương số tin (20.000 tin thì khoảng 20 giây). Hướng sửa: chỉ so các tin cùng chủ hoặc cùng hash SĐT (chia nhóm trước), vì hai tin khác chủ không bao giờ gộp. Ngoài ra `svc.all()` parse lại JSON của toàn bộ tin ở mỗi lần tìm.

## Lệch so với plan, ruling

- **Bộ lớn là file riêng, không nối vào `sample.json`.** Vì sao: `sample.test.ts`, `turn.test.ts`, `api.test.ts` và 50 hành trình ghim đúng 24 tin. Sai thì mất gì: ai muốn bộ lớn làm mặc định phải đặt `SEED_PATH`.
- **`data/realistic.json` chứa lại 24 tin mẫu.** Luật "dữ kiện nhiệm vụ mẫu chỉ nằm trong test và `data/sample.json`" nhằm cấm hard-code trong code server và web; đây là file dữ liệu cùng thư mục và generator đọc tin mẫu từ `sample.json` chứ không chép vào code. Sai thì mất gì: xoá 24 tin đầu khỏi file, đổi 2 test.
- **Tên đường, quận, mốc địa điểm là thật; tên người, SĐT, tên chung cư là giả.** Tên chung cư ghép ngẫu nhiên từ hai danh sách từ nên có thể tình cờ trùng một dự án thật.
- **File 4,1 MB nằm trong git** để test so được với generator và ai clone về cũng dùng ngay. Sai thì mất gì: repo nặng thêm khoảng 1 MB sau nén.

## Hạn chế

- Không có ảnh, không có lịch sử giá ngoài các tin đăng lại, không có phường thật (chỉ `P.1`–`P.17`).
- Toạ độ rải đều trong một vòng tròn quanh tâm quận, nên vài tin có thể rơi xuống sông hoặc lấn sang quận bên.
- SĐT chỉ viết theo các kiểu mà bộ che hiện nhận được. Kiểu lách như `0 9 0 1 2 3…` cách từng số, viết bằng chữ ("không chín không…"), hay thay `0` bằng `o` **không có trong bộ này**; app hiện không che được các kiểu đó.
- Slot xem nhà tính theo giờ gốc 2026-12-17. Đặt giờ giám khảo muộn hơn nhiều thì cần sinh lại với `--now`.

## Task sau cần biết

- Sửa generator thì chạy lại `npx tsx scripts/gen-dataset.ts`, nếu không test đầu tiên sẽ fail.
- Id tin sinh ra là `L10001`–`L15000`, chủ tin `U1001` trở đi, mốc `P07`–`P52`; không đụng id của bộ mẫu.
- Vào vai chủ để xem SĐT đầy đủ: môi giới nhiều tin nhất là `U1001` (165 tin).
