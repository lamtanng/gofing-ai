import { randomUUID } from 'node:crypto';
import type { UsageSource } from '@gofind/shared/contracts';
import type { Telemetry } from '../repos/telemetry';
import { chatCompletionsUrl, type JsonMode, type KeyStore, type LlmConfig } from './keyStore';
import { sanitizeError, stripSecret } from './redact';
import { estimateTokens, parseUsage, type Usage } from './usage';

export type LlmRequest = {
  agent: string; purpose: string; subtask_id?: string; system: string; user: string; max_tokens: number; json: boolean;
  retry_of?: string;
};
/** `call_ids` lists every attempt this call recorded (2 when the JSON-mode fallback ran); `call_id` is the last one. */
export type LlmResult =
  | { ok: true; text: string; call_id: string; call_ids: string[]; usage: Usage }
  | { ok: false; error: string; call_id: string; call_ids: string[] };
export type ConnectionTest = { ok: boolean; jsonMode: 'yes' | 'no'; error?: string };

export type LlmDeps = {
  fetch: typeof fetch;
  keys: KeyStore;
  telemetry: Telemetry;
  /** Used when no provider is configured; recorded with usage_source "mock" and 0 tokens. */
  mock: (req: LlmRequest) => string;
  /** Monotonic ms clock for latency (default performance.now). */
  perfNow?: () => number;
  timeoutMs?: number;
  newId?: () => string;
};

const TIMEOUT_MS = 20_000;
const JSON_REJECT_STATUS = new Set([400, 415, 422]);
const JSON_REJECT_MSG = /response[_ ]?format|json/i;
/** Error text that names no cause (some providers answer an unknown field with a bare 400). */
const GENERIC_MSG = /^(?:|bad request|invalid request|invalid argument|unprocessable entity|unsupported media type|http_?\d{3}|\{\})\.?$/i;

type Attempt = { result: LlmResult; jsonRejected: boolean };

const tryParse = (raw: string): any => { try { return JSON.parse(raw); } catch { return null; } };
function providerMessage(parsed: any, raw: string): string {
  const e = parsed?.error;
  if (typeof e?.message === 'string') return e.message;
  if (typeof e === 'string') return e;
  if (typeof parsed?.message === 'string') return parsed.message;
  return raw.slice(0, 300);
}
function errorText(e: unknown): string {
  const err = e as { message?: unknown; cause?: { message?: unknown; code?: unknown } };
  return [err?.message, err?.cause?.code, err?.cause?.message].filter((x) => typeof x === 'string' && x).join(' ');
}
const isTimeout = (e: unknown) => ['TimeoutError', 'AbortError'].includes((e as { name?: string })?.name ?? '');

/**
 * The single gateway to the model. Every attempt (success, error, JSON-mode fallback, connection test, mock) is
 * recorded through `telemetry.record` before returning. Never throws for provider problems; error strings are
 * always sanitized. Requests go only to `{baseUrl}/chat/completions` of the configured provider; redirects refused.
 */
export function createLlm(deps: LlmDeps) {
  const perfNow = deps.perfNow ?? (() => performance.now());
  const newId = deps.newId ?? (() => `c-${randomUUID()}`);
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;

  function log(req: LlmRequest, call_id: string, f: {
    model: string; status: 'ok' | 'error'; usage: Usage; source: UsageSource; latency: number; retry_of?: string; error?: string;
  }) {
    const c = deps.telemetry.ctx();
    deps.telemetry.record({
      call_id, run_id: c.run_id, task_id: c.task_id, turn: c.turn, agent: req.agent, subtask_id: req.subtask_id ?? null,
      purpose: req.purpose, input_tokens: f.usage.input, cached_input_tokens: f.usage.cached, output_tokens: f.usage.output,
      usage_source: f.source, retry_of: f.retry_of ?? null, latency_ms: f.latency, model: f.model, status: f.status,
      ...(f.error && { error_code: /^(?:http_\d{3}|[a-z_]+)/.exec(f.error)?.[0] ?? 'unknown' }), // the code only: the rest is provider text
    });
  }

  function mockCall(req: LlmRequest): LlmResult {
    const call_id = newId();
    const t0 = perfNow();
    let result: LlmResult;
    try {
      result = { ok: true, text: deps.mock(req), call_id, call_ids: [call_id], usage: { input: 0, output: 0, cached: 0 } };
    } catch (e) {
      result = { ok: false, error: sanitizeError(`mock_error: ${errorText(e)}`), call_id, call_ids: [call_id] };
    }
    log(req, call_id, { model: 'mock', status: result.ok ? 'ok' : 'error', usage: { input: 0, output: 0, cached: 0 },
      source: 'mock', latency: perfNow() - t0, retry_of: req.retry_of });
    return result;
  }

  async function attempt(cfg: LlmConfig, req: LlmRequest, withJson: boolean, retry_of?: string): Promise<Attempt> {
    const call_id = newId();
    const t0 = perfNow();
    const inputEst = estimateTokens(req.system + req.user);
    // A failed request still sent its prompt: count the estimated input rather than hide it.
    let usage: Usage = { input: inputEst, output: 0, cached: 0 };
    let source: UsageSource = 'estimated';
    let jsonRejected = false;
    let result: LlmResult;
    try {
      const body = {
        model: cfg.model,
        messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
        max_tokens: req.max_tokens,
        temperature: 0,
        stream: false, // some gateways (9router) stream unless told not to
        ...(withJson ? { response_format: { type: 'json_object' } } : {}),
      };
      const res = await deps.fetch(chatCompletionsUrl(cfg.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const raw = await res.text();
      const parsed = tryParse(raw);
      const reported = parseUsage(parsed);
      if (reported) { usage = reported; source = 'provider'; }
      if (!res.ok) {
        const msg = providerMessage(parsed, raw);
        // Refusal of response_format: an explicit message, or a reason-less 400/415/422 while JSON support is unprobed.
        jsonRejected = withJson && JSON_REJECT_STATUS.has(res.status) && (JSON_REJECT_MSG.test(msg) || (deps.keys.jsonMode === 'unknown' && GENERIC_MSG.test(msg.trim())));
        result = { ok: false, error: sanitizeError(`http_${res.status}: ${msg}`, cfg.apiKey), call_id, call_ids: [call_id] };
      } else {
        const content = parsed?.choices?.[0]?.message?.content;
        if (typeof content !== 'string') {
          result = { ok: false, error: 'bad_response', call_id, call_ids: [call_id] };
        } else {
          if (!reported) usage = { input: inputEst, output: estimateTokens(content), cached: 0 };
          result = { ok: true, text: stripSecret(content, cfg.apiKey), call_id, call_ids: [call_id], usage: { ...usage } };
        }
      }
    } catch (e) {
      const error = isTimeout(e) ? 'timeout' : sanitizeError(`network_error: ${errorText(e)}`, cfg.apiKey);
      result = { ok: false, error, call_id, call_ids: [call_id] };
    }
    log(req, call_id, { model: cfg.model, status: result.ok ? 'ok' : 'error', usage, source, latency: perfNow() - t0, retry_of, ...(!result.ok && { error: result.error }) });
    return { result, jsonRejected };
  }

  async function call(req: LlmRequest): Promise<LlmResult> {
    const cfg = deps.keys.get();
    if (!cfg) return mockCall(req);
    const wantJson = req.json && deps.keys.jsonMode !== 'no';
    const first = await attempt(cfg, req, wantJson, req.retry_of);
    if (wantJson && first.result.ok) deps.keys.jsonMode = 'yes';
    if (!first.jsonRejected) return first.result;
    // Provider refused response_format: retry once without it, linked to the failed attempt.
    const second = await attempt(cfg, req, false, first.result.call_id);
    if (second.result.ok) deps.keys.jsonMode = 'no';
    return { ...second.result, call_ids: [first.result.call_id, second.result.call_id] };
  }

  async function testConnection(): Promise<ConnectionTest> {
    if (!deps.keys.get()) return { ok: false, jsonMode: 'no', error: 'no_config' };
    deps.keys.jsonMode = 'unknown'; // always re-probe JSON mode
    const r = await call({
      agent: 'settings', purpose: 'connection_test', system: 'Reply with the JSON object {"ok":true} and nothing else.',
      user: 'ping', max_tokens: 16, json: true,
    });
    const probed = ((): JsonMode => deps.keys.jsonMode)(); // set by call(); escape TS narrowing to 'unknown'
    const jsonMode = probed === 'yes' ? 'yes' : 'no';
    return r.ok ? { ok: true, jsonMode } : { ok: false, jsonMode, error: r.error };
  }

  return { call, testConnection };
}
export type Llm = ReturnType<typeof createLlm>;
