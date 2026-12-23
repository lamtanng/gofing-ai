# Kiểm tra trước khi nộp

**Mục tiêu:** giám khảo chạy được app chỉ với Docker; README và DECISIONS ngắn, đủ, đúng với code hiện tại.

**File đã sửa:** `README.md`, `DECISIONS.md` (viết lại ngắn), `ARCHITECTURE.md` (số test, ghi chú nhật ký token), `docker-compose.yml` (`APP_PORT`). **File mới:** `_specs/09-decision-log.md` (toàn bộ ruling chi tiết trước đây nằm trong DECISIONS).

**Interface:** biến `APP_PORT` (mặc định 8080) đổi cổng trên máy host; cổng trong container vẫn là 8080.

## Đã kiểm (23/12/2026, clone sạch của `feat/prototype`, build `--no-cache`)

- Build 33 giây (chưa tính tải Node image), app sẵn sàng sau 2 giây; `scripts/gate-check.sh` đạt.
- 32 kiểm tra trên container qua HTTP, đều đạt: đổi dữ kiện nhiệm vụ mẫu, phiên mới, nạp thêm và nạp thay, reset, che SĐT theo 3 vai, cổng xác nhận, gọi model qua `host.docker.internal` tới một provider giả, đủ trường nhật ký, số lần gọi khớp với số provider nhận, key mất sau khi khởi động lại và không có trong log hay DB.
- Test: 823 server, 109 shared, 70 web; typecheck sạch.

## Lệch so với plan

- *Đã quyết:* DECISIONS chỉ giữ quyết định lớn, giả định, tham số, số đo, hạn chế kèm hướng cải thiện; ruling chi tiết chuyển sang `_specs/`. *Vì sao:* bản cũ khoảng 6.400 chữ, khó đọc. *Sai thì mất gì:* giám khảo muốn xem ruling nhỏ phải mở thêm một file (có link ở đầu DECISIONS).

## Hạn chế, việc còn lại

- Chưa đo lại 50 hành trình với model thật; Phụ lục B vẫn là số ước lượng.
- Giao diện chưa có test tự động trên trình duyệt thật.
