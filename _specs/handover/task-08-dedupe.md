# Handover — Task 8: Gộp tin trùng

**Trạng thái:** ✅ Xong · **Commit:** `3dde7f7` (dedupe)

## Mục tiêu
Gộp các tin là cùng một căn (khác id, khác câu chữ, khác giá) thành **một tin đại diện**, theo phản hồi của BTC (`02` Câu 1): chỉ tự gộp khi độ tin cậy cao, giống một phần thì chỉ gắn nhãn "có thể trùng", và **không bao giờ gộp nhầm** hai căn khác nhau trong cùng chung cư.

## File
| File | Vai trò |
|---|---|
| `server/src/core/search/dedupe.ts` | `dedupeListings`, `unitTokens`, các hằng ngưỡng |
| `server/src/core/search/dedupe.test.ts` | 21 test (6 test của plan + 15 ca biên) |

Module thuần: không DB, không `fetch`, không `Date.now()`. Chỉ dùng `fold` từ `@gofind/shared/normalize/text`.

## Interface
```ts
export type DedupeGroup = {
  representative_id: string;
  merged_ids: string[];                       // sắp theo id, gồm cả tin đại diện
  price_range?: [number, number];             // chỉ có khi nhóm có ≥ 2 mức giá khác nhau
  price_history: { id: string; price_vnd: number; price_updated_at: string }[]; // cũ → mới
};
export type DedupeResult = { groups: DedupeGroup[]; maybe_dups: [string, string][] };

dedupeListings(ls: Listing[], hashesOf: (id: string) => string[]): DedupeResult
unitTokens(text: string): string[]   // 'Căn A12, tầng 5, lầu 3' → ['căn a12', 'tầng 5', 'tầng 3']
export const MERGE_MAX_M = 30, MERGE_MAX_SIZE = 0.03, MAYBE_MAX_M = 100, MAYBE_MAX_SIZE = 0.1;
```
- `groups` chỉ chứa nhóm có từ 2 tin trở lên, sắp theo `representative_id`. Tin đứng một mình không xuất hiện trong `groups`.
- `maybe_dups`: mỗi cặp đã sắp theo id, danh sách sắp tăng dần, không lặp.

## Quy tắc
| Bước | Quy tắc |
|---|---|
| Cùng chủ | cùng `contact.owner_id`, **hoặc** `hashesOf(a) ∩ hashesOf(b)` khác rỗng (HMAC của SĐT, chỉ dùng nội bộ) |
| Phủ quyết | khác `bedrooms`; **hoặc** định danh căn mâu thuẫn (xem dưới). Bị phủ quyết thì không gộp, cũng không gắn "có thể trùng" |
| Gộp | cùng chủ, khoảng cách haversine **< 30 m**, diện tích lệch **≤ 3%** |
| Có thể trùng | cùng chủ, **< 100 m**, diện tích lệch **≤ 10%** (mà chưa đủ điều kiện gộp) |
| Không chung chủ | không bao giờ gộp hay gắn nhãn, kể cả cùng toạ độ |
| Tin đại diện | `price_updated_at` mới nhất → `posted_at` mới nhất → id nhỏ hơn |

- **Diện tích lệch** = `|a − b| / min(a, b)`, tức lấy căn nhỏ hơn làm mẫu (cách đọc khắt khe hơn).
- **Định danh căn** (`unitTokens`, đọc `title + address_hint + description` sau khi bỏ dấu):
  - `tầng N` từ "tầng N", "lầu N", "floor N".
  - `căn X` từ "căn X", "căn hộ X", "phòng X", "unit X", "apt X". X là mã như `a12`, `b03`, `12a`, `305`. Số đứng trước `pn`, `phòng`, `m2`, `tr`… không tính là mã căn ("căn hộ 2 phòng ngủ", "căn 2PN").
  - `block X` từ "block X", "tòa X", "tháp X", "tower X".
- **Mâu thuẫn** là khi với cùng một loại (tầng, mã căn, block), cả hai tin đều ghi và hai tập giá trị khác nhau. Nếu chỉ một tin ghi tầng thì không có gì mâu thuẫn.
- **Ghép nhóm:** union-find trên các cặp đủ điều kiện gộp, xét cặp gần nhất trước. Hai cụm chỉ được nối khi **không có cặp chéo nào bị phủ quyết**. Cặp mạnh bị chặn vì lý do này được chuyển xuống "có thể trùng", trừ khi hai tin đại diện tương ứng lại bị phủ quyết.
- **`maybe_dups` trỏ vào tin đại diện**, vì đó là tin được hiển thị. Cặp rơi vào cùng một nhóm thì bị bỏ.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/search/dedupe.test.ts` | **21 passed** |
| `npm run typecheck` | sạch |

**Các ca biên ngoài plan:**
- **Không phủ quyết:** cùng tầng ở cả hai tin; chỉ một tin ghi tầng.
- **Có phủ quyết:**
  - cùng tầng nhưng khác mã căn;
  - khác block;
  - chuỗi "tầng 5 ~ (không ghi tầng) ~ tầng 12" không được dồn cả 3 tin vào một nhóm, và cặp tầng 5 / tầng 12 cũng không bị gắn nhãn qua tin đại diện.
- **Chủ:** khác chủ, không chung hash thì không bao giờ gộp. Khác `owner_id` nhưng chung hash SĐT thì gộp.
- **Ngưỡng:** cách 50 m nhưng diện tích ≤ 3% thì chỉ "có thể trùng". Diện tích lệch > 10% hoặc cách > 100 m thì không gì cả.
- **Đầu ra:**
  - cùng giá thì không có `price_range`;
  - `price_history` từ cũ tới mới;
  - hoà `price_updated_at` thì xét `posted_at`;
  - 3 bản sao gộp thành 1 nhóm;
  - `maybe_dups` trỏ vào tin đại diện và không tự ghép với nhóm của chính nó.
- **`unitTokens`:** viết không dấu, "phòng 305", không nhận nhầm "2 phòng ngủ", "2PN", "nhà 3 tầng", bỏ lặp.

## Lệch so với plan (rulings)
1. **Phủ quyết theo từng loại định danh, không so cả tập token.**
   - *Đã quyết:* veto khi cùng một loại (tầng / mã căn / block) mà hai tin ghi khác nhau. Plan viết "cả hai tin đều có `unitTokens` mà hai tập token khác nhau".
   - *Vì sao:* design §7 nói "phủ quyết khi mô tả ghi tầng hoặc mã căn khác nhau", và `02` nói "định danh căn mâu thuẫn". Theo cách so cả tập, "Căn A12" với "Căn A12, tầng 12" sẽ bị chặn dù không mâu thuẫn gì. Mọi test của plan vẫn cho cùng kết quả.
   - *Sai thì mất gì:* nếu dữ liệu chấm có hai căn khác nhau mà một tin chỉ ghi tầng, tin kia chỉ ghi mã căn, hai tin có thể bị gộp. Muốn quay về cách của plan chỉ cần sửa `unitsConflict`.
2. **Union-find có chốt chống gộp nhầm theo chuỗi.**
   - *Đã quyết:* hai cụm chỉ nối khi mọi cặp chéo đều không bị phủ quyết.
   - *Vì sao:* union-find thuần có tính bắc cầu. A (tầng 5) ~ B (không ghi) ~ C (tầng 12) sẽ đưa tầng 5 và tầng 12 vào cùng nhóm, đúng loại gộp nhầm BTC cảnh báo.
   - *Sai thì mất gì:* một căn có 3 bản đăng với định danh lệch nhau sẽ ra 2 tin thay vì 1, kèm nhãn "có thể trùng". Chấp nhận được.
3. **`maybe_dups` dùng id tin đại diện, không dùng id gốc.**
   - *Đã quyết:* như trên.
   - *Vì sao:* nhãn `maybe_dup_of` gắn trên thẻ đang hiển thị, mà tin bị gộp thì không hiển thị.
   - *Sai thì mất gì:* không truy được cặp gốc nào khớp một phần. Nếu cần thì thêm trường mới, không ảnh hưởng các trường hiện có.
4. **Ngưỡng 30 m là khoảng cách, không phải thời gian đăng.** Brief giao việc có nhắc "posted < 30 min apart", nhưng plan, design §18.3 và bảng chấm điểm trong `02` đều ghi **< 30 m toạ độ**. Code theo tài liệu, không xét `posted_at` khi quyết định gộp (`posted_at` chỉ dùng để chọn tin đại diện khi hoà).
5. **Độ giống nhau của title/address_hint** (cột "Hỗ trợ" trong `02`) chưa dùng. Plan không yêu cầu, và chỉ đọc chữ thì dễ gộp nhầm.

## Hạn chế
- So mọi cặp, độ phức tạp O(n²). Ổn với vài trăm tin, chưa hợp với hàng chục nghìn tin.
- `dedupeListings` không lọc `status`. Nếu đưa vào cả tin `rented`, một tin active có thể bị gộp dưới một tin `rented` mới hơn. Bên gọi nên lọc `active` trước (Task 9/16).
- Định danh căn viết lạ ("căn góc", "tầng trệt", "PH-02", "lô B") không nhận ra được, nên không phủ quyết được.
- Toạ độ trùng hẳn nhau nhưng khác chủ và khác SĐT thì coi là hai căn khác nhau, đúng ý đồ thiết kế.

## Task sau cần biết
- **Task 9/16 (search tool):**
  - Gọi `dedupeListings(activeListings, svc.hashesOf)` **sau khi lọc**. Chỉ giữ tin là `representative_id`, hoặc tin không thuộc nhóm nào. Bỏ các id còn lại trong `merged_ids`.
- **Task 6/9 (`toView`):**
  - `labels.merged = { count: merged_ids.length, merged_ids, price_range }`.
  - `labels.maybe_dup_of` lấy từ `maybe_dups`: với mỗi cặp `[a, b]` thì a nhận b và b nhận a.
  - Giá hiển thị là giá của tin đại diện, tức bản có `price_updated_at` mới nhất.
  - `price_history` không có trong `ListingView`. Muốn hiện lịch sử giá thì phải thêm trường vào contract (chưa đổi).
- **Shortlist top 3** phải lấy sau khi gộp, để 3 căn là 3 căn khác nhau (yêu cầu của BTC).
