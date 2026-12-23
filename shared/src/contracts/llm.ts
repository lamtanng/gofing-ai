import { z } from 'zod';

export const UsageSourceSchema = z.enum(['provider', 'estimated', 'mock']);
export type UsageSource = z.infer<typeof UsageSourceSchema>;

/** Fields required by the assignment's log format (calls[]). Extra fields allowed. */
export const CallSchema = z.object({
  call_id: z.string(),
  turn: z.number().int(),
  agent: z.string(),
  subtask_id: z.string().nullable(),
  purpose: z.string(),
  input_tokens: z.number().int().nonnegative(),
  cached_input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  usage_source: UsageSourceSchema,
  retry_of: z.string().nullable(),
  latency_ms: z.number().nonnegative(),
}).passthrough();

export type LlmCallRecord = z.infer<typeof CallSchema> & {
  run_id: string; task_id: string; model: string; status: 'ok' | 'error';
  /** why a failed call failed: a code (http_429, timeout, bad_response), never the provider's text */
  error_code?: string;
};

export const ExportLogSchema = z.object({
  run_id: z.string(),
  model: z.string(),
  provider_host: z.string(),
  tasks: z.array(z.object({
    task_id: z.string(),
    duration_ms: z.number().nonnegative(),
    plan: z.record(z.string(), z.unknown()).nullable(),
    subtasks: z.array(z.object({
      id: z.string(), status: z.string(), tokens_used: z.number().nonnegative(), token_budget: z.number().nonnegative(),
    }).passthrough()),
    calls: z.array(CallSchema),
    totals: z.object({
      calls: z.number().int(), input_tokens: z.number().int(), output_tokens: z.number().int(), total_tokens: z.number().int(),
    }).passthrough(),
  }).passthrough()),
}).passthrough();
export type ExportLog = z.infer<typeof ExportLogSchema>;
