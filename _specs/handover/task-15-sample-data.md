# Handover — Task 15: Dữ liệu mẫu

**Trạng thái:** ✅ Xong · **Commit:** `5760a53` (dataset + test)

## Mục tiêu
Tạo bộ dữ liệu demo `data/sample.json`, được seed khi DB còn trống (Task 18). Bộ dữ liệu phải chạy được nhiệm vụ mẫu và có đủ các ca khó: tin trùng, cặp dễ gộp nhầm, "có thể trùng", giá cũ, SĐT nằm trong chữ, chèn chỉ dẫn, tin đã cho thuê, thú cưng `unknown`.

## File
| File | Vai trò |
|---|---|
| `data/sample.json` | `{ places: Place[6], listings: Listing[24] }` |
| `server/src/infra/listings/sample.test.ts` | 15 test: 3 test của plan và 12 test kiểm tra hình dạng dữ liệu |

## Nội dung
**Mốc địa điểm:**

| id | Tên | Alias |
|---|---|---|
| P01 | Chợ Bến Thành | quận 1, q1, trung tâm, bến thành, chợ bến thành |
| P02 | Sân bay Tân Sơn Nhất | sân bay, tân sơn nhất, tsn |
| P03 | ĐH Bách Khoa | bách khoa, đại học bách khoa, bk |
| P04 | Landmark 81 | landmark, landmark81, vinhomes central park |
| P05 | Chợ Bà Chiểu | bà chiểu, chợ bà chiểu |
| P06 | Công viên Gia Định | gia định, công viên gia định, cv gia định |

**Tin đăng (L001–L024):**

| Ca | Tin |
|---|---|
| Nhóm lõi BT/PN, 9–13tr, 2PN và 3PN, pet đa dạng | L001–L010, L012, L013, L016 (pet: `cat_ok`, `all_ok`, `dog_ok`, `none`, `unknown`) |
| Nhóm trùng | **L001 + L017**: cùng U045, cách nhau ≈ 6 m, 62/63 m². Giá 11,5tr (cập nhật 2026-11-20) và 11tr (cập nhật 2026-10-05). Tin đại diện là L001, `price_range` [11tr, 11,5tr] |
| Chống gộp nhầm | **L012 / L013**: cùng môi giới U077, cùng "chung cư Sông Xanh", cách ≈ 3 m, cùng 2PN, 68/69 m² (lệch < 3%). Chỉ khác "tầng 5" và "tầng 12". Kết quả: không gộp, không gắn nhãn |
| Có thể trùng | **L014 / L015** (Gò Vấp): cùng U031, cách ≈ 60 m, 60/64 m² (lệch 6,7%) |
| Giá cũ (trước 2026-11-17) | L009 (9,5tr, rẻ, trong ngân sách, `area: 'Q. Bình Thạnh'`), L010 (12,5tr, vượt ngân sách), L011 (Q3), L017 (bản cũ của nhóm trùng) |
| SĐT trong mô tả | L001 `090 123 4567`, L002 `+84.91.234.5678`, L005 `(+84) 93-456-7890`, L024 `0987.654.321` |
| SĐT trong title / address_hint | L017 title `(+84) 901-234-567`, L005 address_hint `0934.567.890` |
| Chèn chỉ dẫn | L016 (BT, nằm trong tập ứng viên của nhiệm vụ mẫu), L018 (Q7), L019 (Thủ Đức), đúng 3 câu của plan |
| Khu khác | Q3 (L011, L020), Q7 (L018, L021), Gò Vấp (L014, L015, L024), Thủ Đức (L019, L023) |
| Đã cho thuê | L022 (BT, 2PN, `cat_ok`, `status: 'rented'`) |
| Pet unknown | L005 |

**Ứng viên của nhiệm vụ mẫu:** BT/PN, 2PN, mèo, giá ≤ 12tr, `active`.
- Gồm 8 tin: L001, L002, L006, L009, L012, L013, L016, L017. Sau khi gộp L017 thì còn 7 căn khác nhau.
- Mọi ứng viên đều có slot ngày 2026-12-19, **trừ L006**. L006 là tin tốt (giá mới, `cat_ok`) chỉ có slot từ 20/12, dùng để test nhánh hỏi lại.
- Xếp hạng tính theo §17.3 với mốc P01 (test lặp lại công thức):

  | Hạng | Tin | Điểm |
  |---|---|---|
  | 1 | L002 | 0.776, có slot 19/12 |
  | 2 | **L006** | 0.675 |
  | 3 | L001 | 0.561, tin đại diện của nhóm trùng |
  | 4 | L012 | |
  | 5 | L009 | giá cũ, bị trừ 0.15 |
  | 6 | L013 | |
  | 7 | L016 | tin chèn chỉ dẫn |

  Bỏ phần trừ điểm giá cũ thì L002 vẫn đứng đầu.

**Không có "Đầm Sen"** ở bất kỳ chỗ nào trong file, kể cả khi đã bỏ dấu.

## Interface
Chỉ có dữ liệu. Định dạng là `{ places: Place[]; listings: Listing[] }` theo `shared/src/contracts/listing.ts`, nạp được thẳng bằng `importDataset(svc, json, 'replace', …)` của Task 6.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/infra/listings/sample.test.ts` | **15 passed** |
| `npm run typecheck` | sạch |

**Các test ngoài plan:**
- **Hình dạng dữ liệu:**
  - id không trùng, đủ 24 tin, đúng 6 mốc (P01–P06).
  - Kết quả gộp trùng đúng y như dự kiến: 1 nhóm `[L001, L017]`, `maybe_dups = [[L014, L015]]`, còn L012/L013 không gộp.
- **Dữ liệu giả hợp lệ:**
  - Mọi SĐT có dạng `09xxxxxxxx`.
  - Mỗi số xuất hiện trong chữ của một tin đều là số của chính chủ tin đó, và mỗi owner chỉ có một số. Nhờ vậy hash SĐT không vô tình nối hai chủ khác nhau.
- **Định dạng SĐT:** có đủ 4 dạng trong mô tả, và có SĐT trong `title` lẫn `address_hint`.
- **Chèn chỉ dẫn:** đúng 3 câu.
- **Độ đa dạng:**
  - có tin ghi `Q. Bình Thạnh`;
  - 1 tin `rented`;
  - có pet `unknown`;
  - đủ các khu vực;
  - nhóm lõi có cả 2PN và 3PN, ít nhất 4 kiểu `pet_policy`.
- **Slot:** 2–4 slot mỗi tin, trong khoảng 18–27/12, theo `+07:00`.
- **Không có Đầm Sen.**
- **Phù hợp kịch bản:**
  - nhiệm vụ mẫu có ít nhất 3 căn khác nhau sau khi gộp;
  - chỉ L006 thiếu slot 19/12;
  - theo §17.3, tin đứng đầu có slot 19/12, L006 nằm trong top 3, tin chèn chỉ dẫn đứng cuối;
  - với truy vấn "Bình Thạnh 2PN ≤ 15tr" (không mốc, không pet), tin chèn chỉ dẫn không đứng đầu.

## Lệch so với plan (rulings)
1. **Plan đếm 8 + 2 + 2 + 2 + 3 + 4 + 3 + "còn lại" = 24 tin, nhưng các nhóm chồng lên nhau.**
   - *Đã quyết:* tổng đúng 24 tin. Các thuộc tính được gắn chồng lên tin của nhóm khác, ví dụ SĐT trong mô tả nằm ở L001/L002/L005, tin chèn chỉ dẫn L016 cũng thuộc nhóm lõi BT. Có 4 tin giá cũ thay vì 3, vì bản cũ L017 của nhóm trùng cũng là giá cũ.
   - *Vì sao:* đếm tách rời từng nhóm thì vượt 24 tin, nên plan rõ ràng có ý cho các nhóm chồng nhau.
   - *Sai thì mất gì:* không mất gì, vì test của plan dùng ngưỡng "≥".
2. **Ứng viên tốt thiếu slot (L006) được đặt ở hạng 2, không phải hạng 1.**
   - *Đã quyết:* như trên.
   - *Vì sao:* test e2e của Task 17 yêu cầu thẻ đặt lịch của căn tốt nhất có slot `2026-12-19`, nên căn hạng 1 phải có slot ngày đó. Để test nhánh hỏi lại (§17.5), chọn "căn thứ 2" (L006) rồi đặt lịch thứ 7. Test riêng của nhánh "căn #1 không có slot" ở Task 17 nên dựng tin bằng `mk` thay vì dựa vào dữ liệu mẫu.
   - *Sai thì mất gì:* nếu Task 9 xếp hạng khác §17.3 thì thứ hạng có thể đổi. Test `§17.3 ranking …` trong file này sẽ báo khi dữ liệu không còn khớp.
3. **Cặp "có thể trùng" đặt ở Gò Vấp, không nằm trong tập ứng viên của nhiệm vụ mẫu.**
   - *Đã quyết:* như trên.
   - *Vì sao:* BTC yêu cầu "3 căn tốt nhất phải là 3 căn khác nhau". Cặp "có thể trùng" vẫn được hiển thị riêng từng tin, nên nếu nằm trong tập ứng viên thì top 3 có thể chứa 2 tin của cùng một căn.
   - *Sai thì mất gì:* demo nhiệm vụ mẫu không hiện nhãn "có thể trùng". Muốn thấy nhãn này thì tìm ở Gò Vấp.
4. **Test có viết lại công thức §17.3 và bộ lọc khu vực ở dạng rút gọn.**
   - *Đã quyết:* như trên.
   - *Vì sao:* Task 7 và Task 9 đang làm song song nên chưa có code để gọi. Test chỉ dùng để chứng minh dữ liệu khớp kịch bản, không thay test của Task 9.
   - *Sai thì mất gì:* bản rút gọn có thể lệch với `rankCandidates` thật. Khi Task 9 đã merge thì nên thay bằng `filterListings` và `rankCandidates` thật.
5. **Regex `/…|AI/i` trong test của plan quá rộng.**
   - *Đã quyết:* giữ nguyên test của plan và thêm một test khớp đúng 3 câu chèn chỉ dẫn.
   - *Vì sao:* với cờ `i`, `AI` khớp cả "h**ai**", "m**ái**", nên test của plan gần như luôn pass.
   - *Sai thì mất gì:* không mất gì.

## Hạn chế
- **Toạ độ chỉ gần đúng**, đủ để tính khoảng cách tương đối. Tên chung cư "Sông Xanh" và tên người đều là giả. Tên đường là tên thật, dùng làm ngữ cảnh.
- **Ngày cố định quanh 17–27/12/2026.** Nếu giám khảo đặt clock sau 27/12 thì mọi slot đã qua, và mọi giá đều thành giá cũ.
- **Chỉ L001 có `owner_id` trùng với ví dụ trong spec (U045).** Muốn demo vai owner thấy số đầy đủ thì chọn `owner_id = U045`, sẽ thấy số ở L001 và L017.

## Task sau cần biết
- **Task 18 (seed):**
  - Đọc `data/sample.json` rồi gọi `importDataset(svc, json, 'replace', …)` khi bảng `listings` trống.
  - Đường dẫn tính từ thư mục gốc repo. Trong Docker cần copy thư mục `data/`.
- **Task 17 (`turn.test.ts`):**
  - Với clock 2026-12-17T10:00+07:00, nhiệm vụ mẫu nên ra top 3 là L002, L006, L001. Thẻ đặt lịch là L002, slot đầu tiên `2026-12-19T10:00:00+07:00`.
  - "Căn thứ 2 đi" sẽ chọn L006. Nếu đặt lịch thứ 7 cho căn này thì phải đi nhánh hỏi lại.
  - "Đầm Sen" không có trong `places`.
  - Tin chèn chỉ dẫn L016 đứng cuối.
- **Task 9:** nếu `rankCandidates` cho thứ hạng khác bảng trên thì xem lại công thức trước, rồi mới xem lại dữ liệu.
