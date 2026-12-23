# DISABLED_STEPS: tắt bớt bước code để so với model

**Mục tiêu:** thử xem giao câu cho model có tốt hơn đọc bằng mẫu câu không, trước khi quyết định sửa bước đọc trước.

- `server/src/app/orchestrator/steps.ts`: `STEPS`, `parseDisabledSteps(raw)`. Tên lạ thì ném lỗi khi khởi động.
- Đọc từ biến môi trường ở `main.ts`, `share/main.ts`, `scripts/journeys/run.ts`, `docker-compose.yml`; truyền qua `buildApp({ disabledSteps })`.
- `shortcuts` (đường tắt câu ngắn), `finance` (chặn theo cụm từ đặt cọc, trả giá), `reconcile` (đối chiếu với câu gốc). Mặc định không tắt gì.

**Test:** `npx vitest run server shared` → 799/799, web 67/67, typecheck sạch.

**Hạn chế:**
- Cổng xác nhận không nằm trong danh sách và không tắt được.
- Tắt `finance`: model chưa có nhãn cho đặt cọc, trả giá nên trả lời có thể lệch, nhưng vẫn không thực hiện được.
- Mock mode không có model: tắt `shortcuts` thì câu ngắn đi qua `ruleParse`, không phản ánh model thật.
