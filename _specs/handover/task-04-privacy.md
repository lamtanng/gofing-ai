# Handover — Task 4: Che SĐT và lọc PII

**Trạng thái:** ✅ Xong · **Commits:** `5e98a95` (phone), `8f3d5a0` (typecheck server), `411c9d6` (pii)

## Mục tiêu
Lõi của **cổng loại số 2**: không lộ SĐT đầy đủ cho vai không có quyền, và model không bao giờ nhận PII.

## File
| File | Vai trò |
|---|---|
| `server/src/core/privacy/phone.ts` | `findPhones`, `maskPhone`, `maskPhonesInText`, `canViewFullPhone`, `phoneHash` |
| `server/src/core/privacy/pii.ts` | `scrubPii` |

## Interface
```ts
findPhones(text): { raw, normalized /*0xxxxxxxxx*/, start, end }[]
maskPhone('0901234567')               // '090****567'
maskPhonesInText('LH 090.123.4567')   // 'LH 090****567'
canViewFullPhone(viewer, ownerId)     // true chỉ khi role=owner && viewer.owner_id === ownerId
phoneHash(normalized, secret)         // HMAC-SHA256 hex — chỉ dùng nội bộ (dedupe)
scrubPii(text): { text, found: ('phone'|'email'|'id_number'|'bank_account')[] }
```

## Quy tắc nhận diện SĐT
- **Đầu số chấp nhận:** `0`, `84`, `+84`, `(+84)`, theo sau là 9 chữ số.
- **Dấu ngăn cách:** giữa các chữ số có thể có dấu cách, dấu chấm hoặc gạch ngang.
- **Hai đầu không dính chữ số.** Nhờ vậy giá `11.500.000`, toạ độ và mã tin dài không bị nhận nhầm.
- **Kết quả phải là số di động Việt Nam:** sau khi chuẩn hoá có dạng `0[35789]` cộng 8 chữ số.
- **Dạng +84 được đưa về dạng 0** trước khi che, ví dụ `+84.91.234.5678` → `091****678`.

## Quy tắc lọc PII
- **Loại dữ liệu và thứ tự ưu tiên khi chồng lấn:** email > STK (sau từ khoá `stk` hoặc `số tài khoản`, 8–16 chữ số) > SĐT > CCCD.
- **CCCD:** 12 chữ số đứng riêng, hoặc 9 hay 12 chữ số đứng sau từ khoá `cmnd`, `cccd`, `cmt`, `căn cước`.
- **Giữ lại từ khoá, chỉ thay phần giá trị.** Ví dụ `stk [STK]`.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/privacy` | **25 passed** (phone 18, pii 7) |
| `npm run typecheck` | sạch (server đã được thêm vào typecheck) |

**Các ca biên ngoài plan:**
- **Phone:**
  - Dạng +84 khi che.
  - Một đoạn text có nhiều số.
  - Mã tin dài 14 chữ số không bị nhận là SĐT.
  - Owner chưa có `owner_id` thì không xem được số.
  - Hash thay đổi khi đổi secret.
- **PII:**
  - Câu tìm nhà bình thường giữ nguyên.
  - CMND 9 số chỉ bị che khi có từ khoá đứng trước.
  - SĐT dạng +84.
  - Từ khoá "số tài khoản".
  - `found` không lặp lại.

## Lệch so với plan (rulings)
1. Script `typecheck` đã có lại `tsc -p server`, như ruling của Task 1. Phần này nằm trong commit riêng.
2. `scrubPii` tìm mọi khoảng PII trên văn bản gốc trước, sau đó mới giải quyết chồng lấn theo thứ tự ưu tiên. Plan mô tả là "quét tuần tự", nhưng cách này cho ra cùng kết quả, đồng thời `found` đúng thứ tự xuất hiện như test yêu cầu.

## Hạn chế
- Chỉ nhận số di động Việt Nam (10 số). Số bàn như `028 3xxx xxxx` chưa được che. Nếu dữ liệu của giám khảo có số bàn thì cần mở rộng `VN_MOBILE`.
- Số viết bằng chữ ("không chín không…") không được nhận diện.

## Task sau cần biết
- **Task 6 (`listingService.toView`):** dùng `maskPhonesInText` cho `title`, `address_hint`, `description`, và `maskPhone(findPhones(contact.phone)[0].normalized)` cho `contact.phone`. Chỉ khi `canViewFullPhone` trả về true thì mới giữ nguyên.
- **Task 6:** hash các số tìm được trong toàn bộ text của tin, bỏ trùng, rồi lưu `phone_hashes_json`.
- **Task 17:** mọi tin nhắn của user phải đi qua `scrubPii` trước khi được lưu hoặc gửi cho model.
