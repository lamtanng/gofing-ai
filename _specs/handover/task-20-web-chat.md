# Handover — Task 20: Màn hình Chat

**Trạng thái:** ✅ Xong (kiểm thử tay với server thật **chưa làm** vì Task 18 chưa có)

## Mục tiêu
Hiển thị mọi `AssistantBlock`, nút trả lời nhanh, và thẻ xác nhận sửa được. Hành động cam kết chỉ chạy qua nút Xác nhận với `id` + `token`.

## File
| File | Vai trò |
|---|---|
| `web/src/screens/Chat.tsx` | hội thoại, gửi tin/quick reply, giữ bản mới nhất của thẻ |
| `web/src/components/ListingCard.tsx`, `Comparison.tsx`, `QuickReplies.tsx`, `ConfirmationCard.tsx` | hiển thị |
| `web/src/copy.ts` | nhãn tin đăng, nguyên văn giống `server/src/core/reply/copy.ts` |
| `web/src/test/fixtures.ts` | tin và thẻ giả cho test |
| `web/src/App.tsx` | gắn Chat |

## Endpoint UI gọi (Task 18 phải khớp)
| Endpoint | Request | Response |
|---|---|---|
| `POST /api/chat` | `ChatRequest`: `{ text }` hoặc `{ quick_reply: { question_id, value } }` | `ChatResponse` |
| `POST /api/confirmations/:id/edit` | `{ slot?, note?, text? }` (chỉ field đã đổi), **hoặc `{}`** | `ConfirmationCard` (chính thẻ, token mới) |
| `POST /api/confirmations/:id/execute` | `{ token }` | 200 `{ ok:true, result }`; lỗi 409/403 `{ ok:false, reason: ExecuteFailure }` |
| `GET /api/session` | — | `messages[]` để dựng lại hội thoại khi tải trang |

**Bắt buộc cho server:**
- `edit` phải chấp nhận body `{}` (`actionGate.edit(id, {})` đã cấp token mới). UI dùng nó để "Tải lại thẻ" và để lấy bản mới của thẻ tin nhắn sau khi đổi giờ đặt lịch. Zod ở route không được từ chối object rỗng.
- `GET /api/session` phải che SĐT trong `blocks` theo vai **hiện tại** (không trả nguyên `blocks_json` đã lưu khi đang là owner).

## Test
| Lệnh | Kết quả |
|---|---|
| `npm test` | 22 file, 172 test pass |
| `npm run typecheck` | sạch |
| `npm run build -w web` | thành công |

## Lệch so với plan (rulings)
1. **Nhãn đặt ở `web/src/copy.ts`** (chép nguyên văn), vì web không import được code server. Sai thì hai nơi có thể lệch chữ.
2. **Nút "Bỏ qua" chỉ ẩn thẻ ở trình duyệt.** Design §13 có nút Huỷ nhưng API §12 không có endpoint huỷ. Thẻ vẫn pending ở server và hết hạn sau 10 phút. Muốn huỷ thật thì thêm `POST /api/confirmations/:id/cancel`.
3. **Đang có sửa đổi chưa lưu thì khoá nút Xác nhận,** để người dùng không xác nhận nhầm tham số cũ.
4. **Đổi giờ trên thẻ đặt lịch:** UI gọi thêm `edit {}` cho thẻ liên kết. Đang gõ dở trong thẻ tin nhắn thì phần chưa lưu bị thay bằng bản server.
5. **Đổi vai / Phiên mới / Reset / Nạp `replace`:** xoá hội thoại đang hiển thị và không nạp lại từ session. Lý do: hội thoại cũ có thể chứa số đầy đủ của vai owner.
6. **Mỗi lượt chỉ hiện câu hỏi đầu tiên;** chỉ câu ở lượt cuối bấm được.
7. **Nút "Sửa" trên giả định** chuyển sang tab Brief.

## Hạn chế
- Thẻ khôi phục từ lịch sử session có thể đã cũ; bấm Xác nhận sẽ nhận lý do từ server và nút "Tải lại thẻ".
- Kiểm thử tay theo plan (nhiệm vụ mẫu, đổi slot, xác nhận hai thẻ) cần làm sau khi merge Task 18.

## Task sau cần biết
- `Chat` luôn được mount; `App` đổi `key` để xoá hội thoại.
