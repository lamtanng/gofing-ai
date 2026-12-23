# Sửa các lỗi lộ ra khi chạy 50 hành trình với model thật (24/12/2026)

**Mục tiêu:** chạy lại 50 hành trình với model thật, tìm gốc từng lỗi và sửa. Nguyên tắc user đặt: hạn chế so cụm từ bằng code; nghĩa của câu để model gắn nhãn, code tra và kiểm dữ kiện có sẵn.

**Nhánh:** làm sau hạn nộp, nên commit trên `feat/post-deadline` (tách từ `feat/prototype` tại `73f3ae6`). Không commit vào `feat/prototype`, không push.

## Kết quả đo

| Lần chạy | Hành trình đạt | Ghi chú |
|---|---|---|
| Model thật `easylang`, chiều 23/12 | 9–10/50 | Trước các đợt sửa tối 23/12 |
| Model thật `easylang`, 23:51–00:04 đêm 23/12 | **31/50** | 184 lượt, 172 lần gọi, 0 lỗi gọi, 0 lỗi cổng loại, 38 kỳ vọng trượt. Kết quả ở `.superpowers/journeys-v2` |
| Phát lại đúng các câu model đã trả, code sau khi sửa | **43/50** | 0 lỗi cổng loại, 16 kỳ vọng trượt |
| Không có model (`MOCK=1`) | 18/50 | Bằng mức trước khi sửa, 0 lỗi cổng loại |

Phát lại chỉ chứng minh được thay đổi ở code. Bốn mệnh đề prompt mới **chưa đo với model thật**.

## Gốc từng lỗi và cách sửa

| Hành trình | Câu | Gốc | Sửa ở | Kiểm chứng |
|---|---|---|---|---|
| C06 | "tìm lại lần nữa" | Model chép lại tiêu chí trong Brief thành tiêu chí mới | Code: tiêu chí mà chữ không có trong tin nhắn thì bỏ | Phát lại đạt |
| D06 | tiêu chí mới + "đặt lịch xem căn L012" | Không có goal `search` nên chỉ hiện danh sách, không có thẻ | Code: tìm trước, thẻ cho căn được nêu mã | Phát lại đạt |
| E03 [3] | "đặc lịch căng 1" | Model trích "căn 1", code bỏ vì chữ không khớp tin nhắn | Code: lệch một ký tự vẫn tính là có trong tin | Phát lại: căn được nhận |
| B07 | "đặt lịch căn 1…" khi app đang hiện menu việc | Model tick một mục menu (`answer`) dù câu tự nêu việc | Code: câu tự nêu việc, căn hay tiêu chí thì không phải chọn menu | Phát lại đạt |
| B07 | "căn nào gần nhất?" | Goal `list` thay mất goal của nhãn `compare` | Code: `list` chỉ nói phạm vi, việc vẫn theo nhãn | Phát lại đạt |
| B01 | "thứ 7" khi app hỏi giờ xem | Model gắn `ask_slots` (câu hỏi), app hỏi lại | Code: tin chỉ có một ngày, ngày đó có đúng một khung đang mời thì lấy khung đó | Phát lại đạt |
| B02 | "cho em xem nhà thứ 7 nha" | Model đọc "nhà thứ 7" thành căn thứ bảy | Code: chữ mà code đọc là ngày xem thì không phải vị trí căn | Phát lại đạt |
| B02, B05 | "gần chợ không" | Nhãn `ask_distance` → "chưa có dữ liệu địa điểm chợ" | Code: "gần chợ" là tiện ích của căn, trả lời từ dữ liệu căn | Phát lại đạt |
| B06, F02 | "có hồ bơi không", "xin số điện thoại đầy đủ" | Trả lời bằng mô tả chung, không nhắc câu hỏi | Code: câu trả lời nêu lại câu hỏi rồi mới nêu điều tin đăng ghi | Phát lại đạt |
| E06 [2] | "hai phòng nghen con" | Model gắn `smalltalk`, không tiêu chí | Code: model gắn `smalltalk`/`unknown` mà code đọc được tiêu chí thì dùng tiêu chí | Phát lại đạt bước này |
| D02 | "mấy căn hôm trước còn không" | Model gắn `ask_status`, app chỉ nói "chưa có lịch" | Code: chưa có gì để báo thì hiện kèm các căn còn khớp | Phát lại đạt |
| D05 | "bạn còn nhớ mình cần gì không" | Model gắn `smalltalk` | Code: giới thiệu kèm tiêu chí đang nhớ | Phát lại đạt |
| E02, E03 [1] | "bthạnh or pn", "phú nhận" | Model gắn đúng là khu vực nhưng không đổi ra quận | Code: `guessAreas` tra bảng quận (lệch một chữ với tên dài, viết liền, viết tắt), không chọn giữa hai quận | Phát lại: E02 đạt, E03 nhận Phú Nhuận |
| G04 | "hủy lịch đó giúp mình" | Không có nhãn huỷ; model tự đặt goal `cancel_booking` dưới `edit_brief` | Nhãn mới `cancel` + code trả lời | Phát lại đạt (qua goal model tự đặt) |
| E05, E06 [3] | "thứ 7 qua xem được không" | Model gắn `ask_slots`: app liệt kê khung, không ra thẻ | Prompt: muốn tới xem, kể cả hỏi "được không", là `book` | **Chưa đo** |
| D03 | "vậy cho xem lại danh sách cũ" | Model gắn `new_listings` | Prompt: `new_listings` chỉ khi hỏi căn mới | **Chưa đo** |
| B03 | "có nuôi mèo nữa" | Model gắn hỏi thông tin căn | Prompt: câu kể về người thuê là tiêu chí | **Chưa đo** |
| C03 | "thôi giữ như cũ" | Nút "Dùng lại …" chỉ bấm được, model không thấy | Code + dữ liệu gửi model: nút này là một lựa chọn model chọn được | Test với model giả; **chưa đo** với model thật |
| E03 [1] | "dứi 11 chiệu" | Model không đọc ra ngân sách | Chưa sửa: code cũng không đọc được "chiệu" | Còn lỗi |
| E08 | "12" khi app hỏi số phòng ngủ | Kịch bản giả định app hỏi ngân sách trước | Kịch bản: trả lời theo thứ tự app hỏi. Code: số trần khi app đang hỏi ngân sách là số triệu | `MOCK=1`: ngân sách 12 triệu được nhận |

Hai việc đã ghi chú từ phiên test tay tối 23/12 cũng được sửa:

- **"căn này cách q1 bn km" đo cả 5 căn:** model đọc đúng (`by: current`), code giờ chỉ đo căn đang mở.
- **"Mình tìm được 8 căn" mà hiện 5 thẻ:** câu trả lời thêm "Đây là 5 căn xếp hạng cao nhất." Nút "Xem các căn còn lại" chưa làm (user chưa chốt).

## Thay đổi

- **Contract** `shared/src/contracts/nlu.ts`: thêm intent `cancel` (15 nhãn).
- **Prompt** `server/src/app/agents/prompts.ts`: `cancel` trong danh sách nhãn và 4 mệnh đề (xem bảng). `NLU_SYSTEM` 518 → 584 token ước lượng.
- **`server/src/core/nlu/reconcile.ts`:** bỏ tiêu chí model ghi mà tin nhắn không nói; chấp nhận lệch một ký tự; ngày xem không phải vị trí căn; `smalltalk`/`unknown` + tiêu chí code đọc được → `refine`; `ctx.asked` (tiêu chí câu hỏi đang mở) để đọc số trần thành số triệu.
- **`server/src/core/geo/area.ts`:** `guessAreas(text)`, `oneLetterApart(a, b)` (chuyển từ reconcile sang).
- **`server/src/core/nlu/normalizePatch.ts`:** cụm khu vực không có tên quận đúng thì thử `guessAreas` trước danh sách của model; kết quả là giá trị suy ra (`guessed`).
- **`server/src/core/reply/listingInfo.ts`:** `partOfAmenity(question, words)`; câu trả lời chung nêu lại câu hỏi. **`copy.ts`:** `cancel_*`, `status_nothing`, `info_about`, `result_top`.
- **`server/src/app/orchestrator/turn.ts`:** `cancelFlow`; nút "Dùng lại …" gửi cho model và áp dụng như bấm; các nhánh ở bảng trên.
- **Công cụ đo** `scripts/journeys/replay.ts`, `run.ts`: `REPLAY=<thư mục>` phát lại câu model đã trả (không cần key); lần chạy thật ghi thêm `<id>.calls.json`; transcript in thêm dòng "⇒ code dùng" (cách đọc sau khi code kiểm). `scripts/nlu-eval/cases.ts`: 98 → 107 câu.

## Lệnh test và kết quả (trên `feat/post-deadline`)

| Lệnh | Kết quả |
|---|---|
| `npx vitest run` | 78 file, 1.117 test pass |
| `npm run typecheck` | sạch |
| `MOCK=1 node --import tsx scripts/journeys/run.ts` | 18/50, 0 lỗi cổng loại |
| `REPLAY=.superpowers/journeys-v2 node --import tsx scripts/journeys/run.ts` | 43/50, 0 lỗi cổng loại |

Mỗi thay đổi hành vi có test viết trước và đã thấy fail.

## Ruling (lệch so với trước)

1. **Tiêu chí model ghi mà chữ không có trong tin nhắn thì bỏ.** Vì sao: qua 3 lần chạy thật, 8 mục bị bỏ đều là chép lại Brief hoặc chữ giữ chỗ. Sai thì mất gì: con số model tự suy từ câu mơ hồ ("đắt quá" → 10 triệu) cũng bị bỏ; test cũ cho trường hợp này đã đổi.
2. **Câu hỏi khung giờ vẫn không tự tạo thẻ, trừ một trường hợp:** app đang hỏi giờ xem, tin nhắn chỉ là một ngày, và ngày đó có đúng một khung đang mời. Sai thì mất gì: user chỉ muốn hỏi thì nhận thẻ chờ xác nhận (chưa có gì được đặt).
3. **Lịch đã xác nhận không huỷ được qua chat.** Vì sao: cổng hành động không có lệnh huỷ, và huỷ là hành động cam kết. Sai thì mất gì: user phải tự báo chủ nhà.
4. **Nút "Dùng lại …" là lựa chọn gửi cho model.** Sai thì mất gì: lượt ngay sau khi đổi tiêu chí tốn thêm khoảng 60 token; model chọn nhầm thì một tiêu chí quay về giá trị cũ (app có ghi trong giả định).
5. **Prompt dài thêm 66 token ước lượng mỗi lần gọi** (nhiệm vụ mẫu 944 → 1010 input, vẫn dưới ngân sách nút nlu 700). Sai thì mất gì: bốn mệnh đề mới có thể làm model đổi cách gắn nhãn ở câu khác; chưa đo.
6. **Kịch bản E08 đổi thứ tự câu trả lời** cho khớp thứ tự app hỏi. Câu trả lời đã ghi của E08 không còn khớp bước, nên E08 không so được trong phát lại.

## Hạn chế

- Bốn mệnh đề prompt và nút "Dùng lại …" chưa chạy với model thật. Năm hành trình (B03, C03, D03, E05, E06) chỉ biết kết quả sau lần chạy thật tiếp theo.
- "dứi 11 chiệu": chữ đơn vị sai chính tả thì cả model lẫn code đều chưa đọc được.
- `guessAreas` chỉ đoán trong cụm model đã gắn là khu vực, và chỉ lệch một chữ với tên quận từ 8 ký tự; "gò vấp" viết sai một chữ không được đoán.
- Câu trả lời cho chủ đề dữ liệu không có ("hồ bơi", số điện thoại đầy đủ) vẫn là các thông tin chung của căn, chỉ thêm phần nêu lại câu hỏi.
- Không có model thì nhãn `cancel` không được gắn.

## Task sau cần biết

- Chạy lại với model thật (từ thư mục chính, nhánh `feat/post-deadline`): đặt `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `OUT=.superpowers/journeys-v3` rồi `node --import tsx scripts/journeys/run.ts`; và `node --import tsx scripts/nlu-eval/run.ts` cho 107 câu.
- Sau một lần chạy thật, mọi thay đổi ở code kiểm tra được ngay bằng `REPLAY=<thư mục đó>`.
- `feat/prototype` trên máy vẫn có 17 commit tối 23/12 chưa push; GitHub đứng ở `46c0495`.
