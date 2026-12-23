# Handover — Task 14: Hiểu câu (rule + nlu) và soạn văn (composer)

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `2f963dd` | extractJson |
| `64fd098` | fastpath |
| `ba47759` | prompts |
| `c29fe37` | cache |
| `64e8a2b` | composer |
| `5ee6d62` | ruleParse |
| `d0f2066` | normalizePatch |
| `877f9c3` | call_ids |
| `f4d03a2` | nlu |
| `ef34c83` | mock |
| `8d49366` | copy |

## Mục tiêu
Hiểu tin nhắn của user với ít token nhất, và soạn so sánh kèm tin nhắn cho chủ nhà mà model không thể lách các luật an toàn.

## File
| File | Vai trò |
|---|---|
| `server/src/core/nlu/fastpath.ts` | `fastPath(text, {lastResults, pendingQuestion?})`: xử lý câu ngắn, mẫu chặt, 0 token |
| `server/src/core/nlu/ruleParse.ts` | `ruleParse(text): NluOutput`: hiểu câu không cần model, cũng là fallback của nlu |
| `server/src/core/nlu/normalizePatch.ts` | `normalizePatch(nlu, now, places)`: **nơi duy nhất** chuyển cụm thô thành giá trị Brief |
| `server/src/core/nlu/spans.ts` | `foldSameLength`, `canonicalText`: bỏ dấu nhưng giữ nguyên độ dài để cắt cụm gốc |
| `server/src/app/agents/types.ts` | `LlmRequest`, `LlmResponse`, `LlmLike`, `idsOf`: khớp cấu trúc với `llm.call` của Task 13 |
| `server/src/app/agents/extractJson.ts` | Lấy JSON từ fence, văn xuôi hoặc JSON thuần |
| `server/src/app/agents/prompts.ts` | `NLU_SYSTEM`, `COMPOSER_SYSTEM`, `MAX_TOKENS`, `wrapData` |
| `server/src/app/agents/cachedLlm.ts` | `createCachedLlm(llm, onHit)`: cache trong RAM đứng trước `llm.call` |
| `server/src/app/agents/nlu.ts` | `runNlu(llm, {text, briefSummary, recent})` |
| `server/src/app/agents/composer.ts` | `toComposerCard`, `sanitizeField`, `validateComposer`, `templateComposer`, `runComposer` |
| `server/src/app/agents/mock.ts` | `mockResponder(req)`: chế độ chưa có key, chạy offline |
| `server/src/app/agents/testkit.ts` | `llmReturning`, `llmSpy`, `llmFailing`: chỉ dùng cho test |

## Quy tắc chính
**fastPath**
- **Chọn căn:** "căn thứ N", "căn số N", "căn đầu tiên", "căn cuối", và chỉ khi N nằm trong `lastResults`. "Thứ 2" ở nghĩa ngày trong tuần không bao giờ bị hiểu là chọn căn.
- **Hỏi tin mới:** "có căn/tin mới không".
- **Sửa đúng 1 tiêu chí:** ngân sách (max hoặc min), khu vực, số phòng ngủ, ngày xem, giờ xem.
  - Cụm `raw` được cắt từ văn bản gốc và phải qua normalizer kiểm tra.
  - Câu ghép (có "rồi", "và", dấu phẩy…) trả về null.
- **Trả lời câu hỏi đang chờ:** khớp theo label hoặc value của lựa chọn, không phân biệt dấu.

**ruleParse**
- **Mốc địa điểm** (`places_raw`): cụm đứng sau tới/đến/gần/cách. Các trường hợp sau **không** bị tính là "tới":
  - "tối" và "tối đa" khi có dấu.
  - "toi da" khi không dấu.
- **Khu vực:**
  - Lấy cụm đứng sau ở/tại/khu.
  - Nếu không có cụm như vậy thì tìm khu vực ở phần còn lại của câu, trừ phần là mốc địa điểm.
- **Tiền:** hiểu các qualifier, khoảng giá và cách viết `12tr5`.
  - `62m2` không phải là tiền.
  - Số lẻ sau "triệu" (kiểu "12 triệu 5") chỉ được tính khi nó đứng cuối cụm.
- **Chữ "mot" khi không dấu:** "mốt" (ngày kia) chỉ được nhận khi có dấu, vì "một" (số 1) cũng thành `mot` khi bỏ dấu.
- **Goals:** `search`, `rank:N`, `compare`, `distance:landmark`, `book:best|ref:N`, `draft_message:best|ref:N`, `new_listings`.

**normalizePatch**
- Giá trị không chuẩn hoá được thì đưa vào `vague`, không đoán.
- "Cuối tuần" được đưa vào `vague` để hỏi lại user chọn T7 hay CN.
- Mốc địa điểm lạ đưa vào `noDataPlaces`.
- Cụm giờ ghi riêng được ưu tiên hơn giờ nằm trong cụm ngày.
- Giữ nguyên `mode` (explicit/inferred) để state machine quyết định.
- Format giá trị:

  | Tiêu chí | Giá trị |
  |---|---|
  | `areas` | `string[]` tên chuẩn |
  | `budget_*` | số VND |
  | `pet` | `cat`, `dog`, `both`, `none` |
  | `viewing_date` | `YYYY-MM-DD` |
  | `viewing_time` | `'HH:mm'` hoặc `[from, to]` |
  | `landmark` | `place_id` |

**Agents**
- **Gửi gì cho model:** user message luôn là `<data>JSON</data>`. `wrapData` escape ký tự `<` và `>` để text không đóng được khối `<data>` sớm. Composer chỉ nhận `ComposerCard`, không bao giờ nhận title, description, địa chỉ hay SĐT. Chuỗi lấy từ tin đăng bị bỏ ký tự điều khiển và `<>`, rồi cắt còn 40 ký tự.
- **Output không hợp lệ:** retry 1 lần với `max_tokens × 1.5` và `retry_of`. Vẫn không hợp lệ thì fallback: nlu dùng `ruleParse`, composer dùng `templateComposer`.
- **Lỗi từ provider:** fallback ngay, không retry.
- **Kiểm tra output của composer:**
  - Có đủ mọi id.
  - Có `{{slot}}`.
  - Có đủ các ý trong `ask`.
  - Không có dãy từ 9 chữ số trở lên.
  - Đúng giới hạn độ dài.
  - Không có "trong ngân sách" nếu có tin bị stale.
- **Cache:**
  - Key là `sha256(agent, system, user, max_tokens)`.
  - Chỉ cache lần gọi đầu thành công. Lần retry sẽ xoá entry của lần gọi đầu.
  - Trúng cache thì trả `call_ids: []` và gọi `onHit`.
- **`call_ids`:** báo đủ mọi lần gọi đã ghi log. Khi fallback JSON-mode của Task 13 chạy, một lần gọi sinh 2 dòng log.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/core/nlu server/src/app/agents` | 78 passed (fastpath 27, ruleParse 11, normalizePatch 9, extractJson 4, prompts 4, cache 4, composer 10, nlu 6, mock 3) |
| `npm test` | 581/581 |

Toàn bộ test trong plan được giữ nguyên văn. Hai test sau được kiểm chứng thêm bằng mutation:
- test trích `call_ids` của composer
- test "extra" của Task 6

## Lệch so với plan (rulings)
1. **Tách file test theo module.** Không gộp chung `agents.test.ts`.
2. **Cache là wrapper `createCachedLlm(llm, onHit)`.** `runNlu` vẫn giữ chữ ký `(llm, i)`. Task 17 nối `onHit` vào `telemetry.cacheHit` và gọi `clear()` khi import, reset hoặc đổi model.
3. **Thêm `mockResponder`.** Dùng cho chế độ chưa có key. Vẫn đi qua `llm.call` nên vẫn được đo token.
4. **Agents dùng interface cấu trúc `LlmLike`** thay vì import trực tiếp từ infra. Ranh giới app → infra không bị dính, và test chạy được bằng fake llm.
5. **`ruleParse` tìm được khu vực cả khi câu không có "ở"/"tại".** Ví dụ "tìm nhà Bình Thạnh 2pn". Plan chỉ lấy khu vực đứng sau "ở".
6. **`normalizePatch` có thể đổi key.** `budget_max_vnd` có cận dưới (như "từ 10 triệu trở lên") sẽ thành `budget_min_vnd`. Với "khoảng X", lấy cận trên (+10%).
7. **Câu chữ của template composer đã nằm trong `copy.ts`** (các key `composer_*`).

## Hạn chế
- `ruleParse` chỉ lấy một giá trị đầu tiên cho mỗi tiêu chí.
- `ruleParse` không hiểu câu phủ định phức tạp ("không cần ở Quận 1").
- "can gio" khi không dấu có thể bị hiểu là huyện Cần Giờ (theo hạn chế đã ghi ở Task 7).

## Task sau cần biết
- **Task 16 và 17, luồng xử lý một lượt:**
  1. `scrubPii(text)`
  2. `fastPath`
  3. Nếu fast path trả null: `runNlu(cachedLlm, …)`
  4. `normalizePatch(output, clock.now(), svc.places())`
  5. `applyPatch`
- **Câu hỏi khi có `noDataPlaces`:** dùng `COPY.no_place`.
- **Composer:** `runComposer(cachedLlm, { top: views.map(toComposerCard), best, owner_name, ask }, { compact: budget.pressure() !== 'ok', subtask_id })`. Khi `pressure === 'exhausted'`, gọi thẳng `templateComposer` và đánh dấu subtask `degraded`.
- **Task 18:** `createLlm({ …, mock: mockResponder })`.

## Bổ sung sau khi hoàn thành (2026-12-23)
- **Lỗi đã sửa:** "thủ đức bình thạnh" (không có dấu ngăn) chỉ giữ quận đầu. Giờ giữ mọi quận trong cụm.
- **Interface:** `NluOutput.patch[].value?: number | string[]` (sai định dạng thì bỏ trường này, không gọi lại model); `normalizePatch` trả thêm `guessed: BriefKey[]`.
- **Ruling (user duyệt):** model gửi kèm `value` cho khu vực và ngân sách; code đọc được `raw` thì lấy của code, không thì dùng `value` như giả định.
  - *Vì sao:* rule không hiểu "chục triệu", "Thảo Điền".
  - *Sai thì mất gì:* user bấm Sửa một lần; giá trị đã chốt không bị ghi đè mà được hỏi lại.
- **Test:** `npm test` → 705/705; `npm run typecheck` sạch.
- **Hạn chế:** code và model ra số tiền khác nhau thì lấy số của code, không hỏi lại ("10tr hoặc 12tr" → 10 triệu). Chưa thử prompt mới với model thật.
