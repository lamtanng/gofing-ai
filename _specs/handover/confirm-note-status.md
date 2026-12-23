# Báo sau khi xác nhận; trả lời "xong chưa?"

**Mục tiêu:** test tay 23/12/2026: xác nhận lịch xong không có thông báo gì, hỏi "xong chưa á" thì app tự giới thiệu. Sửa hai chỗ thiếu: (1) dòng báo việc vừa làm sau khi bấm Xác nhận, (2) nhãn `ask_status` để câu hỏi tình trạng được code trả lời từ dữ liệu thật.

## File đã sửa
- `shared/src/contracts/api.ts`: `ExecuteResponse`. `shared/src/contracts/nlu.ts`: `ask_status` trong `INTENTS`.
- `server/src/core/reply/copy.ts`: `done_booked`, `done_message`, `status_booked_sent`, `status_wait_book`, `status_wait_message`, `status_none`.
- `server/src/core/nlu/reconcile.ts`: không tự thêm goal `book` khi nhãn là `ask_status`.
- `server/src/app/agents/prompts.ts`, `nlu.ts`: `ask_status` trong danh sách intent; `state.booked`; luật `state` nói "xong chưa", "đặt được chưa" là `ask_status`.
- `server/src/app/orchestrator/turn.ts`: `confirmed(card)`, `statusFlow`, `upcoming`, `screenState` thêm `booked`; bỏ patch/goal đi kèm `ask_status`.
- `server/src/http/routes/confirmations.ts`: `execute` trả thêm `blocks`.
- `web/src/api/client.ts`, `web/src/screens/Chat.tsx`: hiện `blocks` sau khi xác nhận.
- `scripts/nlu-eval/{grade,cases,run}.ts`: `Ctx.booked`, nhãn `status` (4 câu).
- Test: `turn.test.ts`, `api.test.ts`, `Chat.test.tsx`, `nlu.test.ts` (shared và agents), `prompts.test.ts`, `reconcile.test.ts`.
- Tài liệu: `ARCHITECTURE.md` (§7, §9.4, §10, §13, Phụ lục B), `DECISIONS.md` §5 (2 ruling), `_specs/06-design.md` (§5, §11, §12, §14), `README.md` §4, `docs/sample-token-log.estimated.json`.

## Interface công khai
```ts
// shared
export type ExecuteResponse = { ok: true; result: unknown; blocks: AssistantBlock[] };
// POST /api/confirmations/:id/execute → ExecuteResponse | { ok: false; reason }

// orchestrator
confirmed(card: ConfirmationCard): AssistantBlock[]   // thẻ đã used: ghi 1 dòng vào phiên và trả về; thẻ khác: []

// agents
export type ScreenState = { list: number; focus?: number; card?: string; booked?: string };
```
- `ask_status` được xét trước mọi nhánh khác trong `runGoals`. Câu trả lời ghép từ: lịch đã xác nhận còn ở phía trước (tối đa 3), tin nhắn đã gửi, các thẻ còn chờ. Không có gì thì `COPY.status_none`.

## Test
- `npm test` trên `feat/prototype` → xem dòng mới nhất trong `ARCHITECTURE.md` §13; `npm run typecheck` sạch.
- `MOCK=1 node --import tsx scripts/journeys/run.ts` → 18/50, 0 lỗi cổng loại, 79 kỳ vọng trượt (không đổi).
- `MOCK=1 node --import tsx scripts/nlu-eval/run.ts` → bộ luật 42/85, sau khi code kiểm tra 45/85; nhãn `status` 0/4 vì bộ luật không có cách đọc.
- **Chưa chạy với model thật.**

## Lệch so với plan / ruling
- **`execute` trả thêm `blocks`** (design §11 chỉ có `{ok, result}`). Vì sao: user không biết việc đã xong. Sai thì mất gì: client cũ bỏ qua trường lạ, không hỏng; dòng báo vẫn nằm trong transcript.
- **Nhãn thứ 12 `ask_status`** và `state.booked`. Vì sao: câu hỏi tình trạng là ngữ nghĩa, model gắn nhãn, code trả lời từ DB. Sai thì mất gì: ~36 token ước lượng mỗi lần gọi khi có `state`; gắn nhầm nhãn cho một yêu cầu đặt lịch thì app chỉ báo tình trạng.
- **Trần độ dài luật `state`** trong `prompts.test.ts` nâng từ 110 lên 150.

## Hạn chế
- Không có model (chưa nhập key, model lỗi) thì "xong chưa" ra câu "Mình chưa hiểu ý bạn"; "tin nhắn gửi cho chủ nhà chưa vậy" còn bị bộ luật đọc thành yêu cầu soạn tin.
- `statusFlow` chỉ nêu lịch còn ở phía trước; lịch đã qua không được nhắc.
- Câu trả lời không hiện lại thẻ đang chờ, chỉ nhắc là thẻ còn chờ.
- Người dùng cùng `user_id` ở phiên khác xác nhận thẻ thì dòng báo ghi vào phiên hiện tại của user đó.
- Tìm thấy khi viết test, **chưa sửa**: bộ luật không đọc được "căn 1 nha" ("nha" bỏ dấu trùng "nhà"), nên không có model thì "đặt lịch căn 1 nha" thành đặt căn tốt nhất. Đường tắt (`fastPath`) đọc đúng câu "căn 3 nha" đứng riêng.

## Task sau cần biết
- Đo nhãn `status` bằng `scripts/nlu-eval` với model thật trước khi tin vào nó.
- Huỷ lịch đã xác nhận và xem toàn bộ lịch (lỗi 16) vẫn chưa có; `statusFlow` là chỗ để nối tiếp.
