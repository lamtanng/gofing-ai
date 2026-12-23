# Hai nhãn mới: hỏi khung giờ trống và hỏi quãng đường

**Mục tiêu:** câu "CN còn lịch k?" (app đang hỏi giờ xem) bị trả lời "Bạn chưa có lịch xem hay tin nhắn nào". App không mất ngữ cảnh: model xếp câu vào nhãn gần nhất (`ask_status`) vì không có nhãn nào vừa, và code tin nhãn đó. User duyệt 4 mục ngày 23/12/2026: thêm nhãn hỏi khung giờ trống, thêm nhãn hỏi quãng đường, viết hẹp định nghĩa `ask_status`, và để code kiểm tra dữ kiện ngày giờ.

## Hành vi

| Câu | Trước | Sau |
|---|---|---|
| "CN còn lịch k?" khi app đang hỏi giờ xem, model gắn `ask_status` | "Bạn chưa có lịch xem hay tin nhắn nào…" | "Căn L004 không còn slot ngày CN 20/12. Bạn muốn chọn phương án nào?" kèm 2 lựa chọn |
| "căn 2 thứ 7 còn giờ nào" (`ask_slots`) | (chưa có nhãn) | "Căn L004 ngày T7 19/12 còn 1 khung trống." kèm nút chọn khung; không tạo thẻ |
| "căn đó còn lịch nào khác không" khi đang có thẻ chờ | (chưa có nhãn) | Liệt kê tối đa 6 khung gần nhất; thẻ đang chờ giữ nguyên, bấm một khung mới đổi lịch |
| "ngày 22/12 còn giờ nào" khi đang có thẻ chờ | Bước đường tắt đọc thành "đổi ngày xem sang 22/12": huỷ thẻ cũ, tạo thẻ mới | Tới model; là câu hỏi, không đổi gì |
| "mấy căn này cách chợ Bà Chiểu bao xa" (`ask_distance`) | Tuỳ nhãn model chọn (`ask_listing_info`, `compare`) | "Quãng đường ước tính tới Chợ Bà Chiểu, từ gần đến xa: …", đúng các căn đang hiện, không tìm lại |
| "căn nào gần nhất vậy" khi chưa từng nêu nơi nào (`ask_distance`) | Tìm lại danh sách | "Bạn muốn tính quãng đường tới đâu? Mình đang có dữ liệu cho: …" |
| "lịch thứ 7 xong chưa" khi có thẻ chờ hoặc lịch đã đặt | Trả lời tình trạng | Không đổi |

## File

- `shared/src/contracts/nlu.ts` (+ test): `INTENTS` thêm `ask_slots`, `ask_distance` (14 nhãn).
- `server/src/app/agents/prompts.ts` (+ test): mỗi nhãn một dòng trong `NLU_SYSTEM`; ví dụ "so với quận 5 đi" đổi sang `ask_distance`; `NLU_STATE_RULE` nói `ask_status` chỉ dành cho việc đã đặt hay đã gửi.
- `server/src/core/nlu/reconcile.ts` (+ test): `ReconcileContext` thêm `askingWhen` (câu hỏi đang mở là giờ xem) và `hasStatus` (có thẻ chờ, lịch hoặc tin đã thực hiện). Nhãn `ask_status` đổi thành `ask_slots` khi câu nêu ngày chắc chắn hoặc giờ, và `askingWhen` hoặc `hasStatus === false`.
- `server/src/core/nlu/fastpath.ts` (+ test): giá trị có dạng câu hỏi ("còn/có … không/nào/chưa") không còn là một lệnh sửa.
- `server/src/app/orchestrator/turn.ts` (+ test): `slotsFlow` (mới); ngày của câu hỏi nằm ở `t.askedDay`, không vào brief; nhánh `ask_distance` (hỏi lại nơi đến khi chưa có nơi nào); cả hai nhãn bỏ mọi goal và tiêu chí về căn nhà model gắn kèm.
- `server/src/core/reply/copy.ts`: `slots_on_day`, `slots_free`, `distance_where`.
- `scripts/nlu-eval/{cases,grade}.ts`, `server/src/app/agents/nluEval.test.ts`: nhãn `slots` (4 câu, tổng 89 câu); nhãn `ask_distance` được tính như có việc `distance`.
- `ARCHITECTURE.md`, `_specs/06-design.md`, `_specs/09-decision-log.md`, `README.md`, `docs/sample-token-log.estimated.json`.

## Kiểm tra

- 23 test mới (2 trong đó là vòng "mọi nhãn đều có câu trả lời" chạy thêm cho hai nhãn mới). Các test hành vi fail trước khi sửa; 3 test khoá hành vi cũ pass sẵn (câu hỏi tình trạng có nêu ngày, ở reconcile và ở turn; một câu của test đường tắt).
- Worktree `feat/share-gateway`: 77 file, 1.036 pass; typecheck sạch.
- `MOCK=1`: 50 hành trình 18/50, 0 lỗi cổng loại (không đổi); bộ 89 câu: nhãn `slots` 0/4 vì bộ luật từ khoá không gắn nhãn này.
- Phát lại cuộc chat trong ảnh với model giả trả `ask_status`, `ask_slots` có ngày, `ask_slots` không ngày: cả ba ra câu ở dòng đầu bảng.
- **Chưa chạy với model thật** (key Gemini hết quota ngày): chưa biết model có chọn đúng hai nhãn mới không.

## Lệch so với plan (ruling)

- **14 nhãn thay vì 11 của design.** Đã quyết theo số đo: model nhầm ở đúng các câu không có nhãn vừa. Sai thì mất gì: thêm hai ranh giới để chọn nhầm; nhầm `ask_slots` với `book` thì user phải bấm thêm một nút chọn khung, không có gì bị đặt sai.
- **Câu hỏi khung giờ không tạo thẻ, không lưu ngày.** Vì sao: trước đó hỏi "ngày X còn giờ nào" khi có thẻ chờ là huỷ thẻ. Sai thì mất gì: người muốn đổi lịch mà nói bằng câu hỏi phải bấm thêm một nút.
- **Code đổi nhãn của model** (`ask_status` → `ask_slots`). Chỉ dựa trên dữ kiện trong câu (ngày, giờ) và trạng thái app, không dò cụm từ. Sai thì mất gì: "thứ 7 xong chưa" khi chưa có lịch nào sẽ được trả lời bằng khung trống của thứ 7 thay vì "chưa có lịch".
- **Prompt dài thêm:** `NLU_SYSTEM` 460 → 515 token ước lượng, `NLU_STATE_RULE` 169 → 183. Nhiệm vụ mẫu: 886 → 941 input ước lượng (tài liệu trước đó còn ghi 833, đã lệch từ lần sửa prompt trước).

## Hạn chế

- Không có model (chưa nhập key, model lỗi): bộ luật không gắn `ask_slots` hay `ask_distance`. "CN còn lịch k?" khi app đang hỏi giờ xem vẫn được đọc là ngày xem (như trước); "cách X bao xa" đi đường cũ.
- Ngày nói mơ hồ ("cuối tuần còn lịch không"): liệt kê các khung gần nhất, chưa lọc theo cuối tuần.
- Câu có cả giờ ("9h sáng mai được không"): liệt kê các khung của ngày đó, chưa trả lời riêng cho giờ đó.

## Task sau cần biết

- Đo lại bằng `scripts/nlu-eval` với model thật để biết hai nhãn mới được chọn đúng tới đâu, nhất là `distance-d3` ("vậy so với quận 1") và 4 câu `slots`.
- `slotQuestion` dùng chung với luồng đặt lịch: bấm một khung là trả lời câu hỏi `viewing_time`, nên thẻ cũ được thay ở bước đó.
