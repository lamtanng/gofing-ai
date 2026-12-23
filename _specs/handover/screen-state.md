# Model biết màn hình đang có gì (`state`)

**Mục tiêu:** câu ngắn nối tiếp ("so sánh đi", "căn đó", "đổi sang chủ nhật") tới model kèm ngữ cảnh màn hình, để model phân biệt "nói về các căn đang hiện" với "tìm mới". Đây là bước 2 trong kế hoạch "model gắn nhãn nghĩa, code kiểm tra dữ kiện". Cùng lượt này đưa 12 commit của nhánh `feat/disabled-steps` vào `feat/prototype` (không kèm code cổng chia sẻ).

## File đã sửa
- `server/src/app/agents/prompts.ts`: thêm `NLU_STATE_RULE` (~101 token ước lượng), chỉ nối vào system prompt khi có `state`.
- `server/src/app/agents/nlu.ts`: kiểu `ScreenState`, tham số `state` của `runNlu`.
- `server/src/app/orchestrator/turn.ts`: `screenState(t)` dựng `state` từ phiên và truyền vào `runNlu`.
- `scripts/nlu-eval/{grade,cases,run}.ts`: gửi `state` như app; `Ctx.focus`; nhãn mới `shortcut` (8 câu).
- Test: `nlu.test.ts`, `prompts.test.ts`, `turn.test.ts`, `nluEval.test.ts`.
- Tài liệu: `ARCHITECTURE.md` (§3, §9.4, §13, Phụ lục B), `DECISIONS.md` §5 (2 ruling), `_specs/06-design.md` §5, `README.md` §4, `docs/sample-token-log.estimated.json` (chạy lại).

## Interface công khai
```ts
export type ScreenState = { list: number; focus?: number; card?: string };
runNlu(llm, { text, briefSummary, recent, pending?, state? })
```
- `list`: số căn đang hiện. `focus`: vị trí (đếm từ 1) của căn đang xem. `card`: nhãn giờ của thẻ đặt lịch đang chờ, ví dụ `T7 19/12 10:00`.
- Không gửi gì khi `list = 0` và không có thẻ chờ. `focus` nằm ngoài danh sách thì bỏ. `card` đi qua `scrubPii` và bị cắt 40 ký tự.
- Thứ tự luật trong system prompt: `NLU_SYSTEM` + `NLU_STATE_RULE` + `NLU_ANSWER_RULE`.

## Test
- `npm test` trên `feat/prototype` → 72 file, 883/883 pass; `npm run typecheck` sạch.
- `MOCK=1 node --import tsx scripts/journeys/run.ts` → 18/50, 0 lỗi cổng loại, 79 kỳ vọng trượt (bằng trước khi sửa; bộ luật không dùng `state`).
- `MOCK=1 node --import tsx scripts/nlu-eval/run.ts` → bộ luật đọc đúng 42/81, sau khi code kiểm tra 45/81.
- **Chưa chạy với model thật.** Tác dụng của `state` chỉ đo được bằng `scripts/nlu-eval` với key.

## Lệch so với plan / ruling
- **Gửi `state` cho model** (user duyệt 23/12/2026). Design §5 chỉ nói gửi 2 tin gần nhất. Vì sao: model không biết đang có danh sách hay thẻ nào. Sai thì mất gì: ~117 token ước lượng mỗi lần gọi khi màn hình có nội dung; model có thể bỏ goal `search` ở câu thật sự đổi tiêu chí.
- **Đường tắt chỉ tắt tạm** (user chốt 23/12/2026). `fastPath` vẫn trong code và mặc định bật; bản thử chạy với `DISABLED_STEPS=shortcuts`. Chưa bỏ hẳn vì chưa có số đo và mỗi câu ngắn sẽ tốn thêm một lần gọi.
- **Test che SĐT bỏ qua UUID.** Id và token của thẻ là UUID ngẫu nhiên; khoảng 1/50 lần chạy có chuỗi 10 chữ số bắt đầu bằng 0 nằm trong UUID và làm test fail giả. Test giờ bỏ UUID trước khi dò số, và kiểm tra là đã bỏ được token.

## Hạn chế
- Luật `state` là chỉ dẫn trong prompt: model có thể không theo. `reconcile` vẫn là lớp kiểm tra sau cùng.
- `state` không nói căn nào là căn nào (không có id, giá, quận), chỉ có số lượng và vị trí. Đủ cho "căn 2", "căn đó"; không đủ cho "căn rẻ hơn".
- `card` chỉ lấy thẻ đặt lịch đầu tiên đang chờ; thẻ gửi tin không được nêu.
- Ước lượng nhiệm vụ mẫu tăng từ 805 lên 830 token input là do ví dụ "so với quận 5" thêm vào prompt ở lượt trước, không phải do `state` (lượt đầu không có `state`).

## Task sau cần biết
- Đo trước/sau: chạy `scripts/nlu-eval` với model thật, xem riêng nhãn `shortcut`, `compare`, `distance`, `book`. 9router/Gemini trả 503 khi gọi dồn dập, nên đặt `CONCURRENCY=1`.
- Nếu nhãn `shortcut` đạt gần hết với model thật thì có căn cứ để bỏ hẳn `fastPath`; khi đó phải sửa design §9 và ước lượng token.
- Bước 3 (bộ nhãn mới, gộp `intent` với `goals`) chưa làm; chờ số đo.
