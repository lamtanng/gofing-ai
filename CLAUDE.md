@AGENTS.md

## Riêng cho Claude Code

- Đang triển khai theo `_specs/08-implementation-plan.md` bằng skill `superpowers:executing-plans`. Sổ theo dõi tiến độ nằm ở `.superpowers/sdd/08-implementation-plan/progress.md` (git không theo dõi thư mục này).
  - Task nào đã có dòng `Task N: complete` là đã xong, **không làm lại**.
  - Sau khi context bị nén, tin vào sổ tiến độ và `git log` hơn là trí nhớ.
- Khi bắt đầu một task, chạy `task-start`, đọc brief rồi mới làm. Khi kết thúc, chạy `task-done` với lệnh test của task.
- Output dài (npm install, toàn bộ test) thì ghi ra file trong `.superpowers/` rồi đọc phần cuối, để đỡ tốn context.
- Lệnh chạy lâu như `npm install` hay `docker build` thì chạy nền bằng `run_in_background`.
