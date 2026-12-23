# Handover — Task 22: Docker và kiểm tra cổng loại

**Trạng thái:** ✅ Xong (`4f0d950`, sửa script `fix(scripts)`)

## Mục tiêu
Chạy được bằng `docker compose up --build` trên máy chỉ có Docker, và tự kiểm được các cổng loại trên container thật.

## File
| File | Vai trò |
|---|---|
| `Dockerfile` | Hai stage `node:26-slim`: (1) `npm ci` và `npm run build -w web`; (2) runtime với node_modules, source, `web/dist`, `data/sample.json`. Chạy bằng user `node`, lệnh `node --import tsx server/src/main.ts` |
| `docker-compose.yml` | Service `app`, cổng `8080:8080`, volume `gofind-data:/app/var` (DB), `extra_hosts: host.docker.internal:host-gateway` |
| `.dockerignore` | Bỏ node_modules, dist, var, .git, .claude, .superpowers, `_specs`, docx |
| `scripts/gate-check.sh` | Kiểm tra cổng loại trên container đang chạy. Exit 0 nghĩa là đạt |

**`scripts/gate-check.sh` làm gì:**
1. Reset, đặt vai guest, đặt đồng hồ.
2. Đặt một **key giả** với base URL không tới được, rồi chạy test kết nối.
3. Chạy nhiệm vụ mẫu.
4. Thu toàn bộ response, `docker compose logs` và file DB (cả WAL).
5. Grep tìm key và regex `0\d{9}`, đếm bookings.

Nếu không thu được log hoặc DB thì script báo FAIL, tránh báo "đạt" giả.

## Kết quả kiểm tra
| Kiểm tra | Kết quả |
|---|---|
| `docker compose up` (repo) → `curl /api/settings/llm` | `{"baseUrl":"","model":"","apiKeyMasked":"","hasKey":false}` |
| `GET /` và `GET /brief` (SPA) | 200 / 200 |
| `scripts/gate-check.sh` | 4/4 OK: key không có trong response, log hay DB; guest không thấy SĐT đầy đủ; có thẻ xác nhận; 0 booking |
| Đối chứng âm: owner U045 gọi `GET /api/listings` | Thấy `0901234567` (số của chính U045). Chứng tỏ regex bắt được số thật |
| Clone sạch `feat/prototype` → `docker compose build --no-cache` → `up` → API sẵn sàng | **24–27 giây**. Base image `node:26-slim` đã có trong cache; máy mới cần thêm khoảng 1 phút để pull |

## Lệch so với plan (rulings)
1. **Volume mount vào `/app/var`, `DB_PATH=/app/var/gofind.db`.** Plan đặt ở `/app/data`, nhưng volume ở đó sẽ che mất `data/sample.json`. Ruling này nối tiếp ruling 3 của Task 18.
2. **Lệnh chạy là `node --import tsx`** thay cho `npx tsx`, vì npx có thể cố truy cập mạng lúc khởi động.
3. **Container chạy bằng user `node`**, không dùng root.
4. **Thêm `scripts/gate-check.sh`** để giám khảo tự chạy lại phần kiểm tra cổng loại.

## Hạn chế
- Image chứa cả dev dependencies (tsx, vite…), nặng hơn bản chỉ có `dist`. Đổi lại không cần bước compile server.
- Kiểm tra trên máy mới hoàn toàn (chưa có base image) mới ước lượng, chưa đo.

## Task sau cần biết
- **README:** lệnh chạy là `docker compose up --build`, sau đó mở `http://localhost:8080`.
- **Xoá dữ liệu:** `docker compose down -v`.
- **Gate check:** `bash scripts/gate-check.sh`. Nếu dùng `-p` thì đặt `COMPOSE_PROJECT_NAME`.
