# Chỉ căn nào: model gắn nhãn cách chỉ, code tra ra căn

**Mục tiêu:** sửa 2 lượt sai trong phiên test tay tối 23/12/2026 (model `easylang`), không dò cụm từ bằng code.

| Câu | Trước | Sau (phát lại với model giả) |
|---|---|---|
| "lấy căn này đi" khi đang mở L023 | "Căn L007 hiện không còn slot…" (model chép số `focus` 1 vào `index`, code hiểu là căn thứ hai) | "Bạn chọn căn L023." |
| "căn 7.5 tr của a Tài có cho nuôi pet k" | Trả lời cho cả 5 căn (model gắn "cả danh sách", không chỉ căn) | "L023: cho nuôi mèo." khi model trả `by: owner` (kể cả khi nó ghi sai vị trí hoặc gắn thêm `all`) |

Cách model đã đọc ở hai lượt gốc là suy ra (lúc đó app chưa lưu); từ nay app lưu (xem "Nhật ký cách đọc").

## Thay đổi

- **Contract** `shared/src/contracts/nlu.ts`: `refs[].by` (`current | order | owner | all | other`), `refs[].owner`. Cả hai tuỳ chọn; dạng cũ `{raw, index}` vẫn hợp lệ.
- **Prompt** `server/src/app/agents/prompts.ts`: ví dụ trong schema có `"by":"order"`; `NLU_STATE_RULE` giải thích năm cách, "Chỉ order có index", `owner` chép tên từ `owners`, `all` chỉ khi câu không nêu căn hay chủ nhà, `focus` đếm từ 1.
- **Kiểm tra dữ kiện** `server/src/core/nlu/reconcile.ts`:
  - `current`, `other`: bỏ `index` model ghi.
  - `owner`: tra tên (từ cuối của tên chủ; so có dấu trước, không dấu sau) trong `ctx.owners`, ra mọi căn của chủ đó; không thấy thì thành `other`.
  - `order`: số code đọc được trong cụm thắng; không có số thì nhận `index` của model.
  - Không có `by`: có số thì theo số; cụm có tên chủ nhà đang hiện (chỉ so có dấu) thì theo tên; còn lại bỏ `index`.
  - `all` → goal `list`, trừ khi còn mục chỉ một căn.
  - Cụm model trích được nhận khi mọi từ của nó có trong câu, không cần liền nhau.
- **Điều phối** `server/src/app/orchestrator/turn.ts`: mục `other` không được coi là căn đang mở (hỏi lại); chọn/đặt lịch/soạn tin với chủ có 2 căn thì hỏi lại và chỉ đưa 2 căn đó (`COPY.unclear_ref_among`).
- **Nhật ký cách đọc:** bảng `nlu_readings` + `server/src/infra/repos/readings.ts`; `turn.ts` lưu JSON bước đọc trả về và bản sau `reconcile` (đã qua `scrubPii`); `GET /api/log` trả thêm `readings`. File xuất không có.
- **Bộ đo** `scripts/nlu-eval`: chấm `by`, `noIndex`, mục `owner` tính cho các vị trí của chủ đó, `all` tính là goal `list`; thêm 5 câu (98 câu).

## Interface

```ts
// shared
REF_WAYS = ['current','order','owner','all','other']
NluOutput['refs'][number] = { raw: string; by?: RefWay; owner?: string; index?: number }
// infra
createReadingsRepo(db) → { save(task_id, turn, source, model_json, final_json), byTask(task_id): Reading[] }
// http
GET /api/log → { task_id, latest_plan_id, calls, readings: { turn, source: 'model'|'mock'|'rule', model, final }[] }
```

## Kiểm tra

- TDD: 14 test mới ở contract, reconcile, turn (13 fail trước, 1 khoá hành vi cũ: vị trí theo số code đọc được); 2 ở prompt; 4 ở bộ đo; 4 ở nhật ký cách đọc; tất cả fail trước khi sửa.
- `feat/prototype`: 77 file, 1.083 pass; typecheck sạch. Worktree share: 78 file, 1.088 pass.
- `MOCK=1`: 50 hành trình 18/50, 0 lỗi cổng loại (không đổi); bộ đo 21/45 → 23/45 (dev), 21/53 → 22/53 (new), các câu mới cần model.
- **Chưa chạy với model thật.** Cần chạy `scripts/nlu-eval` với key: nhãn `ask_listing_info`, `select` có các câu mới.

## Lệch so với plan (ruling)

- **Model gắn nhãn cách chỉ căn, code không dò "căn này/căn đó".** User bác hướng dò cụm (23/12/2026). Sai thì mất gì: model gắn nhầm nhãn thì vẫn sai; chưa đo.
- **Không có `by` và không có số hay tên chủ trong cụm: bỏ `index` của model.** Trước đây nhận. Vì sao: đây đúng là dạng gây lỗi "lấy căn này đi". Sai thì mất gì: model không ghi `by` cho "căn ở giữa" sẽ ra căn đang mở (hoặc bị hỏi lại) thay vì căn giữa. 6 test cũ dùng dạng này đã thêm `by: 'order'`.
- **Tên chủ: bỏ vị trí model đếm, tra theo tên.** Sai thì mất gì: tên trùng một từ thường trong cụm model trích ("Khoa" trong "gần Bách Khoa") có thể chỉ nhầm căn; chỉ xảy ra khi model không ghi `by` hoặc ghi `owner`.
- **Câu chỉ căn bằng giá ("căn 7.5 tr") không tự tra theo giá.** App hỏi lại căn nào. Code có giá để tra, nhưng chưa làm trong đợt này.
- **Lưu cách đọc của model:** chú thích của `telemetry.ts` ghi không lưu phản hồi, nên dữ liệu này ở bảng và repo riêng, đã che PII, không vào file xuất.

## Hạn chế

- Model vẫn gắn "cả danh sách" mà không kèm mục nào khác thì câu có tên chủ nhà vẫn bị trả lời cho cả danh sách: code không dò tên trong cả câu (tên dễ trùng từ thường).
- Không có model: bộ luật không gắn `by`; "a Tài" vẫn không nhận, chỉ "anh Tài" viết đủ.
- Prompt khi màn hình đã có căn dài thêm khoảng 34 token ước lượng (luật 247 → 281 theo cách đếm của test; trần 290). Lượt đầu thêm 3 (944).

## Task sau cần biết

- Nhánh `feat/log-clarity` (phiên khác, chưa gộp) cũng sửa `schema.ts` (dòng `ALL_TABLES`) và `routes/log.ts` (dòng `return` của `/api/log`): gộp sẽ xung đột ở hai dòng đó, giữ cả `nlu_readings`/`readings` lẫn `turn_messages`/`turns`.
- Giao diện tab Kế hoạch & Log chưa hiện `readings`; đọc qua `GET /api/log`.
