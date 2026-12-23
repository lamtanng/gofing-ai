# Quãng đường tới nhiều nơi, nhãn giá cũ, giờ không trống, lỗi gọi model

**Mục tiêu:** sửa các lỗi user gặp khi test tay ngày 23/12/2026 với Gemini. Nguyên tắc user chốt: model đọc câu và đưa ra danh sách, code tra và tính.

| Lỗi | Gốc | Sửa |
|---|---|---|
| "tới quận 1 hoặc thủ đức": bỏ luôn quận 1 vì Thủ Đức thiếu dữ liệu; "quận 1 hoặc sân bay": im lặng bỏ sân bay | Chỉ dùng địa điểm đầu tiên | `normalizePatch` trả `places` (mọi nơi có dữ liệu); `distanceText` viết một câu cho mỗi nơi; nơi thiếu dữ liệu báo sau |
| Hỏi quãng đường làm đổi mốc tìm nhà đã lưu | Mọi địa điểm đều ghi vào Brief | Câu hỏi quãng đường ghi `inferred`, không đè mốc đã chốt |
| "so với quận 1 đi" → đổi khu vực tìm nhà | Model đọc là nơi muốn ở | Thêm một ví dụ vào prompt: 0/3 → 3/3 lần với câu chữ cuối cùng, trên gemini-3.5-flash-lite |
| Chọn căn, đặt lịch, soạn tin mất nhãn "Giá có thể đã thay đổi"; tin nhắn không hỏi giá hiện tại (trái phản hồi BTC câu 2) | `toView` không tính nhãn | `viewOf` tính nhãn giá cũ, ngân sách, thú cưng cho mọi đường |
| "T7 18h đc k" → hỏi lại "mấy giờ?" | Thiếu giờ và giờ không trống dùng chung câu hỏi | Nói rõ giờ đó không trống, nút là các khung còn trống ngày đó và ngày kế tiếp |
| "căn của chị Ngọc" → chọn bừa căn; "T7 18h" → nhảy sang căn 1 | Tin chỉ số model đoán | `reconcile`: tên chủ nhà tra trong các căn đang hiện; tham chiếu phải là chữ có trong câu và không phải ngày giờ |
| Gọi model hỏng mà im lặng, log không có lý do | `runNlu` không báo | Notice "đang dùng chế độ rút gọn"; bảng `llm_call_errors` lưu **mã lỗi** (`http_503`), không lưu chữ của provider |

**Test:** `npx vitest run server shared` → 813/813, web 68/68, typecheck sạch.

**Hạn chế**
- 9router/Gemini trả 503 khi gọi dồn dập (khoảng 15–20 lần liên tiếp). App lùi về bộ luật, chưa tự gọi lại.
- Hỏi một lúc nhiều nơi thì chỉ có câu quãng đường, không kèm đoạn so sánh của composer.
- Tên chủ nhà phải gõ đủ như trong tin ("chị Ngọc"); hai chủ trùng tên trong danh sách thì app hỏi lại.
- Số đo prompt là mẫu nhỏ (1–3 lần mỗi câu), chưa chạy lại 50 hành trình.
