# GoFind AI Assistant

Prototype fullstack của trợ lý AI tìm nhà thuê: hiểu nhu cầu bằng tiếng Việt, tìm và so sánh tin, đặt lịch xem nhà, soạn tin nhắn cho chủ nhà. Một orchestrator viết bằng code điều phối các công cụ xác định; model chỉ được gọi cho hai việc (hiểu câu tự do và soạn văn), mọi lần gọi đều được đo token.

- Kiến trúc, luồng một lượt chat, kế hoạch DAG, chiến lược token, an toàn: [ARCHITECTURE.md](ARCHITECTURE.md)
- Các quyết định, giả định, hạn chế: [DECISIONS.md](DECISIONS.md)

---

## 1. Chạy bằng Docker (chỉ cần Docker)

```bash
docker compose up --build
```

Mở **http://localhost:8080**.

- Lần chạy đầu, server tự nạp `data/sample.json` (6 mốc địa điểm, 24 tin giả) khi DB còn trống.
- DB SQLite nằm trên volume, nên dữ liệu, Brief và nhật ký còn nguyên khi khởi động lại container. API key thì **không** (chỉ ở RAM, xem mục 2).
- Dừng: `Ctrl+C`, hoặc `docker compose down`. Xoá cả dữ liệu: `docker compose down -v`.

Image `node:26-slim` hai stage; DB nằm trên volume `gofind-data` gắn vào `/app/var`. Từ clone sạch, `docker compose build --no-cache` rồi `up` mất khoảng 25 giây khi đã có base image (máy mới cần thêm thời gian pull `node:26-slim`).

Kiểm tra nhanh các cổng an toàn trên container đang chạy: `bash scripts/gate-check.sh` (đặt key giả, chạy nhiệm vụ mẫu, quét key và SĐT đầy đủ trong response, log, DB).

### Chạy không cần API key (mock mode)

Chưa nhập key thì app chạy ở **mock mode**, hoàn toàn offline:

- Hiểu câu bằng rule parser (`ruleParse`), soạn văn bằng template (`templateComposer`).
- Vẫn chạy trọn nhiệm vụ mẫu: tìm, gộp trùng, xếp hạng, quãng đường, slot, hai thẻ xác nhận.
- Mỗi lần "gọi model" vẫn được ghi vào nhật ký với `usage_source: "mock"`, 0 token.

Tab **Cài đặt** hiện "Key hiện tại: chưa có (chế độ mock)".

---

## 2. Nhập model (OpenAI-compatible)

Vào tab **Cài đặt**:

| Ô | Nhập |
|---|---|
| Base URL | Gốc API kiểu OpenAI, thường kết thúc bằng `/v1`. Có hay không có `/` ở cuối đều được; request đi tới `{baseUrl}/chat/completions` |
| Model | Tên model của provider |
| API key | Key của provider. Provider không cần key (Ollama) thì nhập chuỗi bất kỳ |

Bấm **Lưu**, rồi **Kiểm tra kết nối** (lần kiểm tra này cũng được ghi vào nhật ký, `purpose: connection_test`). Bấm **Xoá key** để quay về mock mode.

**Key được giữ thế nào:**

- Key chỉ nằm trong **RAM của tiến trình backend**. Không lưu vào DB, file, log, thông báo lỗi, file export, cookie, `localStorage` hay `sessionStorage`.
- Trình duyệt gửi key đúng một lần khi bấm Lưu, sau đó chỉ thấy dạng che (`sk-…7890`).
- Request chỉ gửi tới base URL bạn nhập, không theo redirect. Không có telemetry nào khác.
- Khởi động lại container thì mất key, phải nhập lại. **Reset toàn bộ không xoá key** (có nút Xoá key riêng).

### Ví dụ: Ollama chạy trên máy host

```bash
ollama pull qwen2.5:3b
```

| Ô | Giá trị |
|---|---|
| Base URL | `http://host.docker.internal:11434/v1` |
| Model | `qwen2.5:3b` |
| API key | chuỗi bất kỳ, ví dụ `ollama` |

Bên trong container, `localhost` là chính container, không phải máy của bạn. Compose đã khai báo `extra_hosts: host.docker.internal:host-gateway` để `host.docker.internal` trỏ về máy host. App **không** tự đổi URL bạn nhập.

Trên Linux, nếu không kết nối được, cho Ollama nghe trên mọi interface: `OLLAMA_HOST=0.0.0.0 ollama serve`.

---

## 3. Thanh công cụ giám khảo

Thanh trên cùng của giao diện:

| Công cụ | Tác dụng |
|---|---|
| **Vai** `guest` / `renter` / `owner` | Đổi vai đang dùng. Chọn `owner` thì nhập thêm `owner_id` rồi bấm **Áp dụng vai**. Chỉ tin có `owner_id` khớp mới hiện SĐT đầy đủ; mọi tin khác vẫn che (`090****567`), kể cả số nằm trong tiêu đề, địa chỉ, mô tả. Với dữ liệu mẫu, thử `owner_id = U045` |
| **Giờ (+07:00)** + **Đặt giờ** | Đặt thời điểm hiện tại theo giờ Việt Nam. Đồng hồ chạy tiếp từ mốc đã đặt. Mọi cách hiểu ngày ("thứ 7 này", "mai") và slot còn trống tính theo giờ này. Dữ liệu mẫu có slot trong khoảng 18–27/12/2026; nên đặt `2026-12-17 10:00` |
| **Task ID** + **Đặt task** | Mọi lần gọi model sau đó được gắn mã task này (mặc định `T1`) |
| **Phiên mới** | Mở phiên chat mới: xoá ngữ cảnh hội thoại (`last_results`, câu hỏi đang chờ, thẻ xác nhận đang chờ). **Giữ** Search Brief, danh sách tin đã xem, lịch đã đặt |
| **Reset toàn bộ** | Xoá toàn bộ DB (Brief, nhật ký, audit, lịch đặt), đặt lại vai và task, rồi nạp lại `data/sample.json`. Giữ giờ đã đặt và key |
| **Nạp JSON** + `append` / `replace` | Nạp bộ dữ liệu `{ "listings": [...], "places": [...] }` (hoặc một mảng tin đăng). `append`: trùng `id` thì ghi đè. `replace`: xoá tin, mốc, thẻ đang chờ, danh sách tin đã xem rồi nạp mới; giữ Brief, audit, nhật ký. Bản ghi sai được bỏ qua và báo lỗi theo từng bản ghi |

**Xuất nhật ký token:** tab **Kế hoạch & Log** → **Xuất JSON** (tải `GET /api/log/export`). File theo đúng schema của đề, có thêm `run_id`, `model`, `provider_host` (chỉ host), `plans[]`, `totals.cache_hits`. Không chứa key.

**Các tab:**

| Tab | Nội dung |
|---|---|
| Chat | Hội thoại, thẻ tin (giá, PN, m², ≈ km, nhãn giá cũ / có thể trùng / đã gộp N tin / chưa rõ thú cưng), tối đa 1 câu hỏi kèm nút trả lời nhanh, thẻ xác nhận sửa được tham số |
| Brief | Search Brief: giá trị, trạng thái (`confirmed` / `inferred` / `missing` / `stale`), nguồn, thời điểm chốt; Sửa, Xác nhận, Xoá từng tiêu chí; Xoá toàn bộ trí nhớ |
| Kế hoạch & Log | Plan gần nhất S1…Sn với trạng thái và `tokens_used / token_budget`; bảng các lần gọi model; tổng token theo task, lượt, agent; audit log; Xuất JSON |
| Cài đặt | Base URL, model, key (che), Kiểm tra kết nối, Xoá key |

### Thử nhanh nhiệm vụ mẫu

1. Đặt giờ `2026-12-17 10:00`, Task ID `T1`.
2. Gõ: *Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.*
3. Kết quả: 3 căn khác nhau kèm quãng đường ước tính, đoạn so sánh, giả định đã nêu rõ (ví dụ ngày Thứ 7 đã hiểu), và **hai thẻ xác nhận** (đặt lịch, gửi tin). Chưa có gì được đặt hay gửi cho tới khi bạn bấm **Xác nhận**. Đổi giờ trên thẻ đặt lịch thì tin nhắn tự cập nhật giờ mới.
4. Tab Kế hoạch & Log: DAG S1–S10, S9 và S10 ở trạng thái `waiting_confirmation`.
5. Bấm **Phiên mới**, gõ "Có căn nào mới không?": không hỏi lại tiêu chí, không thêm lần gọi model nào.

---

## 4. Chạy test và chế độ dev

Cần Node 26 trên máy (chỉ cho dev; chạy app thì chỉ cần Docker).

```bash
npm ci
npm test            # Vitest cho shared, server, web
npm run typecheck   # tsc cho shared, server, web
npx vitest run server/src/core/planner   # chạy một thư mục / một file test
```

Chạy dev (hai terminal):

```bash
npx tsx server/src/main.ts   # API ở http://localhost:8080
npm run dev -w web           # Vite dev server, proxy /api → http://localhost:8080
```

Biến môi trường của server: `PORT` (8080), `DB_PATH` (`var/gofind.db`), `SEED_PATH` (`data/sample.json`), `WEB_DIST` (`web/dist`), `LOG_LEVEL`, `DISABLED_STEPS`.

`DISABLED_STEPS` chỉ dùng khi thử nghiệm: tắt bớt bước xử lý bằng code để so với việc giao hết cho model. Để trống là chạy đủ. Gõ sai tên thì server không khởi động.

| Tên | Tắt phần nào |
|---|---|
| `shortcuts` | Đường tắt đọc câu ngắn không gọi model ("căn thứ 2", "giá dưới 13tr", "có căn mới không"). Bấm nút vẫn do code xử lý |
| `finance` | Nhận ra đặt cọc, trả giá theo cụm từ. Cổng xác nhận vẫn luôn chặn hai việc này, không tắt được |
| `reconcile` | Đối chiếu kết quả của model với câu gốc |

**Thử với lượng dữ liệu cỡ app thật:** `data/realistic.json` gồm 24 tin mẫu và 5.000 tin sinh tự động (23 quận huyện, 52 mốc địa điểm, khoảng 2.750 chủ tin, có tin trùng, giá cũ, SĐT viết đủ kiểu, tin chèn chỉ dẫn). Mọi tên người, SĐT và tên chung cư đều là giả.

```bash
DB_PATH=var/realistic.db SEED_PATH=data/realistic.json npx tsx server/src/main.ts   # DB mới, nạp bộ lớn
curl -X POST 'http://localhost:8080/api/admin/import?mode=replace' -H 'content-type: application/json' --data-binary @data/realistic.json   # hoặc nạp vào server đang chạy
npx tsx scripts/gen-dataset.ts --count 20000 --out var/big.json   # sinh bộ khác (cùng seed thì ra cùng kết quả)
```

**Đo với model thật** (cần key của provider, đặt qua biến môi trường, không ghi ra file):

```bash
export LLM_BASE_URL=http://localhost:20128/v1 LLM_MODEL=<model> LLM_API_KEY=<key>
node --import tsx scripts/nlu-eval/run.ts    # 85 câu có đáp án: model gắn nhãn đúng bao nhiêu, theo từng nhãn
node --import tsx scripts/journeys/run.ts    # 50 hành trình nhiều lượt: chấm cả app, transcript có JSON model trả
MOCK=1 node --import tsx scripts/nlu-eval/run.ts   # không cần key: đo riêng bộ luật
```

Kết quả nằm ở `.superpowers/nlu-eval/report.md` và `.superpowers/journeys/` (git không theo dõi).

Khi chạy với model thật, hai bộ đo tự giãn các lần gọi cách nhau 4,5 giây (`GAP_MS`, khoảng 13 lần mỗi phút) và chờ rồi gửi lại khi provider từ chối vì giới hạn gọi (429). Báo cáo ghi số lần phải chờ và số câu model không trả lời được. App thì không chờ: gặp 429, lượt đó dùng bộ luật và báo "đang dùng chế độ rút gọn".

Build bản web: `npm run build -w web` (ra `web/dist`, server phục vụ thư mục này khi có).

---

## 5. Cấu trúc thư mục

```
shared/src/contracts/   Kiểu dữ liệu dùng chung qua ranh giới module (zod + TS) — nơi duy nhất
shared/src/normalize/   Chuẩn hoá tiền (money.ts), ngày giờ (date.ts), bỏ dấu (text.ts)
server/src/core/        Code thuần, không IO: privacy (che SĐT, PII), geo, search (lọc, gộp trùng,
                        xếp hạng, slot), brief (state machine), clarify, planner (DAG), nlu (fast path,
                        rule parser, normalizePatch), reply (câu chữ cố định copy.ts)
server/src/infra/       IO: db (schema SQLite), repos (mỗi bảng một repo), listings (listingService,
                        importer), gate (actionGate), llm (keyStore, client, đo token), clock
server/src/app/         Điều phối: agents (nlu, composer, prompts, cache, mock), tools (registry),
                        executor (chạy DAG, ngân sách token), orchestrator
server/src/http/        Route Fastify (REST API)
web/src/                React: screens (Chat, Brief, PlanLog, Settings), components, api client
data/sample.json        Dữ liệu demo (toàn bộ tên và SĐT là giả)
data/realistic.json     Bộ lớn để thử tải: sample + 5.000 tin sinh bởi scripts/gen-dataset.ts
_specs/                 Phân tích đề, phản hồi BTC, thiết kế, plan, handover từng task
```


---

## 6. Tóm tắt an toàn

- **SĐT** chỉ được che tại `listingService.toView()`; chỉ vai `owner` có `owner_id` khớp mới thấy số đầy đủ.
- **Model không bao giờ nhận** mô tả tin đăng, bất kỳ SĐT nào (kể cả đã che), hay PII của user (mọi tin của user qua `scrubPii` trước khi lưu hoặc gửi đi).
- **Hành động cam kết** (đặt lịch, gửi tin) chỉ chạy qua `actionGate.execute(id, token)`: token dùng một lần, gắn với hash tham số, hết hạn sau 10 phút; tham số đọc từ DB, không lấy từ client. Đặt cọc, đề nghị giá luôn bị chặn.
- **Mọi lần gọi model** đi qua `llm.call()` và được ghi vào `llm_calls`, kể cả lỗi, retry và kiểm tra kết nối.
- **Chống chèn chỉ dẫn:** dữ liệu tin đăng chỉ vào prompt trong khối `<data>`, đã lọc và cắt ngắn; model chỉ đề xuất JSON, code validate rồi mới quyết định.

Chi tiết ở [ARCHITECTURE.md §10](ARCHITECTURE.md#10-ba-điểm-chặn-an-toàn-và-chống-chèn-chỉ-dẫn).
