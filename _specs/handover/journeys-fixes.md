# Sửa 15 lỗi tìm được từ 50 hành trình

**Mục tiêu:** sửa các lỗi trong `journeys-real-model.md` (lỗi 1–9 của bảng) cùng 6 lỗi đọc thêm từ transcript, theo nguyên tắc "model đề xuất, code đối chiếu với câu gốc rồi mới quyết". Lỗi 10 của bảng (huỷ lịch, xem lịch đã đặt, "bạn nhớ gì về mình", lọc theo tiện nghi, SĐT chủ nhà, kinh nghiệm thuê nhà) là tính năng mới, **chưa làm**.

## Lỗi đã sửa

| # | Lỗi | Sửa ở đâu |
|---|---|---|
| 1 | Xin đặt lịch mà không ra thẻ | `reconcile` tự đọc ngày và yêu cầu đặt lịch từ câu; `runGoals` có nhánh "chỉ đổi ngày/giờ xem" → đặt cho căn câu nói tới, không tìm lại |
| 2 | Đổi ngày, thẻ giữ ngày cũ | Ngày nói thẳng trong câu luôn là `explicit` → câu hỏi cũ/mới → luồng huỷ thẻ, làm thẻ mới sẵn có |
| 3 | Mã tin ("căn L012") không ra đúng căn | `reconcile` so từng từ với id tin đang có (không hard-code dạng mã); `planFlow` nhận target `id:` |
| 4 | "Căn 1" ra căn thứ 2 | Số thứ tự đọc từ câu (`ruleParse`), đè `index` của model; prompt chỉ còn một cách đếm |
| 5 | Đã có ngày mà vẫn hỏi ngày | `normalizePatch` bỏ `vague` của key đã đọc được giá trị |
| 6 | Báo "Chưa có căn nào khớp" khi thật ra thiếu căn đích | `planFlow`: không có căn đích → hỏi chọn căn; thiếu ngày → hỏi ngày |
| 7 | "Trừ Quận 7" lại tìm Quận 7 | `excludedAreas` + `exclude_areas` của model; áp thành danh sách quận còn lại |
| 8 | Model tự thêm quận | `value` của khu vực chỉ dùng khi cụm gốc không có tên quận nào |
| 9 | Thú cưng hiểu sai ("được không", "cho" = "chó", "cat") | `pet()` trong `normalizePatch`; model có thể gửi `value` cat/dog/both/none |
| 10 | "4 người…, 3 phòng ngủ" ra 4 phòng | Số đứng trước "phòng/PN" thắng số người |
| 11 | Nói 7 căn, hiện 1 | `rank:N` chỉ giữ khi câu nêu đúng số đó |
| 12 | Câu hỏi không có nút | `pickQuestion` bỏ câu hỏi `vague_value` không có lựa chọn; thú cưng, khu vực, số phòng có nút thật |
| 13 | "10.2 tỷ" thay vì triệu | Composer nhận `price: "10,2 triệu"`; bộ kiểm tra loại câu có "tỷ" khi không căn nào giá tỷ |
| 14 | So sánh sai số (58 m² "rộng hơn" 60 m²) | `composerFacts` gửi sẵn căn rẻ nhất, rộng nhất, gần nhất. **Chỉ giảm, không chặn được hết** |
| 15 | Hỏi tin mới ra tin cũ | Xét `new_listings` trước nhánh tìm kiếm; `asksForNew` nhận thêm cách hỏi, câu ngắn tốn 0 token |

Sửa kèm, gặp khi chạy lại kịch bản: câu hỏi về một căn không đổi tiêu chí đã lưu; chọn lại một phần các quận đã chốt không bị hỏi cũ/mới; rule parser hiểu "căn 2 có thang máy không?", "nhắn chủ nhà", "căn đầu tiên", "tuần tới", tên thứ tiếng Anh; "hỏi chủ nhà bớt còn 9 triệu" bị chặn như trả giá.

## File

- Tạo: `server/src/core/nlu/exclude.ts`, `server/src/core/nlu/reconcile.ts` (cùng test).
- Sửa: `shared/src/contracts/nlu.ts`, `shared/src/normalize/date.ts`, `server/src/core/nlu/{normalizePatch,ruleParse,fastpath}.ts`, `server/src/core/clarify/pick.ts`, `server/src/core/reply/copy.ts`, `server/src/app/agents/{composer,prompts}.ts`, `server/src/app/orchestrator/turn.ts` (cùng test).
- Tài liệu: `ARCHITECTURE.md`, `DECISIONS.md` (§2, §5, §7), `_specs/06-design.md`, `docs/sample-token-log.estimated.json`.

## Interface công khai

- `reconcile(nlu, text, { lastResults, listingIds, places, booking }) → { nlu, named? }`: thuần, chạy ngay sau `runNlu`. `named` là id tin mà câu gọi tên.
- `excludedAreas(text) → string[]`.
- `normalizePatch(...)` trả thêm `exclude: string[]`.
- `asksForNew(text) → boolean` (`fastpath.ts`).
- `composerFacts(views) → { cheapest?, largest?, nearest? } | undefined`.
- Contract: `NluOutput.exclude_areas?`, `patch[].value` nhận thêm `cat|dog|both|none`, `ComposerCard.price: string` (thay `price_tr`), `ComposerInput.facts?`.

## Test

- `npm test` → 69 file, **815 test pass**; `npm run typecheck` sạch.
- `MOCK=1 node --import tsx scripts/journeys/run.ts` (không gọi model): **11/50 → 17/50**, kỳ vọng trượt 112 → 79, 0 lỗi cổng loại, không hành trình nào tệ đi.
- **Chưa chạy lại với model thật** (cần key). Mốc cũ là 10/50. Lệnh ở `journeys-real-model.md`. Không đoán trước con số; 5 hành trình (D05, E01, F02, G02, G04) cần tính năng chưa có nên chắc chắn chưa đạt.

## Lệch so với plan/design (ruling)

1. **Câu gốc thắng model** (`reconcile`). Vì sao: model nhỏ trả sai chỉ số, bỏ sót ngày, tự thêm `rank:1`. Sai thì mất gì: rule đọc nhầm một câu lạ sẽ đè cách hiểu đúng của model; đã giới hạn ở mẫu rất rõ.
2. **Thu hẹp khu vực không hỏi cũ/mới** (lệch design §8.4). Vì sao: thu hẹp không mâu thuẫn với điều đã chốt, hỏi lại chỉ làm chậm. Sai thì mất gì: user lỡ lời bị thu hẹp ngay, sửa bằng nút Sửa hoặc nói lại.
3. **Chỉ nói ngày xem thì không tìm lại**, và chỉ tự chọn "căn tốt nhất" khi user nói vậy hoặc vừa tìm trong cùng câu. Sai thì mất gì: thêm một câu hỏi "căn nào?" thay vì thẻ cho căn đầu danh sách.
4. **Prompt dài hơn**: nlu ước lượng 388 → 457 token input, composer 294 → 348 (nhiệm vụ mẫu 682 → 805, ngân sách 1920). Test trần prompt nlu nâng 350 → 420.
5. **"đặt lịch/hẹn xem/book" trong câu luôn sinh mục tiêu đặt lịch**, trừ khi đi sau "huỷ/bỏ/đừng/khoan/chưa/không/đã" hoặc model gắn nhãn chuyện phiếm, hỏi về căn. Sai thì mất gì: một thẻ chờ xác nhận thừa; không có gì được đặt khi chưa bấm.

## Hạn chế

- Loại trừ quận chỉ bắt các từ phổ biến; lưu thành danh sách quận còn lại đang có tin (tin ở quận mới sau này không tự vào).
- Đang có khu vực đã chốt mà nói "trừ X" với X không nằm trong đó: không đổi gì (đã thoả).
- So sánh số liệu vẫn do model viết.
- Mã tin chỉ được nhận khi có cả chữ và số, và phải là tin đang hoạt động.

## Task sau cần biết

- Chạy lại 50 hành trình với model thật rồi cập nhật bảng trong `journeys-real-model.md`.
- Nên có thêm bộ câu **mới** (chưa dùng để sửa) để đo tỷ lệ thật; số 17/50 ở chế độ giả lập chỉ nói về rule parser.
- Worktree muốn chạy test phải có `node_modules/@gofind/*` trỏ vào chính nó, nếu không code server sẽ dùng `shared` của bản chính.
