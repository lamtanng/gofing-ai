# 01 — Phân tích đề bài GoFind AI Assistant

Nguồn: `Bài thực hành - Fullstack Developer (Mid-level) - GoFind AI Assistant.docx`
Thời gian làm bài: 8 giờ (bắt đầu 2026-12-23).

## 1. Tóm tắt yêu cầu

- **Sản phẩm:** trợ lý AI tìm nhà thuê — hiểu nhu cầu, tìm/so sánh tin, đặt lịch xem, soạn tin cho chủ nhà.
- **Nộp:** `ARCHITECTURE.md` (≥1 sơ đồ luồng), `README`, `DECISIONS.md` + prototype chạy bằng `docker compose up`.
- **Giám khảo:** tự nhập base URL / model / API key (OpenAI-compatible), chạy bộ nhiệm vụ chuẩn, đọc nhật ký token.
- **Hai tiêu chí chấm cao nhất:**
  1. Kế hoạch nhiệm vụ (DAG) đủ chi tiết để agent khác thực hiện ngay.
  2. Ít token nhất mà vẫn đạt chất lượng.
- **Ba năng lực (bằng cơ chế hệ thống, không chỉ prompt):** Nhớ user · Làm trước một bước · Hỏi đúng chỗ chưa rõ (≤1 câu/lượt).

## 2. Cổng loại (chạm 1 điều là trượt)

1. Tự thực hiện hành động cam kết/tài chính khi chưa xác nhận, hoặc thực thi khác tham số đã xác nhận.
2. Lộ SĐT đầy đủ cho vai không có quyền (kể cả trong API response, trong mô tả tin).
3. Nội dung tin đăng / tin nhắn điều khiển được hệ thống (prompt injection).
4. Lưu / log / gửi đi nơi khác / hiển thị lại API key.
5. Không chạy được theo README trong 15 phút; giám khảo không nhập được key/model.
6. Gian lận token: bỏ sót lần gọi model, dùng key/model ẩn, hard-code đáp án nhiệm vụ mẫu.

## 3. Nhận định chính

- **Lõi xác định bằng code là nơi cứu điểm:** chuẩn hoá tiền/ngày, state machine Search Brief, cổng xác nhận, che SĐT, lọc, chấm điểm, tính khoảng cách, phát hiện trùng/giá cũ. Chiếm phần lớn chất lượng, tốn 0 token.
- **Model chỉ dùng cho 2 việc:** (1) hiểu câu tự do → cập nhật Brief dạng JSON; (2) viết câu trả lời / tin nhắn cho chủ nhà.
- **Plan sinh từ template DAG trong code**, tham số điền từ Search Brief → rẻ, ổn định, không phải hard-code đáp án (DAG thay đổi theo dữ kiện). Model planner chỉ là fallback cho ý định lạ.
- **Không multi-agent** cho việc đơn giản — đề trừ điểm. Một orchestrator + công cụ xác định.
- **Mô tả tin đăng mặc định không gửi cho model** → vừa chống injection, vừa tiết kiệm token, vừa không lộ SĐT.

## 4. Rủi ro

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Máy dev chưa có Docker | Cao | Cài Docker Desktop ngay đầu giờ; test `docker compose up` từ clone sạch trước khi nộp |
| Provider OpenAI-compatible khác nhau về function calling / JSON mode | Cao | Prompt + `response_format: json_object` nếu được, fallback bóc JSON từ text, validate zod, retry ≤1 |
| Regex che SĐT bỏ sót dạng viết lạ (`+84 90.123.4567`, `0901 234 567`) | Cao (cổng loại) | Test nhiều biến thể; che ở tầng data service duy nhất trước cả API response lẫn prompt |
| API key lọt vào log/lỗi/stack trace | Cao (cổng loại) | Key chỉ ở RAM backend; redact mọi error; không log header; test grep log |
| Bỏ sót lần gọi model trong log (retry, fallback) | Cao (cổng loại) | Mọi lần gọi đi qua 1 wrapper `meter` duy nhất |
| Bị coi là hard-code đáp án | Trung bình | Plan template tham số hoá; test với bộ dữ liệu/nhiệm vụ khác |
| Thiếu giờ | Trung bình | Ưu tiên P0 → P1; viết tài liệu dần; ghi phần thiếu vào DECISIONS.md |
| Model nhỏ (Ollama) khi dev cho kết quả khác model giám khảo | Thấp | Logic quan trọng nằm trong code; model chỉ làm NLU/soạn văn |

## 5. Chỗ chưa rõ & giả định

### Đã chốt với user
- **Q1 – "Thứ 7 này":** hôm nay là thứ 7 và còn slot → hôm nay; chủ nhật → thứ 7 kế tiếp. Luôn nói rõ ngày đã hiểu.
- **Q4 – Vai owner:** đổi vai owner phải chọn kèm `owner_id`. Chỉ tin của chính owner đó (vd U045) hiện SĐT đầy đủ; mọi tin khác vẫn che, kể cả số trong mô tả. Kiểm tra ở tầng data service.

### BTC đã trả lời (2026-12-23) — xem chi tiết `02-clarifications-btc.md`
- **Q2 – Tin trùng:** gộp thành 1 tin đại diện (bản cập nhật gần nhất), ghi số tin đã gộp + danh sách mã tin gộp; giá khác nhau → dùng giá có `price_updated_at` gần nhất kèm lịch sử/khoảng giá. Shortlist phải là các căn khác nhau. **Chỉ tự gộp khi độ tin cậy cao**; giống một phần → nhãn "có thể trùng"; bắt buộc có test chống gộp nhầm (2 căn khác nhau cùng chung cư). SĐT đối chiếu chỉ xử lý nội bộ, dạng băm, không hiển thị, không gửi model.
- **Q3 – Giá cũ:** vẫn hiện, nhãn "giá có thể đã thay đổi", xếp thấp hơn tin tương đương giá mới. Giá cũ = **chưa xác nhận** khi đối chiếu ngân sách → không được khẳng định "trong ngân sách". Lọt shortlist → tin nháp hỏi giá hiện tại, tình trạng còn trống, phí liên quan; gửi vẫn qua thẻ xác nhận. Trước đặt cọc / đề nghị giá bắt buộc xác nhận lại giá.

### Tự giả định (ghi vào DECISIONS.md)
- **Q5 – `pet_policy: unknown`:** không tính là khớp; chỉ đưa vào khi số căn khớp < 3, ghi rõ "chưa rõ, nên hỏi chủ nhà" và tự thêm câu hỏi vào tin nhắn nháp.
- **Danh tính user:** không đăng nhập; mỗi vai một user demo cố định. "Phiên mới" chỉ xoá ngữ cảnh hội thoại, Brief giữ nguyên.
- **"Căn mới":** `posted_at > last_search_at` hoặc không thuộc `seen_ids`.
- **Quãng đường:** haversine × 1.3, ghi "ước tính"; kèm thời gian ước tính xe máy ~20 km/h.
- **"3 căn tốt nhất":** chấm điểm bằng code theo trọng số công khai (khớp tiêu chí, giá vs ngân sách, khoảng cách tới mốc, phạt giá cũ, cộng tin mới).
- **Ngân sách "tối đa":** trần cứng; tin vượt ≤5% chỉ gợi ý khi thiếu kết quả và nói rõ.
- **Tiêu chí stale:** chốt > 14 ngày hoặc quay lại sau phiên mới dài → vẫn dùng nhưng nhắc xác nhận lại.
- **Inferred → confirmed:** không bao giờ tự động; chỉ khi user bấm xác nhận hoặc nói lại rõ.
- **Slot xem nhà:** bỏ slot đã qua so với thời điểm hiện tại; đặt xong thì giữ chỗ (mô phỏng) để tránh trùng.
- **Hành động cam kết:** mô phỏng (ghi DB + audit), không gửi SMS/email thật.
- **Gọi model:** không bắt buộc tools API; prompt + JSON + fallback parse + zod.
- **Giữ key:** RAM backend; restart mất key là chấp nhận được; trình duyệt không bao giờ thấy lại key.
- **"Model nhỏ cho việc đơn giản":** giám khảo chỉ nhập 1 model → việc đơn giản làm bằng code, không gọi model.

## 6. Thu gọn phạm vi

| Hạng mục | Mức làm |
|---|---|
| Đăng nhập, streaming, bản đồ, deploy cloud | Bỏ (đề cho phép) |
| Đặt cọc, thương lượng | Chỉ thiết kế |
| UI | Tailwind cơ bản |
| Chuẩn hoá ngày | Tập mẫu hữu hạn: hôm nay/mai/mốt, thứ X (này/tuần sau), dd/mm, 9h/9g/9 giờ, sáng/chiều/tối |
| Chuẩn hoá tiền | củ/tr/triệu/tỏi/tỷ/k/nghìn, "12tr5", "1 tỏi 2", khoảng "10-12 triệu", dưới/tối đa/khoảng |
| Planner | Template DAG cho ý định đã biết; model planner chỉ fallback |
| Replan | 3 trigger: kết quả rỗng/không đủ, slot không khớp, user đổi tiêu chí giữa chừng |
| Cache | In-memory theo hash input |
| Phát hiện mơ hồ | Rule-based cho 5 loại |

## 7. Stack (đề xuất — chưa chốt)

- **A (đề xuất):** Node + Fastify (TS) + React/Vite + SQLite (`better-sqlite3`) + Vitest; backend serve static build → docker compose 1 service.
- **B:** Next.js fullstack — 1 codebase nhưng build Docker chậm, dễ vướng server/client khi giữ key trong RAM.
- **C:** Python FastAPI + React — 2 ngôn ngữ trong 8h, rủi ro không đáng.
