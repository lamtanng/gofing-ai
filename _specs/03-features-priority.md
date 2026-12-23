# 03 — Danh sách tính năng & mức ưu tiên

- **P0 – Phải có:** thiếu/sai là bị loại hoặc mất điểm nặng.
- **P1 – Phải tốt:** trọng tâm chấm điểm, đầu tư chất lượng.
- **P2 – Đủ dùng:** bắt buộc nhưng làm cơ bản là được.
- **P3 – Làm sau:** đề cho là không bắt buộc / chỉ cần thiết kế.

## 1. An toàn & bảo mật (cổng loại)

| Tính năng | Mức | Ghi chú |
|---|---|---|
| Che SĐT theo vai ở tầng data service (kể cả trong mô tả; dạng dấu cách, chấm, +84) | P0 | Chỉ owner của chính tin thấy số đầy đủ; dạng che `090****567` |
| Model không bao giờ nhận số đầy đủ | P0 | Mô tả tin mặc định không gửi model |
| Cổng xác nhận backend: token gắn hash tham số, dùng 1 lần | P0 | Sửa tham số → xác nhận lại |
| Thực thi đúng tham số đã xác nhận | P0 | Server lấy tham số từ bản ghi xác nhận, không tin client |
| Audit log mọi hành động cam kết | P0 | |
| Chống chèn chỉ dẫn: mô tả tin chỉ là dữ liệu | P0 | Test với ≥3 tin injection |
| API key chỉ ở RAM, hiện dạng che, không vào log/lỗi/DB/localStorage/cookie | P0 | Chỉ gửi tới base URL đã nhập |
| Test tự động: chuẩn hoá tiền/ngày, cổng xác nhận, che SĐT | P0 | |

## 2. Kế hoạch nhiệm vụ & token (trọng tâm chấm)

| Tính năng | Mức | Ghi chú |
|---|---|---|
| Sinh plan DAG đủ trường: id, goal, agent, allowed_tools, inputs, output_schema, depends_on, done_when, budget, needs_confirmation, on_failure | P1 | Template code + tham số từ Brief, không hard-code |
| Cấp kế hoạch: tổng ngân sách + xử lý khi sắp vượt, song song & điểm đồng bộ, rủi ro, trigger replan | P1 | 3 trigger |
| Thực thi plan, hiển thị trạng thái subtask & token dùng / ngân sách | P1 | |
| Đo token mọi lần gọi (planner, NLU, composer, retry) từ `usage` provider | P0 | Bỏ sót = gian lận |
| Đo theo task / lượt / agent; ghi riêng cached; đánh dấu `estimated` | P0 | |
| Xuất nhật ký JSON đúng schema (được thêm, không bớt trường) | P0 | |
| Ô nhập `task_id` gắn cho mọi lần gọi sau đó | P0 | |
| Các lớp cắt token: Brief thay lịch sử, code trước model, chỉ gửi trường cần, output ngắn, cache, dừng sớm | P1 | |

## 3. Ba năng lực trợ lý

| Tính năng | Mức | Ghi chú |
|---|---|---|
| Search Brief: value / status (confirmed·inferred·missing·stale) / source / confirmed_at | P1 | |
| Brief bền qua phiên mới; "Có căn nào mới không?" không hỏi lại từ đầu | P1 | `seen_ids`, `last_search_at` |
| Giải nghĩa tham chiếu ngắn ("căn thứ 2") từ danh sách kết quả vừa hiện | P1 | |
| Phát hiện mâu thuẫn, nêu cả hai giá trị | P1 | |
| Inferred không tự thành confirmed | P1 | |
| Làm trước một bước: tìm, lọc, so sánh, lấy slot, soạn nháp trước khi hỏi | P1 | |
| ≤1 câu hỏi/lượt + nút bấm nhanh từ dữ liệu thật | P1 | Thiếu giờ → hiện slot trống |
| Phát hiện 5 loại chưa rõ + chọn câu hỏi ưu tiên | P1 | Rule-based |
| Mọi giả định nói rõ và sửa được | P1 | |
| Chuẩn hoá tiền tiếng Việt | P0 | Có test |
| Chuẩn hoá ngày tiếng Việt theo giờ giám khảo đặt (+07:00) | P0 | Có test |

## 4. Tìm kiếm & dữ liệu

| Tính năng | Mức | Ghi chú |
|---|---|---|
| Lọc khu vực / giá / số PN / thú cưng / status | P1 | Chuẩn hoá tên khu vực (bỏ dấu, "Q. Bình Thạnh") |
| Gộp tin trùng (độ tin cậy cao) → tin đại diện mới nhất + `merged_ids` + khoảng/lịch sử giá | P1 | Theo phản hồi BTC |
| Nhãn "có thể trùng" cho tin giống một phần (không gộp) | P1 | Theo phản hồi BTC |
| Test chống gộp nhầm (2 căn khác nhau cùng chung cư) | P0 | BTC yêu cầu bắt buộc |
| SĐT đối chiếu trùng dạng băm, chỉ nội bộ | P0 | Không hiển thị, không gửi model |
| Nhãn "giá có thể đã thay đổi" (>30 ngày) + xếp hạng thấp hơn | P1 | |
| Giá cũ = chưa xác nhận khi so ngân sách (không khẳng định "trong ngân sách") | P1 | Theo phản hồi BTC |
| Tin nháp cho tin giá cũ: hỏi giá hiện tại, còn trống, phí liên quan | P1 | Gửi vẫn qua cổng xác nhận |
| Bắt buộc xác nhận lại giá trước đặt cọc / đề nghị giá | P2 | Thiết kế (đặt cọc/thương lượng chỉ cần thiết kế) |
| Chấm điểm top N công thức rõ ràng | P1 | |
| Quãng đường haversine ước tính; địa điểm ngoài `places` → báo chưa có dữ liệu | P1 | Không đoán |
| Lấy slot trống, bỏ slot đã qua | P1 | |
| Đặt lịch xem (mô phỏng) qua cổng xác nhận | P0 | |
| Soạn nháp (an toàn) / gửi tin cho chủ nhà (cam kết, qua cổng) | P0 | |
| Dữ liệu mẫu ≥20 tin: trùng, giá cũ, SĐT trong mô tả, ≥3 injection, tên/số giả | P0 | |

## 5. Hạ tầng & model

| Tính năng | Mức | Ghi chú |
|---|---|---|
| `docker compose up` trên máy chỉ có Docker | P0 | |
| README chạy được < 15 phút | P0 | |
| Client OpenAI-compatible: base URL, model, key, test kết nối, xoá key | P0 | Không dùng tính năng riêng provider |
| Chế độ mock khi chưa có key | P0 | |
| Parse JSON fallback + validate schema + retry giới hạn | P1 | |
| Cache phản hồi model | P2 | Map trong RAM |

## 6. Giao diện & công cụ giám khảo

| Tính năng | Mức | Ghi chú |
|---|---|---|
| Chat + thẻ tin + nút bấm nhanh + thẻ xác nhận sửa được tham số | P0 | |
| Màn hình Search Brief: xem, sửa, xoá từng tiêu chí | P0 | |
| Màn hình kế hoạch & nhật ký thực thi | P0 | |
| Màn hình cài đặt model | P0 | |
| Nạp JSON (nạp thêm / xoá hết rồi nạp) | P0 | |
| Nút Phiên mới (giữ bộ nhớ) & Reset toàn bộ | P0 | |
| Đổi vai guest / renter / owner (+ `owner_id`) | P0 | |
| Đặt thời điểm hiện tại giờ VN | P0 | |
| UI đẹp, responsive | P3 | |

## 7. Tài liệu

| Tính năng | Mức | Ghi chú |
|---|---|---|
| ARCHITECTURE.md đủ 5 mục + sơ đồ luồng | P0/P1 | Mục 4 (plan) & 5 (token) viết kỹ |
| Phụ lục JSON plan đầy đủ cho nhiệm vụ mẫu | P0 | |
| Nhật ký token mẫu | P0 | |
| DECISIONS.md: giả định, cách dùng AI, phần thiếu + ưu tiên | P0 | |
| Thiết kế đặt cọc & thương lượng (giấy) | P2 | Trong mục phân tầng rủi ro |

## 8. P3 — làm sau / bỏ

Đăng nhập thật · Streaming · Bản đồ thật · Deploy cloud · Đặt cọc/thương lượng chạy thật · LLM planner cho ý định lạ (fallback nếu còn giờ) · UI hoàn thiện.

**Thứ tự:** P0 bảo mật & lõi → P1 plan/token/Brief → P0 UI & công cụ giám khảo → P2 → P3.
