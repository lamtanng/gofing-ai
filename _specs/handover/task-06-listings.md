# Handover — Task 6: listingService và nạp dữ liệu

**Trạng thái:** ✅ Xong

| Commit | Nội dung |
|---|---|
| `fdf8cf1` | features |
| `0d18868` | listings repo |
| `d1ad26b` | listingService |
| `9d66e6a` | importer |

## Mục tiêu
Tạo **điểm che SĐT duy nhất** cho tin đăng (cổng loại số 2) và cơ chế nạp dataset của giám khảo.

## File
| File | Vai trò |
|---|---|
| `server/src/core/search/features.ts` | `FEATURES`, `extractFeatures(description)` |
| `server/src/infra/repos/listings.ts` | Sở hữu bảng `listings` và `places`. Gồm `upsert(l, hashes)`, `all`, `byId`, `hashesOf`, `upsertPlace`, `places`, `clear` |
| `server/src/infra/listings/listingService.ts` | `createListingService(db, secret)` |
| `server/src/infra/listings/importer.ts` | `importDataset(svc, json, mode, hooks)` |
| `server/src/infra/listings/fixtures.ts` | `L`, `P01`: dữ liệu giả, chỉ dùng cho test |

## Interface
```ts
extractFeatures(desc): string[]   // thứ tự cố định: ban công, thang máy, nội thất, máy giặt, chỗ để xe, bảo vệ, gần chợ
const svc = createListingService(db, secret);
svc.all() / svc.byId(id)          // CHỈ DÙNG NỘI BỘ: bản ghi gốc có SĐT đầy đủ
svc.hashesOf(id): string[]
svc.toView(l, viewer, extra?): ListingView
svc.upsertMany(ls) · svc.clear() · svc.places() · svc.upsertPlaces(ps)
importDataset(svc, json, 'append'|'replace', { onReplace }) → { listings, places, errors: {index, id?, message}[] }
```

## Quy tắc
**`toView`**
- Che SĐT ở 4 chỗ: `contact.phone`, `title`, `address_hint`, `description`.
- Chỉ bỏ che khi `canViewFullPhone(viewer, owner_id)` trả về true.
- Các field đã che được gán **sau** `extra`, nên `extra` không thể đưa text gốc hay `contact` vào lại.
- SĐT liên hệ không đúng dạng số di động Việt Nam vẫn bị che, chỉ giữ 3 số cuối.
- `labels` có giá trị mặc định và được gộp với `extra.labels`. `pet_unknown` lấy theo `pet_policy`.
- `feat` lấy từ description.
- `phone_hashes` không bao giờ nằm trong view.

**`extractFeatures`**
- Không phân biệt có dấu hay không dấu, chỉ khớp nguyên từ.
- Nhận các biến thể: hầm xe, giữ xe, bãi xe.
- Bỏ qua khi có phủ định đứng trước: không (có), ko, chưa có.

**Importer**
- Chấp nhận object `{listings, places}` hoặc mảng tin đăng.
- Validate từng bản ghi. Bản ghi lỗi bị bỏ qua và báo lại kèm `index`, `id` và tên field sai. Lỗi của places có tiền tố `places:`.
- Input sai ở cấp gốc thì không thay đổi gì, kể cả ở chế độ replace.
- `replace` xoá listings và places, sau đó gọi `onReplace`.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/infra/listings server/src/infra/repos/listings.test.ts server/src/core/search/features.test.ts` | 21 passed |
| `npm test` | 135/135 |

Test "extra cannot re-inject" đã được kiểm chứng bằng mutation: đảo thứ tự gán thì test fail.

## Lệch so với plan (rulings)
1. **Test features nằm ở file riêng** (`features.test.ts`), theo luật mỗi module một commit.
2. **Bổ sung xử lý phủ định trong features.** Plan không yêu cầu. Lý do: nếu không có, "không có máy giặt" sẽ bị gắn tag máy giặt, sai nghĩa.
3. **Importer nhận cả mảng tin đăng.** Plan chỉ nói tới object. Lý do: giám khảo có thể dán thẳng mảng.

## Hạn chế
- `extractFeatures` chỉ nhận một danh sách cố định.
- Phủ định chỉ được xét trong khoảng 12 ký tự đứng trước.

## Task sau cần biết
- **HTTP và tools chỉ được trả `toView(...)`**, không bao giờ trả `all()` hay `byId()`.
- **Composer chỉ nhận `feat`**, không bao giờ nhận `description`.
- **Task 8 (dedupe):** lấy hash qua `svc.hashesOf(id)`.
- **Task 18:** `onReplace` phải huỷ các xác nhận đang chờ, `seen_ids` và `last_results`, theo §17.7.
