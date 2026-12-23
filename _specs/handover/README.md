# Handover — trạng thái các task

Mỗi task có một file `task-NN-<slug>.md`: mục tiêu · file tạo/sửa · interface công khai · test (lệnh + kết quả) · lệch so với plan (ruling) · hạn chế/TODO · điều task sau cần biết.

| Task | Nội dung | Trạng thái | Test | Handover |
|---|---|---|---|---|
| 1 | Khung monorepo + hợp đồng chung | ✅ Xong | `npx vitest run shared/src/contracts` → 11/11 | [task-01](task-01-scaffold-contracts.md) |
| 2 | Chuẩn hoá tiền tiếng Việt (+ fold) | ✅ Xong | `npx vitest run shared/src/normalize` → 25/25 | [task-02](task-02-money.md) |
| 3 | Chuẩn hoá ngày giờ tiếng Việt | ✅ Xong | `npx vitest run shared/src/normalize/date.test.ts` → 31/31 | [task-03](task-03-date.md) |
| 4 | Che SĐT + lọc PII | ✅ Xong | `npx vitest run server/src/core/privacy` → 25/25 | [task-04](task-04-privacy.md) |
| 5 | SQLite, repos, actionGate | ✅ Xong | `npx vitest run server/src/infra` → 22/22 | [task-05](task-05-db-gate.md) |
| 6 | listingService + nạp dữ liệu | ✅ Xong | `npx vitest run server/src/infra/listings` → 15/15 (+features 5, repo 1) | [task-06](task-06-listings.md) |
| 10 | State machine Search Brief + repo | ✅ Xong (agent song song) | `npx vitest run server/src/core/brief server/src/infra/repos` → 35/35 | [task-10](task-10-brief.md) |
| 11 | Phát hiện chỗ chưa rõ, chọn câu hỏi, copy | ✅ Xong (agent song song) | `npx vitest run server/src/core/clarify server/src/core/reply` → 28/28 | [task-11](task-11-clarify.md) |
