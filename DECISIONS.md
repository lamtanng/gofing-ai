# GoFind AI Assistant — Các quyết định

Đọc file này để biết **đã chọn gì, vì sao, còn thiếu gì**. Cách hệ thống chạy nằm ở [ARCHITECTURE.md](ARCHITECTURE.md). Nhật ký đầy đủ từng quyết định nhỏ nằm ở [_specs/09-decision-log.md](_specs/09-decision-log.md).

1. [Quyết định chính](#1-quyết-định-chính)
2. [Giả định ở chỗ đề chưa rõ](#2-giả-định-ở-chỗ-đề-chưa-rõ)
3. [Tham số đã chốt](#3-tham-số-đã-chốt)
4. [Đo được gì, đổi gì theo số đo](#4-đo-được-gì-đổi-gì-theo-số-đo)
5. [Hạn chế và hướng cải thiện](#5-hạn-chế-và-hướng-cải-thiện)
6. [Phần chưa hoàn thành, theo thứ tự ưu tiên](#6-phần-chưa-hoàn-thành-theo-thứ-tự-ưu-tiên)
7. [Cách đã dùng AI](#7-cách-đã-dùng-ai)

---

## 1. Quyết định chính

| Quyết định | Vì sao | Đã bỏ phương án nào | Cái giá |
|---|---|---|---|
| **Một bộ điều phối bằng code, model chỉ làm 2 việc**: đọc câu của user (`nlu`), viết so sánh và tin nhắn (`composer`) | Ít token, dễ kiểm soát; phần an toàn không phụ thuộc model | Nhiều agent, mỗi agent gọi model | Yêu cầu lạ ngoài các mẫu việc thì chưa có kế hoạch riêng |
| **Model hiểu ý, code tra dữ kiện và quyết định** | Model hay sai ngày, giá, mã căn. Code đối chiếu với câu gốc, rồi xét điều kiện từng hành động theo một bảng chung (`core/flow/preconditions.ts`) và xét lại khi bấm Xác nhận | Tin thẳng kết quả của model | Phải viết và test nhiều luật hơn |
| **Model viết lại cụm khó, code mới tính** ("ba bữa nữa" → "3 ngày nữa" → 20/12) | Đề yêu cầu model không tự tính tiền và ngày; số đo ở mục 4 cũng cho thấy vậy | Model trả thẳng ngày hoặc số tiền | Prompt dài thêm khoảng 40 token (ước lượng) |
| **Kế hoạch DAG sinh từ mẫu trong code**, thay đổi theo yêu cầu và Search Brief | 0 token, ổn định, kiểm được bằng code | Model lập kế hoạch mỗi lượt | Như dòng đầu |
| **Câu ngắn, rõ nghĩa thì code đọc luôn** ("căn thứ 2 đi", "có căn nào mới không?") | 0 token, trả lời ngay | Mọi câu đều qua model | Có câu bị bắt nhầm, xem mục 5 |
| **Giá trị user nói sau cùng được dùng ngay**, nêu cả giá trị cũ và mới, có nút quay lại | Hỏi lại điều user vừa nói rõ là thừa; tìm kiếm là việc an toàn, sai thì bấm một nút | Luôn dừng để hỏi "cũ hay mới" | Hiểu sai câu thì cũng đổi ngay |
| **Đặt lịch và gửi tin là hai thẻ riêng**, chỉ chạy ở cổng xác nhận của backend | Token dùng một lần, gắn với đúng tham số, sửa là phải xác nhận lại | Một nút cho cả hai | User bấm hai lần |
| **Gọi model từ backend, key chỉ nằm trong RAM** | Che SĐT, đo token và giữ key ở cùng một chỗ | Gọi từ trình duyệt | Khởi động lại là phải nhập lại key |

**Stack:** TypeScript toàn bộ (Node 26, Fastify, React + Vite, SQLite có sẵn trong Node), một container.

**Cố ý không dùng:**

| Không dùng | Vì sao |
|---|---|
| LangChain, SDK của nhà cung cấp | Có thể tự retry hoặc gọi ngầm, khó bảo đảm đếm đủ mọi lần gọi. `fetch` thuần là đủ |
| Function calling | Schema tốn token mỗi lần gọi và mỗi nhà cung cấp hỗ trợ một kiểu. App dùng đầu ra JSON, tự lùi khi nhà cung cấp không nhận |
| Streaming | Đề không bắt buộc; nhiều nơi không trả `usage` khi stream |
| Python, Next.js, ORM, Redis | Thêm ngôn ngữ hoặc dịch vụ mà bài này chưa cần |

---

## 2. Giả định ở chỗ đề chưa rõ

**Ban tổ chức đã trả lời:**

| Chỗ hỏi | Cách làm |
|---|---|
| Tin trùng | Gộp thành một tin, giữ bản cập nhật gần nhất, danh sách mã đã gộp và khoảng giá. Chỉ gộp khi rất chắc; giống một phần thì gắn nhãn "có thể trùng". Có test chống gộp nhầm |
| Giá cũ (quá 30 ngày) | Vẫn hiện, có nhãn, xếp thấp hơn. Không khẳng định "trong ngân sách". Tin nhắn nháp hỏi giá hiện tại, còn trống không, phí liên quan |

**Tự chọn:**

| Chỗ chưa rõ | Giả định |
|---|---|
| "Thứ 7 này" khi hôm nay là thứ 7 | Là hôm nay; hết giờ trống thì tính thứ 7 tuần sau. Ngày đã hiểu luôn hiện ra và sửa được |
| Vai `owner` là chủ nào | Phải nhập kèm `owner_id`; chỉ thấy số đầy đủ ở tin của chính mình |
| `guest` có được đặt lịch không | Có, vẫn qua thẻ xác nhận. Vai chỉ ảnh hưởng việc xem SĐT |
| Đăng nhập | Không có; mỗi vai là một user demo, đổi vai sang user khác thì huỷ thẻ đang chờ |
| `pet_policy: unknown` | Không tính là khớp; chỉ bổ sung khi có dưới 3 kết quả, kèm nhãn |
| Không có căn nào đúng ngân sách | Gợi ý căn vượt tối đa 5%, ghi rõ là vượt |
| "Căn mới" | Tin chưa có ở lần tìm trước, hoặc đăng sau lần đó |
| Quãng đường | Đường chim bay × 1,3, ghi là ước tính; xe máy 20 km/h |
| Chốt căn | Là đi tới đặt lịch xem. App không có bước chốt thuê, vì liên quan tới tiền và pháp lý |
| Đặt lịch, gửi tin | Mô phỏng: ghi DB và audit log, không gửi SMS hay email thật |

---

## 3. Tham số đã chốt

| Tham số | Giá trị |
|---|---|
| Xếp hạng khi có địa điểm mốc | 0,40 giá + 0,30 quãng đường + 0,15 diện tích + 0,15 độ mới |
| Xếp hạng khi không có mốc | 0,55 giá + 0,25 diện tích + 0,20 độ mới |
| Trừ điểm | Giá cũ −0,15; chưa rõ thú cưng −0,20 |
| Tự gộp tin | Cùng chủ, cùng số phòng, cách dưới 30 m, diện tích lệch tối đa 3%, không khác tầng hay mã căn |
| Tiêu chí thành `stale` | Sau 14 ngày |
| Token xác nhận hết hạn | 10 phút |
| Ngân sách mỗi lần gọi (vào/ra) | `nlu` 700/200, `composer` 900/450; cả kế hoạch cộng 20% dự phòng |
| Sắp vượt ngân sách | Từ 80%: viết ngắn lại. Từ 100%: dùng câu mẫu, không gọi model |

---

## 4. Đo được gì, đổi gì theo số đo

| Phép đo | Kết quả | Đã đổi |
|---|---|---|
| Model viết thẳng ngày/số so với viết lại cụm rồi code tính (gemini-3.5-flash-lite, 14 cụm × 3 lần) | 12, 13, 12 trên 14 so với **14/14 cả 3 lần** | Chọn cách viết lại |
| 50 hành trình nhiều lượt như người dùng thật, model claude-haiku-4.5 qua gateway | **10/50 đạt, 0 vi phạm cổng loại** | Sửa các lỗi tìm được: sai căn, sai ngày, tự thêm quận, thiếu thẻ đặt lịch… **Chưa đo lại bằng model thật sau khi sửa** |
| Chuỗi hành động ngẫu nhiên, hơn 100.000 bước, 17 luật cố định (ví dụ "không làm gì với căn đã thuê") | 0 vi phạm; cũng bộ này bắt được 3 loại lỗi trên code trước khi sửa | Giữ bảng điều kiện chung |

Hai bộ đo `scripts/journeys` và `scripts/nlu-eval` nằm trong repo, cách chạy ở README mục 4.

---

## 5. Hạn chế và hướng cải thiện

| Hạn chế | Ảnh hưởng | Hướng cải thiện |
|---|---|---|
| **Đọc nhanh bằng code có lúc bắt nhầm**: "giá 13 triệu có mắc không" bị hiểu là đổi ngân sách; "thường phải đặt cọc mấy tháng" bị hiểu là đòi đặt cọc | Trả lời lệch hoặc đổi tiêu chí ngoài ý muốn (có nút quay lại) | Chỉ xử lý khi hiểu trọn cả câu, còn lại đưa model; thêm nhãn "hỏi về cọc" khác với "đòi đặt cọc" |
| **Không huỷ hay dời được lịch đã xác nhận** | Đổi ngày thì tạo lịch mới, lịch cũ vẫn còn (app có báo) | Thêm hành động huỷ và dời, cũng qua thẻ xác nhận |
| `intent` và `goals` của model có thể trái nhau | Code phải chọn tin bên nào, mới xử lý các cặp hay gặp | Gộp thành một danh sách việc duy nhất rồi đo lại |
| Model quá tải hoặc hết hạn mức thì app không tự gọi lại | Lượt đó chạy chế độ rút gọn và có báo cho user | Chờ ngắn rồi gọi lại 1 lần với lỗi 429/503 |
| Không có key thì chỉ hiểu các cách nói phổ biến | "mười hai triệu", "đầu tuần" bị hỏi lại; "12h đêm" bị đọc thành 12:00 trưa | Sửa riêng "12h đêm"; các cách nói khác vẫn để model viết lại |
| Hai lịch xem trùng giờ chỉ được cảnh báo | User có thể đặt trùng | Gợi ý luôn giờ trống khác |
| Chỉ có bảng quận/huyện TP.HCM | Phường, đường, tỉnh khác chỉ khớp khi dữ liệu ghi giống hệt | Nạp bảng địa danh từ dữ liệu |
| Gộp tin trùng so từng cặp | Chậm dần khi có hàng chục nghìn tin; cách ghi căn lạ ("căn góc") không nhận ra | Chia theo ô toạ độ trước khi so |
| Đoạn so sánh do model viết chưa được kiểm hết | Đã chặn sai đơn vị, thiếu căn, SĐT; nhận xét khác vẫn có thể sai | Kiểm thêm các câu "rẻ nhất, gần nhất" với số do code tính |
| SĐT viết bằng chữ không nhận ra | "không chín không…" lọt qua bộ che | Thêm bước đổi chữ thành số trước khi quét |
| Dữ liệu mẫu quanh 17–27/12/2026 | Đặt giờ sau 27/12 thì hết giờ trống | Nạp dữ liệu khác bằng nút Nạp JSON |

---

## 6. Phần chưa hoàn thành, theo thứ tự ưu tiên

1. **Đo lại 50 hành trình bằng model thật** sau các bản sửa, rồi sửa tiếp theo kết quả.
2. **Nhật ký token từ nhà cung cấp thật** cho nhiệm vụ mẫu. Phụ lục B của ARCHITECTURE.md hiện là **số ước lượng**; gateway đã dùng để thử cộng thêm khoảng 2.000 token mỗi lần gọi nên không lấy làm số nộp.
3. **Siết phần đọc nhanh bằng code** (dòng đầu mục 5).
4. **Huỷ và dời lịch đã xác nhận.**
5. **Kế hoạch cho yêu cầu ngoài mẫu**: để model đề xuất, code kiểm bằng `validatePlan` sẵn có.
6. **Đặt cọc và thương lượng**: mới thiết kế ở ARCHITECTURE.md mục 5.3, luôn bị chặn khi chạy (đề không bắt buộc).

---

## 7. Cách đã dùng AI

- **Claude Code** tham gia phân tích đề, thiết kế, lập kế hoạch, viết code, test và tài liệu. Một số phần độc lập được giao cho nhiều agent làm song song trên nhánh riêng.
- **Người làm bài** duyệt thiết kế, chọn hướng ở các quyết định lớn (ví dụ dùng giá trị nói sau cùng, để model gắn nhãn thay vì so từ khoá), và tự dùng thử giao diện để tìm lỗi.
- Test được viết trước khi viết code. Mỗi phần việc để lại một ghi chú bàn giao trong `_specs/handover/`.
- Mọi tên, SĐT và chung cư trong dữ liệu đều là giả.
