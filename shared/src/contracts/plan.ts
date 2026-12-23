export type SubtaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'waiting_confirmation' | 'skipped' | 'degraded';

export type Budget = { input_tokens: number; output_tokens: number; model_calls: number; timeout_ms: number };

export type Subtask = {
  id: string;
  goal: string;
  /** 'code:<module>' | 'model:nlu' | 'model:composer' | 'gate' */
  agent: string;
  allowed_tools: string[];
  inputs: { from: string; fields: string[] }[];
  output_schema: { $ref: string } | Record<string, unknown>;
  depends_on: string[];
  done_when: { check: string; args: Record<string, unknown> };
  budget: Budget;
  needs_confirmation: boolean;
  on_failure: { max_retries: number; fallback: string; replan_if: string[] };
  status?: SubtaskStatus;
  tokens_used?: number;
};

export type Plan = {
  plan_id: string;
  task_id: string;
  intent: string;
  goals: string[];
  total_budget: Budget & { reserve_pct: number };
  on_budget_pressure: { at_80_pct: string; at_100_pct: string };
  parallel_groups: string[][];
  sync_points: { after: string[]; node: string }[];
  risks: string[];
  replan_triggers: string[];
  subtasks: Subtask[];
};
