# Handover — trạng thái các task

Mỗi task có một file `task-NN-<slug>.md`: mục tiêu · file tạo/sửa · interface công khai · test (lệnh + kết quả) · lệch so với plan (ruling) · hạn chế/TODO · điều task sau cần biết.

| Task | Nội dung | Trạng thái | Test | Handover |
|---|---|---|---|---|
| 1 | Khung monorepo + hợp đồng chung | ✅ Xong | `npx vitest run shared/src/contracts` → 11/11 | [task-01](task-01-scaffold-contracts.md) |
