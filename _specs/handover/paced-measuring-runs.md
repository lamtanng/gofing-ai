# Hai bộ đo chịu được giới hạn gọi của provider

**Mục tiêu:** lần chạy với Gemini qua 9router ngày 23/12/2026 (17:32) không đo được gì: 71/88 lần gọi của bộ 85 câu và 172/173 lần gọi của bộ 50 hành trình bị từ chối với `http_503 … [429] … exceeded your current quota`. Sau 14 câu đầu, mọi lượt đều rơi về bộ luật, nên báo cáo ghi đúng điểm của bộ luật (18/50). Hai phút sau model trả lời lại bình thường, tức là giới hạn theo phút.

## File

| File | Việc |
|---|---|
| `scripts/lib/pacedFetch.ts` (mới) | `pacedFetch(fetch, opts)`: các lần gọi cách nhau ít nhất `gapMs`; bị từ chối vì giới hạn thì chờ rồi gửi lại |
| `server/src/app/agents/pacedFetch.test.ts` (mới) | 7 test, đồng hồ và provider giả |
| `scripts/nlu-eval/run.ts`, `scripts/journeys/run.ts` | Dùng `pacedFetch` khi có model; báo cáo ghi số lần chờ và số câu model không trả lời |
| `README.md` | Một đoạn ở mục chạy hai bộ đo |

Code app (`server/src`, `web/src`) không đổi.

## Hành vi

- **Giãn cách:** `GAP_MS`, mặc định 4500 khi có model (≈ 13 lần gọi mỗi phút), 0 khi `MOCK=1`. Một cổng chung cho mọi luồng, nên `CONCURRENCY` không làm tăng tốc độ gọi.
- **Từ chối vì giới hạn** là HTTP 429, hoặc 5xx mà thân có `429`, `quota`, `rate limit`. Chờ `RATE_WAIT_MS × lần thử` (mặc định 15 giây, 30, 45, 60), hoặc theo `reset after Ns` của provider nếu dài hơn; tối đa 4 lần.
- **Hết quota ngày:** một lần gọi đã dùng hết 4 lần thử thì các lần sau chỉ gửi một lần, cho tới khi provider trả lời lại. Lần chạy không bị treo hàng giờ.
- **Lỗi khác** (401, 500, 503 không phải giới hạn) không được gửi lại.
- **Hạn 20 giây của client** được thay bằng hạn riêng cho từng lần thử, để thời gian chờ không bị tính là model chậm.
- **Bộ 50 hành trình:** mặc định `CONCURRENCY=1` khi có model. Bước soạn văn của app có hạn 12 giây; nếu một lần gọi phải xếp hàng sau hành trình khác thì bước đó rơi về template và làm sai phép đo.
- **Báo cáo bộ 85 câu:** câu mà lần gọi model lỗi ghi "gọi model lỗi (chưa phải model đọc sai)" thay vì "model không trả được JSON hợp lệ", kèm tổng số câu như vậy.

## Kiểm tra

- `npx vitest run server/src/app/agents/pacedFetch.test.ts` → 7/7.
- Provider giả trên máy (từ chối 2 lần đầu theo đúng dạng lỗi 9router chuyển tiếp, rồi trả JSON): bộ 85 câu chạy 3 câu → 3 lần gọi ghi `ok`, 2 lần chờ, khoảng cách đo ở provider ≈ 400 ms với `GAP_MS=400`; bộ hành trình chạy A01 → 2 lần chờ, 0 lần gọi lỗi. Key giả không xuất hiện trong báo cáo.
- `MOCK=1`: bộ 85 câu 42/85 → 45/85 sau khi code kiểm (không đổi); bộ 50 hành trình 18/50, 0 lỗi cổng loại.
- Toàn bộ test trên `feat/share-gateway`: 75 file, 959 pass; typecheck sạch.
- **Chưa chạy với model thật** (cần key của user).

## Lệch so với plan

Không có trong plan. Ruling: hai bộ đo chờ và gửi lại, còn app thì không. Vì sao: bộ đo cần biết model đọc câu thế nào, giới hạn gọi của một key cá nhân chỉ là nhiễu; app thì phải trả lời ngay và đề yêu cầu ghi mọi lần gọi kể cả lỗi. Sai thì mất gì: một lần đo dài hơn (85 câu khoảng 6–8 phút, 50 hành trình khoảng 15–20 phút), và thời gian trong báo cáo không còn là độ trễ thật của model.

## Hạn chế

- Giới hạn của Gemini qua 9router là suy ra (14 lần gọi được trả lời rồi bị chặn, 2 phút sau gọi lại được). Nếu key có giới hạn thấp hơn 13 lần mỗi phút thì tăng `GAP_MS`.
- Trong bộ hành trình, một lần gọi phải chờ hơn 12 giây thì bước soạn văn của lượt đó vẫn rơi về template. Dòng tổng kết in số lần chờ để biết lần chạy có sạch không.
- Nhiều luồng cùng bị từ chối thì mỗi luồng tự chờ; không có nhịp nghỉ chung.

## Task sau cần biết

- Câu trả lời thật của Gemini cho nhiệm vụ mẫu (bản ghi 17:32) nêu hai quận thành hai mục `areas` riêng. Bản sửa `ba05ba1` gộp chúng lại; đưa đúng câu trả lời đó qua `reconcile` → `normalizePatch` → `applyPatch` ra `["Bình Thạnh","Phú Nhuận"]`, ngày xem 19/12.
- Trung bình token vào của các lần gọi được trả lời trong bản ghi đó cao hơn ước lượng nhiều; chưa tìm nguyên nhân.
