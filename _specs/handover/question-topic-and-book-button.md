# Nhãn chủ đề cho câu hỏi về căn, "làm sao để đặt lịch", nút đặt lịch trên thẻ đơn (24/12/2026)

**Mục tiêu:** ba chỗ user gặp khi test tay sáng 24/12:

1. "xin sđt căn của a Long này đi", "lấy sđt cho t với" ra mẫu chung (số phòng, giá…), không trả lời đúng câu hỏi.
2. "làm sao để đặt lịch với a này" bị model gắn `ask_listing_info`, cũng ra mẫu chung.
3. Thẻ căn có lúc có nút "Đặt lịch xem", có lúc không.

**Nhánh:** `feat/post-deadline` (sau hạn nộp; không commit vào `feat/prototype`, không push).

## Gốc

| Chỗ | Gốc | Sửa ở |
|---|---|---|
| Xin số điện thoại | Model gắn đúng (`ask_listing_info`, đúng căn). Code chỉ nhận ra chủ đề bằng cách dò chữ (thú cưng, 7 tiện nghi); ngoài ra là mẫu chung | Contract + prompt + code |
| "làm sao để đặt lịch" | Model gắn `ask_listing_info` thay vì `book` | Prompt |
| Nút đặt lịch | Web chỉ vẽ nút khi câu trả lời có từ 2 căn | Web |

## Hành vi

| User gõ | Trước | Giờ (khi model gắn đúng nhãn) |
|---|---|---|
| "xin sđt căn của a Long này đi" | "L016 — về "xin sđt…": 2 phòng ngủ, 50 m², …" | "L016: số điện thoại của chủ nhà trên thẻ đã được che để bảo vệ thông tin, chỉ chủ tin thấy số đầy đủ. Bạn nhắn "đặt lịch xem" hoặc "soạn tin cho chủ nhà" để mình chuẩn bị giúp." |
| Chủ tin hỏi số căn của mình | Mẫu chung | "…: số điện thoại liên hệ hiển thị trên thẻ của căn này." |
| "căn đầu nhiêu một tháng" | Mẫu chung (có giá lẫn trong đó) | "L0xx: giá thuê 8,5 triệu/tháng." |
| "cún nhà mình ở được k" | Mẫu chung (code không đọc ra "cún") | "L0xx: cho nuôi mèo." |
| "làm sao để đặt lịch với a này" | Mẫu chung | Luồng đặt lịch: hỏi giờ xem với các khung trống |
| Tìm ra đúng 1 căn | Thẻ không có nút | Thẻ có nút "Đặt lịch xem" |

Số điện thoại không bao giờ nằm trong câu trả lời (câu trả lời được lưu nguyên văn; thẻ thì che lại theo vai mỗi lần hiện).

## File sửa

- `shared/src/contracts/nlu.ts`: `INFO_TOPICS`, `InfoTopic`, `NluOutput.topic` (tuỳ chọn; giá trị lạ thì bỏ, không từ chối cả output).
- `server/src/app/agents/prompts.ts`: `NLU_SYSTEM` thêm `kèm "topic": contact (xin số, liên hệ chủ)|price|pet|other` và `hay hỏi cách đặt lịch` trong mệnh đề `book`.
- `server/src/core/reply/listingInfo.ts`: `listingAnswer(v, question, topic?)`, `listAnswer(vs, question, asked, topic?)`, `hasTopic(q, topic?)`. `copy.ts`: `info_price`, `info_contact_masked`, `info_contact_shown`.
- `server/src/app/orchestrator/turn.ts`: `infoFlow` nhận `topic`; `TOPIC_GOAL` giữ chủ đề qua câu hỏi "căn nào?" (`resume_goals`).
- `web/src/screens/Chat.tsx`: điều kiện vẽ nút.
- `scripts/nlu-eval/grade.ts` (`Want.topic`), `cases.ts`: 107 → 114 câu (4 contact, 1 price, 2 "cách đặt lịch").

## Lệnh test và kết quả (trên `feat/post-deadline`)

| Lệnh | Kết quả |
|---|---|
| `npx vitest run` | 78 file, 1.128 test pass |
| `npm run typecheck` | sạch |
| `MOCK=1 node --import tsx scripts/journeys/run.ts` | 18/50, 0 lỗi cổng loại (không đổi) |
| `REPLAY=.superpowers/journeys-v2 node --import tsx scripts/journeys/run.ts` | 43/50, 0 lỗi cổng loại (không đổi) |
| `npx tsx scripts/estimate-token-log.ts` | nhiệm vụ mẫu: 2 lần gọi, 1033 input / 244 output (nlu 685, budget nút 700) |

Mỗi thay đổi hành vi có test viết trước và đã thấy fail.

## Ruling

1. **Chủ đề do model gắn, code chỉ trả lời.** Vì sao: user yêu cầu nghĩa của câu để model gắn nhãn, không dò cụm từ. Code không kiểm lại nhãn này vì không có dữ kiện nào để kiểm; câu trả lời theo mỗi chủ đề đều lấy từ trường dữ liệu nên luôn đúng dữ liệu. Sai thì mất gì: model gắn nhầm chủ đề thì user nhận câu trả lời đúng nhưng cho câu hỏi khác.
2. **Không có chủ đề `amenity`.** Bản đầu có, rồi bỏ: nhãn "tiện nghi" mà không nói tiện nghi nào thì code không làm gì khác. Tiện nghi vẫn do code đọc từ chữ trong câu (7 tiện nghi trong dữ liệu).
3. **Trần độ dài `NLU_SYSTEM` trong test 650 → 670** (số ký tự / 3,2). Vì sao: hai mệnh đề mới thêm 80 ký tự. Lần gọi nlu của nhiệm vụ mẫu theo ước lượng của dự án là 685, dưới budget nút 700. Sai thì mất gì: còn 15 token dự phòng cho nút nlu ở nhiệm vụ mẫu; thêm mệnh đề nữa sẽ phải cắt chữ chỗ khác.
4. **Nút đặt lịch có trên mọi thẻ**, trừ khi cùng câu trả lời đã có thẻ đặt lịch cho căn đó, hoặc đang hiện một căn và hỏi giờ xem căn đó. Sai thì mất gì: thẻ căn vừa được chọn mà app không hỏi giờ (ví dụ căn hết khung trống) có nút; bấm thì app trả lời như khi gõ "Đặt lịch xem căn Lxxx".

## Hạn chế

- **Hai mệnh đề prompt chưa chạy với model thật.** 7 câu mới trong bộ đo chỉ có ý nghĩa khi chạy `scripts/nlu-eval/run.ts` với key.
- Không có model thì không có `topic`: "xin số" vẫn ra mẫu chung.
- Hỏi số điện thoại của cả danh sách ("xin số mấy căn này") chưa có câu trả lời gộp; app hỏi lại căn nào.
- `feat/listing-cards` (phiên khác, đang làm lại thẻ căn) cũng sửa vùng `web/`; thay đổi ở đây chỉ nằm trong `Chat.tsx` (2 dòng điều kiện) và `Chat.test.tsx`.

## Task sau cần biết

- Thêm chủ đề mới: thêm vào `INFO_TOPICS`, một nhánh trong `listingAnswer`, một cụm trong prompt, và câu đo trong `cases.ts`.
- Cũng lộ ra trong phiên test tay này, **chưa sửa**: "Thêm các căn bên Thủ đức nữa" bị hiểu là đổi khu vực (Bình Thạnh → Thủ Đức) thay vì thêm.
