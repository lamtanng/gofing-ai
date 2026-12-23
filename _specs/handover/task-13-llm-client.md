# Handover — Task 13: LLM client, kho key và đo token

**Trạng thái:** ✅ Xong

**Commits:**

| Commit | Nội dung |
|---|---|
| `575f6bc` | redact (`maskKey`, `sanitizeError`, `stripSecret`) |
| `94d884d` | usage (`parseUsage`, `estimateTokens`) |
| `5dd2e96` | keyStore |
| `08c2d40` | telemetry repo |
| `eb53d49` | client (`createLlm`) |

## Mục tiêu
Xử lý **cổng loại về API key và đo token**:
- Key chỉ nằm trong RAM backend, không bao giờ xuất hiện trong DB, log, lỗi, kết quả trả về.
- Request chỉ đi tới `{baseUrl}/chat/completions` mà user nhập.
- Mọi lần gọi model (kể cả lỗi, retry JSON mode, kiểm tra kết nối, mock) đều được ghi vào `llm_calls`.

## File
| File | Vai trò |
|---|---|
| `server/src/infra/llm/redact.ts` | `maskKey`, `sanitizeError`, `stripSecret` |
| `server/src/infra/llm/usage.ts` | `parseUsage` (usage provider, kể cả cached), `estimateTokens` (ký tự / 3.5) |
| `server/src/infra/llm/keyStore.ts` | `createKeyStore()`, `chatCompletionsUrl()`, type `LlmConfig`, `JsonMode`, `MaskedConfig`, `KeyStore` |
| `server/src/infra/repos/telemetry.ts` | `createTelemetry(db, opts?)`, `DEFAULT_TASK_ID`, type `Telemetry`, `StoredCall`, `TelemetryCtx` |
| `server/src/infra/llm/client.ts` | `createLlm(deps)`, type `LlmRequest`, `LlmResult`, `ConnectionTest`, `LlmDeps`, `Llm` |
| Test | `redact.test.ts` (7), `usage.test.ts` (5), `keyStore.test.ts` (9), `llm.test.ts` (23), `repos/telemetry.test.ts` (7) |

## Interface công khai
```ts
// keyStore.ts
createKeyStore(): {
  jsonMode: 'unknown' | 'yes' | 'no';               // reset về 'unknown' khi set/clear
  set(c: { baseUrl: string; model: string; apiKey: string }): void; // trim; throw 'invalid_base_url' | 'invalid_model' | 'invalid_api_key'
  get(): LlmConfig | null;                           // bản sao
  clear(): void;
  masked(): { baseUrl: string; model: string; apiKeyMasked: string; hasKey: boolean };
}
chatCompletionsUrl(baseUrl: string): string           // bỏ '/' cuối; nhận cả URL đã có /chat/completions

// telemetry.ts — sở hữu bảng llm_calls, turns và các key app_state: run_id, task_id, cache_hits
createTelemetry(db: Db, opts?: { now?: () => Date }): {
  record(r: LlmCallRecord): void;                    // thêm cột at = now().toISOString()
  calls(task_id?: string): StoredCall[];             // StoredCall = LlmCallRecord & { at }; theo thứ tự ghi
  ctx(): { run_id: string; task_id: string; turn: number };
  setTask(task_id: string): void;                    // throw 'invalid_task_id' nếu rỗng
  nextTurn(): number;                                // đếm theo từng task, bắt đầu từ 1
  finishTurn(ms: number): void;                      // ghi duration_ms cho lượt hiện tại
  durationMs(task_id: string): number;               // tổng duration_ms các lượt
  taskIds(): string[];                               // task có trong llm_calls hoặc turns
  cacheHit(agent: string): void;
  cacheHits(task_id?: string): number;               // không truyền → tổng mọi task
}
DEFAULT_TASK_ID = 'T1'

// client.ts
createLlm(deps: { fetch: typeof fetch; keys: KeyStore; telemetry: Telemetry; mock: (req: LlmRequest) => string;
                  perfNow?: () => number; timeoutMs?: number; newId?: () => string }): {
  call(req: LlmRequest): Promise<LlmResult>;
  testConnection(): Promise<{ ok: boolean; jsonMode: 'yes' | 'no'; error?: string }>;
}
LlmRequest = { agent; purpose; subtask_id?; system; user; max_tokens; json: boolean; retry_of? }
LlmResult  = { ok: true; text; call_id; call_ids: string[]; usage: { input; output; cached } }
           | { ok: false; error: string; call_id; call_ids: string[] }

// redact.ts
maskKey(k: string): string                    // > 10 ký tự → 'sk-…7890'; còn lại '••••'
sanitizeError(msg: string, secret?: string): string
stripSecret(text: string, secret?: string): string
```

## Hành vi của `llm.call`
- **Chưa có config:** gọi `deps.mock(req)`, ghi `usage_source: 'mock'`, `model: 'mock'`, 0 token. Mock throw thì trả `ok:false` và vẫn ghi log (`status: error`).
- **Có config:** `POST chatCompletionsUrl(baseUrl)`, header `authorization: Bearer <key>`, `redirect: 'error'`, `AbortSignal.timeout(20000)`. Body `{ model, messages:[system,user], max_tokens, temperature: 0, response_format? }`.
- **JSON mode:** gửi `response_format: {type:'json_object'}` khi `req.json` và `jsonMode !== 'no'`. Provider trả 400/415/422 với message chứa `response_format` hoặc `json` → ghi lần lỗi, gọi lại một lần không có `response_format` với `retry_of` = call_id lần đầu. Lần sau thành công → `jsonMode = 'no'`. Lần có JSON mode thành công → `jsonMode = 'yes'`.
- **Token:** usage của provider (cả `prompt_tokens_details.cached_tokens` hoặc `prompt_cache_hit_tokens`) → `provider`. Không có usage → `estimated` = ceil(ký tự/3.5) cho `system+user` và cho output.
- **Lỗi:** `http_<status>: <message provider>` (đã sanitize), `timeout`, `network_error: …`, `bad_response` (200 nhưng không có `choices[0].message.content`). Không bao giờ throw vì lỗi provider.
- **Ghi log** luôn chạy trước khi return, ở mọi nhánh. Không có `console.*` nào. Không lưu prompt, response, message lỗi vào DB (bảng không có cột cho chúng).
- **testConnection:** không có config → `{ ok:false, jsonMode:'no', error:'no_config' }`, không gửi request, không ghi log (vì không có lần gọi model nào). Có config → đặt lại `jsonMode='unknown'` rồi gọi qua `call()` với `agent:'settings'`, `purpose:'connection_test'`, `json:true`, `max_tokens:16`.

## Kiểm tra an toàn key (cách test)
- `llm.test.ts` → `key-leak sweep`: fake provider trả lại key ở **mọi chỗ** (message lỗi 401/500/400/422, body HTML, content của model, message của lỗi network, message của TimeoutError). Sau đó test kiểm tra không có key trong:
  - `JSON.stringify` và `util.inspect` của mọi kết quả trả về,
  - dump **toàn bộ dòng của mọi bảng** trong `ALL_TABLES`,
  - `tel.calls()`,
  - `inspect(client, {showHidden:true})`, `JSON.stringify(keys)`, `keys.masked()`.
  Test cũng kiểm tra mọi URL được gọi đều là URL đã cấu hình và số bản ghi = số request.
- Body request không chứa key (chỉ header có).
- `keyStore.test.ts`: key không lộ qua `JSON.stringify`/`inspect` của store; lỗi validate là mã cố định, không lặp lại input.
- Đã chạy thử mutation: bỏ `sanitizeError`/`stripSecret` trong client → 3 test leak fail như mong đợi.

## Test
| Lệnh | Kết quả |
|---|---|
| `npx vitest run server/src/infra/llm server/src/infra/repos/telemetry.test.ts` | **51 passed** |
| `npm test` | 170/170 |
| `npm run typecheck` | sạch |

## Lệch so với plan (rulings)
1. **Lần gọi lỗi vẫn tính input ước lượng.** *Đã quyết:* lỗi mà provider không trả usage (4xx, 5xx, timeout, network) → `usage_source: 'estimated'`, `input_tokens` = ước lượng prompt, `output_tokens: 0`. *Vì sao:* prompt đã đi ra ngoài; ghi thừa an toàn hơn ghi thiếu (đề phạt "bỏ sót lần gọi"). *Sai thì mất gì:* tổng token lỗi hơi cao hơn thực tế trong các lượt lỗi.
2. **Thêm `call_ids: string[]` vào kết quả `call()`.** *Vì sao:* khi fallback JSON mode chạy thì một `call()` sinh 2 bản ghi; agent (Task 14) cần biết hết để link `retry_of` và cộng token. `call_id` vẫn là lần cuối, đúng signature plan. *Sai thì mất gì:* không có, chỉ là trường thêm.
3. **Fallback JSON mode chỉ khi 400/415/422 và message nhắc `response_format`/`json`.** Lỗi 400 khác (ví dụ vượt context) không retry. *Sai thì mất gì:* provider từ chối JSON mode với message lạ sẽ không được retry → agent nhận lỗi, retry ở tầng agent (Task 14) vẫn còn, nhưng `jsonMode` không chuyển sang `no`.
4. **`redirect: 'error'`.** Không theo redirect để header `Authorization` không bao giờ đi tới host khác. *Sai thì mất gì:* provider dùng redirect (hiếm) sẽ báo lỗi network; user nhập đúng URL cuối là được.
5. **`chatCompletionsUrl` nhận cả URL đã có `/chat/completions`** (không nối thêm lần nữa). Ngoài plan, giúp giám khảo dán nhầm endpoint đầy đủ.
6. **`sanitizeError` không phân biệt hoa thường** và thêm `:`/`=` vào lớp ký tự (`/(sk|key|bearer)[-_:= A-Za-z0-9]{8,}/gi`), xoá cả dạng JSON-escape và URL-encode của key, cắt còn 300 ký tự **sau khi** đã xoá key. Chặt hơn plan; đổi lại một số message lỗi bị cắt chữ (ví dụ "key is invalid…" → "[REDACTED]…").
7. **Nội dung model trả về** chỉ bị xoá đúng chuỗi key (`stripSecret`), không áp regex, để không làm hỏng văn bình thường.
8. **`keyStore.set` bắt buộc `apiKey` không rỗng** và base URL là http(s). Provider không cần key (Ollama) thì nhập chuỗi bất kỳ.
9. **Telemetry dùng `app_state` qua `createAppStateRepo`** (không viết SQL vào bảng đó) cho `run_id`, `task_id`, `cache_hits` — vì schema không có bảng riêng cho cache hit. `run_id` dạng `YYYY-MM-DD-xxxxxxxx`, sinh lười và giữ qua restart; Reset xoá DB thì sinh run mới.
10. **`DEFAULT_TASK_ID = 'T1'`** khi giám khảo chưa đặt task. Chỉ là nhãn log.
11. **Thêm `durationMs(task_id)` và `taskIds()`** vào telemetry để Task 18 export không phải viết SQL vào `turns`/`llm_calls`.
12. **Cột `at`** của `llm_calls`/`turns.started_at` dùng giờ thực (`opts.now`, mặc định `new Date()`), không phải đồng hồ giám khảo. Muốn dùng clock giám khảo thì truyền `now`.

## Hạn chế
- `testConnection` không có config thì không ghi log (không có lần gọi model nào để ghi).
- `usage` trong kết quả chỉ là của lần thử cuối; token của lần thử JSON bị từ chối nằm trong `llm_calls` (lấy qua `call_ids`).
- Pino `redact` (spec §10) chưa có — thuộc Task 18 khi dựng Fastify.
- Không có cache ở tầng này; cache của agent là Task 14 (gọi `telemetry.cacheHit(agent)`).

## Task sau cần biết
- **Task 14:** mọi lần gọi model qua `llm.call`. Retry ở tầng agent truyền `retry_of: prev.call_id` và tăng `max_tokens`. Đếm lần gọi bằng `r.call_ids` (có thể là 2 cho một `call()`). Mock mode: `deps.mock(req)` nhận nguyên `LlmRequest`, nên mock có thể rẽ nhánh theo `req.agent` (rule parser / template). Dùng `extractJson` vì provider có JSON mode vẫn có thể bọc ```` ```json ````.
- **Task 17:** đầu lượt `telemetry.nextTurn()`, cuối lượt `telemetry.finishTurn(ms)`. `ChatResponse.turn`/`task_id` lấy từ `telemetry.ctx()`.
- **Task 18:**
  - `POST /api/settings/llm` → `keys.set(...)` trong try/catch; trả `keys.masked()`. Lỗi trả mã (`invalid_base_url`…), không lặp lại body.
  - `POST /api/settings/llm/test` → `llm.testConnection()`. `DELETE` → `keys.clear()`. `GET` → `keys.masked()`.
  - `POST /api/admin/task` → `telemetry.setTask`. Reset xoá DB thì `run_id`, `task_id`, `cache_hits` mất theo (đúng spec §17.7); **không** gọi `keys.clear()`.
  - Export: `telemetry.taskIds()`, `calls(task_id)`, `durationMs(task_id)`, `cacheHits(task_id)`; `provider_host = new URL(keys.get().baseUrl).host` hoặc `'mock'`. Đổi model → xoá cache agent.
  - Fastify logger nhớ `redact` cho `req.headers.authorization`, `req.body.apiKey`.

## Bổ sung sau khi hoàn thành (2026-12-23)
- **Ruling:** request luôn gửi `stream: false`.
  - *Vì sao:* 9router 0.6.2 coi thiếu `stream` là `true` và trả SSE, khiến `llm.call` báo `bad_response`.
  - *Sai thì mất gì:* provider nào từ chối trường này sẽ trả lỗi 400; đây là trường chuẩn của API kiểu OpenAI nên rủi ro thấp.
- **Test:** `npx vitest run server/src/infra/llm/llm.test.ts` → 26/26; `npm test` → 692/692. Chưa gọi thử với 9router thật (cần API key).
