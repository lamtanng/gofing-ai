# Hỏi đúng chỗ chưa rõ (mục 3 của đề)

**Mục tiêu:** rà mục 3 của đề bằng 14 tình huống trên Gemini và 49 mẫu tiền/ngày/giờ, sửa 8 chỗ sai.

| # | Trước | Sau |
|---|---|---|
| 1 | "ok căn đó" khi chưa xem căn nào → chọn bừa | Hỏi căn nào |
| 2 | 31/2 → `2027-02-31` | Báo không xác định được, hỏi ngày |
| 3 | `18:00`, "9 rưỡi", "kém 15" không đọc được | Đọc được |
| 4 | "Cuối tuần" có nút thứ 3 | Chỉ thứ 7, chủ nhật còn slot |
| 5 | "10 hay 13 triệu" → hỏi 12 hay 13 | Nút 10, 13, giữ 12 |
| 6 | Nút ngân sách lấy từ toàn kho | Lấy từ các căn khớp tiêu chí đã biết |
| 7 | "mười hai triệu rưỡi", "ba bữa nữa" không hiểu, hoặc model tự ra số | Model viết lại bằng chữ số, code tính |
| 9 | "Bình Thạnh hoặc Phú Nhuận" mất một khu vực khi model tách thành hai mục | Gộp mọi mục khu vực |
| 8 | `prune` có trong tài liệu nhưng chưa nối | Đã nối: hỏi câu loại được nhiều căn nhất |

**Interface:** `NluOutput.patch[].plain?`; `normalizePatch` trả thêm `rewritten`; `BriefPatchItem.alt?`, `pending_conflict.alt?`, `resolveConflict(..., 'alt')`; `undecidedAmounts(text)` trả hai mức; `value` dạng số không còn được nhận.

**Test:** `npx vitest run server shared` → 883/883, web 69/69, typecheck sạch. `MOCK=1` 50 hành trình: 18/50, 0 vi phạm cổng loại.

**Hạn chế**
- Số đo với model là mẫu nhỏ, một model (gemini-3.5-flash-lite). Chưa chạy lại 50 hành trình với model thật.
- "ừm thì sao nhỉ" được coi là chuyện phiếm: app giới thiệu, không hỏi muốn làm gì.
- Không có key thì cụm khó đọc bị hỏi lại.
