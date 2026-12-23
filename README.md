# GoFind AI Assistant

Trợ lý AI giúp người thuê nhà: hiểu nhu cầu bằng tiếng Việt, tìm và so sánh tin, đặt lịch xem nhà, soạn tin nhắn cho chủ nhà.

| Muốn biết | Đọc |
|---|---|
| Hệ thống chạy thế nào, kế hoạch DAG, tiết kiệm token | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Đã chọn gì, vì sao, còn hạn chế gì | [DECISIONS.md](DECISIONS.md) |

---

## 1. Chạy app

Chỉ cần Docker (đang chạy) và Internet cho lần build đầu. Trong thư mục dự án:

```bash
docker compose up --build
```

Mở **http://localhost:8080**. Lần đầu app tự nạp 24 tin mẫu.

| Việc | Lệnh |
|---|---|
| Cổng 8080 đã bận | `APP_PORT=8090 docker compose up --build` (PowerShell: `$env:APP_PORT=8090; docker compose up --build`) |
| Dừng, giữ dữ liệu | `docker compose down` |
| Dừng, xoá hết dữ liệu | `docker compose down -v` |

**Chưa có API key vẫn chạy được:** app ở chế độ mock, đủ các luồng, 0 token.

---

## 2. Nhập model và API key

Mở tab **Cài đặt**, điền ba ô rồi bấm **Kiểm tra kết nối** (tự lưu).

| Ô | Điền | Ví dụ |
|---|---|---|
| Base URL | Địa chỉ API kiểu OpenAI, thường kết thúc bằng `/v1` | `https://api.openai.com/v1` |
| Model | Tên model | theo nhà cung cấp |
| API key | Key của bạn | Ollama thì điền chuỗi bất kỳ |

- **Model chạy trên chính máy bạn** (Ollama…): dùng `http://host.docker.internal:11434/v1`, không dùng `localhost`. Trên Linux cần chạy Ollama với `OLLAMA_HOST=0.0.0.0`.
- **Key chỉ nằm trong RAM của backend**, luôn hiện dạng che và chỉ gửi tới Base URL đã nhập. Khởi động lại app thì phải nhập lại. Nút **Xoá key** đưa app về chế độ mock.

---

## 3. Dành cho giám khảo

### Thử nhanh trong 3 phút

1. Bấm **Công cụ giám khảo** ở góc phải trên, đặt giờ `2026-12-17 10:00` (**Đặt giờ**) và Task ID `T1` (**Đặt task**).
2. Tab **Chat**, gõ:
   > Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.
3. App đưa 3 căn kèm quãng đường ước tính và **hai thẻ xác nhận**. Chưa có gì được đặt hay gửi cho tới khi bấm **Xác nhận**; sửa giờ trên thẻ thì phải xác nhận lại.
4. Tab **Kế hoạch & Log**: xem kế hoạch, trạng thái từng bước, token đã dùng so với ngân sách.
5. Bấm **Phiên mới**, gõ "Có căn nào mới không?": app nhớ nhu cầu cũ, không hỏi lại.

### Thanh công cụ

| Công cụ | Tác dụng |
|---|---|
| **Vai** | `guest`, `renter`, `owner`. Chọn `owner` thì nhập thêm `owner_id` (thử `U045`); chỉ tin của chủ đó hiện SĐT đầy đủ |
| **Giờ** | Đặt thời điểm hiện tại theo giờ Việt Nam. Dữ liệu mẫu có giờ xem từ 18 đến 27/12/2026 |
| **Task ID** | Mọi lần gọi model sau đó gắn với mã này |
| **Phiên mới** | Xoá hội thoại, giữ những gì app nhớ về user |
| **Reset toàn bộ** | Xoá mọi dữ liệu rồi nạp lại 24 tin mẫu. Giữ giờ đã đặt và API key |
| **Nạp JSON** | **Nạp thêm** (`append`): trùng `id` thì ghi đè. **Xoá hết rồi nạp** (`replace`). Bản ghi sai được bỏ qua và báo lỗi |

**Xuất nhật ký token:** tab **Kế hoạch & Log** → **Xuất JSON**, đúng định dạng của đề.

**Sửa điều app nhớ:** tab **Nhu cầu**, sửa hoặc xoá từng tiêu chí.

### Kiểm tra các điều kiện loại

Khi app đang chạy ở cổng 8080, trong Git Bash, macOS hoặc Linux:

```bash
bash scripts/gate-check.sh
```

Script nhập một key giả, chạy nhiệm vụ mẫu, rồi tìm key và SĐT đầy đủ trong phản hồi, log và DB. **Lưu ý:** script reset toàn bộ dữ liệu và xoá key đang nhập.

---

## 4. Dành cho người phát triển

Cần Node 26.

```bash
npm ci
npm test                       # toàn bộ test
npm run typecheck
npx tsx server/src/main.ts     # API ở cổng 8080
npm run dev -w web             # giao diện dev, chạy ở terminal khác
```

| Biến môi trường | Ý nghĩa |
|---|---|
| `PORT`, `DB_PATH`, `SEED_PATH`, `LOG_LEVEL` | Cổng, file DB, file dữ liệu nạp lần đầu, mức log |
| `DISABLED_STEPS` | Chỉ để thử nghiệm: tắt bớt bước xử lý bằng code (`shortcuts`, `finance`, `reconcile`). Cổng xác nhận không tắt được |

**Đo với model thật** (key chỉ đặt qua biến môi trường):

```bash
export LLM_BASE_URL=<url> LLM_MODEL=<model> LLM_API_KEY=<key>
node --import tsx scripts/journeys/run.ts    # 50 hành trình nhiều lượt
node --import tsx scripts/nlu-eval/run.ts    # 107 câu có đáp án
```

Hai lệnh này giãn cách các lần gọi để tránh bị chặn; thêm `MOCK=1` để chạy không cần key. **Thử với 5.000 tin:** nạp `data/realistic.json` bằng nút Nạp JSON.

```
shared/    kiểu dữ liệu dùng chung, chuẩn hoá tiền và ngày
server/    core (luật thuần) · infra (DB, model, cổng xác nhận) · app (điều phối) · http
web/       giao diện React
data/      dữ liệu mẫu, toàn bộ tên và SĐT là giả
scripts/   bộ đo và kiểm tra
_specs/    phân tích đề, thiết kế, kế hoạch, ghi chú bàn giao
```
