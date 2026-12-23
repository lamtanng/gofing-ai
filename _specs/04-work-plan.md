# 04 — Các bước thực hiện (8 giờ)

Giả định stack A (Fastify + React/Vite + SQLite, 1 container) — chưa chốt; đổi stack chỉ ảnh hưởng Bước 0–1.

## Bước 0 — Chuẩn bị (0:00–0:30)
- [ ] Gửi câu hỏi Q2, Q3 cho BTC (trước mốc 1 giờ) — xem `02-clarifications-btc.md`.
- [ ] Cài Docker Desktop, kiểm tra `docker run hello-world`.
- [ ] Cài Ollama + model nhỏ có function calling (vd `qwen2.5:3b`) để test thật không tốn tiền.
- [ ] git init, khung monorepo `server/`, `web/`, `data/`, `docs/`.
- [ ] Khung `DECISIONS.md` + ghi sẵn các giả định đã chốt.

## Bước 1 — Thiết kế trên giấy (0:30–1:15)
- [ ] Schema: `listings`, `places`, `users`, `brief_criteria`, `sessions`, `messages`, `plans`, `subtasks`, `confirmations`, `audit_log`, `llm_calls`.
- [ ] Search Brief: tiêu chí (khu vực, ngân sách, số PN, thú cưng, mốc địa điểm, ngày/giờ xem) × `value/status/source/confirmed_at` + luật chuyển trạng thái.
- [ ] Tầng bộ nhớ: lượt (RAM) / phiên (N tin nhắn gần nhất + danh sách kết quả vừa hiện) / hồ sơ user (Brief, `seen_ids`, `last_search_at` — SQLite) / audit (append-only).
- [ ] Tầng rủi ro hành động: đọc / nháp / cam kết / tài chính; cổng tại module `actionGate`.
- [ ] Template DAG cho nhiệm vụ mẫu → JSON đầy đủ trường.
- [ ] Chiến lược token: từng lớp, ước lượng tiết kiệm, đánh đổi.
- [ ] Sơ đồ luồng (mermaid).

## Bước 2 — Lõi xác định + test (1:15–3:00) ⭐ ưu tiên số 1 (TDD)
- [ ] `normalize/money.ts`
- [ ] `normalize/date.ts` (theo "now" giám khảo đặt, +07:00)
- [ ] `privacy/phone.ts` — phát hiện, che `090****567`, kiểm quyền theo vai + `owner_id`
- [ ] `data/listingService.ts` — điểm duy nhất trả tin ra ngoài, luôn che theo vai
- [ ] `gate/confirmation.ts` — token = hash tham số, TTL, 1 lần, sửa → huỷ, audit
- [ ] `brief/stateMachine.ts` — missing/inferred/confirmed/stale, phát hiện mâu thuẫn
- [ ] `search/` — lọc, gộp trùng 3 mức (gộp / "có thể trùng" / khác; phone_hash; phủ quyết khi mã căn/tầng khác), giá cũ = chưa xác nhận ngân sách, chấm điểm, khoảng cách
- [ ] Test chống gộp nhầm (bắt buộc theo BTC)
- [ ] `clarify/` — 5 loại chưa rõ, chọn câu ưu tiên, nút bấm nhanh từ dữ liệu
- [ ] Test bảo mật: injection không đổi hành vi; guest không bao giờ thấy số đầy đủ

## Bước 3 — Lớp LLM + đo token (3:00–4:00)
- [ ] `llm/client.ts` — fetch OpenAI-compatible, key RAM, chỉ gửi base URL đã nhập, redact lỗi
- [ ] Mock mode khi chưa có key (`usage_source: "mock"`)
- [ ] `llm/meter.ts` — wrapper duy nhất ghi mọi lần gọi (task_id, turn, agent, subtask, purpose, in/out/cached, retry_of, latency); `estimated` khi thiếu usage
- [ ] Prompt NLU (câu + Brief tóm tắt → JSON patch + intent) và Composer (dữ liệu cấu trúc, không mô tả, không SĐT → trả lời / tin nháp)
- [ ] Parse JSON fallback + zod + retry ≤1
- [ ] Cache theo hash input

## Bước 4 — Orchestrator + Planner (4:00–5:00) ⭐ trọng tâm chấm
- [ ] Vòng lượt: chuẩn hoá code → NLU (chỉ khi cần) → cập nhật Brief → tự làm việc an toàn → phát hiện chưa rõ (≤1 câu) → Composer
- [ ] Planner: template DAG theo intent, kiểm acyclic, chạy song song nhánh độc lập, theo dõi ngân sách
- [ ] Replan 3 trigger: rỗng, slot không khớp, đổi tiêu chí
- [ ] Bước cam kết → dừng `needs_confirmation` → thẻ xác nhận

## Bước 5 — API + UI (5:00–6:30)
- [ ] API: chat, brief CRUD, confirm/execute, plan/log, settings, nạp JSON (2 chế độ), phiên mới, reset, đổi vai (+owner_id), đặt giờ, task_id, xuất nhật ký JSON
- [ ] Màn hình: Chat (thẻ tin, nút nhanh, thẻ xác nhận) · Search Brief · Plan + nhật ký (token vs ngân sách) · Cài đặt model (key che, test, xoá) · Thanh công cụ giám khảo

## Bước 6 — Dữ liệu mẫu + chạy thử (6:30–7:00)
- [ ] `data/sample.json` ≥20 tin: trùng (giá khác nhau), **2 căn khác nhau cùng chung cư/cùng môi giới (chống gộp nhầm)**, cặp "có thể trùng", giá cũ (có căn giá cũ dưới ngân sách), SĐT trong mô tả (nhiều dạng), ≥3 injection, places (Q1 + vài mốc)
- [ ] Chạy nhiệm vụ mẫu với Ollama, xuất nhật ký token mẫu, tối ưu prompt
- [ ] Rà cổng loại: soi API response, grep log tìm key/số đầy đủ, thử tái dùng token xác nhận, thử sửa tham số

## Bước 7 — Đóng gói + tài liệu (7:00–7:30)
- [ ] Dockerfile multi-stage + docker-compose; test từ clone sạch
- [ ] README (< 5 phút để chạy, nhập key ở đâu, chạy test)
- [ ] Hoàn thiện ARCHITECTURE.md (+ phụ lục JSON plan, nhật ký mẫu)
- [ ] Hoàn thiện DECISIONS.md (giả định, cách dùng AI, phần thiếu + ưu tiên)

## Bước 8 — Dự phòng (7:30–8:00)
- [ ] Fix lỗi, chạy lại toàn bộ test + nhiệm vụ mẫu
- [ ] Nộp zip hoặc link GitHub

> Tài liệu viết dần sau mỗi bước. Nếu trễ: cắt độ trau chuốt UI (Bước 5) trước, **không cắt Bước 2**.
