/** Whole schema, idempotent. Kept as a TS string (not a .sql asset) so tsx, vitest and Docker load it the same way. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, area TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
  price_vnd INTEGER NOT NULL, price_updated_at TEXT NOT NULL, bedrooms INTEGER NOT NULL, size_m2 REAL NOT NULL,
  pet_policy TEXT NOT NULL, status TEXT NOT NULL, posted_at TEXT NOT NULL,
  phone_hashes_json TEXT NOT NULL DEFAULT '[]', raw_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS places (id TEXT PRIMARY KEY, raw_json TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS brief_criteria (
  user_id TEXT NOT NULL, key TEXT NOT NULL, value_json TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL,
  confirmed_at TEXT, updated_at TEXT NOT NULL, raw TEXT, pending_json TEXT,
  PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS user_state (user_id TEXT PRIMARY KEY, seen_ids_json TEXT NOT NULL DEFAULT '[]', last_search_at TEXT);
-- its own table, not a column: databases created before it keep working
CREATE TABLE IF NOT EXISTS user_known_listings (user_id TEXT PRIMARY KEY, ids_json TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL,
  last_results_json TEXT NOT NULL DEFAULT '[]', focus_listing_id TEXT, pending_question_json TEXT
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, blocks_json TEXT, at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, session_id TEXT, json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subtasks (
  plan_id TEXT NOT NULL, id TEXT NOT NULL, status TEXT NOT NULL, tokens_used INTEGER NOT NULL DEFAULT 0,
  token_budget INTEGER NOT NULL DEFAULT 0, result_json TEXT, PRIMARY KEY (plan_id, id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id TEXT PRIMARY KEY, action TEXT NOT NULL, params_json TEXT NOT NULL, params_hash TEXT NOT NULL, token TEXT NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT, status TEXT NOT NULL, linked_to TEXT, options_json TEXT, editable_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, slot TEXT NOT NULL, user_id TEXT NOT NULL, confirmation_id TEXT NOT NULL,
  at TEXT NOT NULL, UNIQUE (listing_id, slot)
);
CREATE TABLE IF NOT EXISTS sent_messages (
  id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, text TEXT NOT NULL, user_id TEXT NOT NULL, confirmation_id TEXT NOT NULL, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_json TEXT NOT NULL, action TEXT NOT NULL,
  confirmation_id TEXT, event TEXT NOT NULL, reason TEXT, params_json TEXT
);

CREATE TABLE IF NOT EXISTS llm_calls (
  call_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, task_id TEXT NOT NULL, turn INTEGER NOT NULL, agent TEXT NOT NULL,
  subtask_id TEXT, purpose TEXT NOT NULL, input_tokens INTEGER NOT NULL, cached_input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL, usage_source TEXT NOT NULL, retry_of TEXT, latency_ms INTEGER NOT NULL,
  model TEXT NOT NULL, status TEXT NOT NULL, at TEXT NOT NULL
);
-- its own table, not a column: databases created before it keep working. A code only (http_429, timeout), never provider text.
CREATE TABLE IF NOT EXISTS llm_call_errors (call_id TEXT PRIMARY KEY, code TEXT NOT NULL);
-- what the reading step returned for a turn and what code made of it (scrubbed text; log view only, never exported)
CREATE TABLE IF NOT EXISTS nlu_readings (
  task_id TEXT NOT NULL, turn INTEGER NOT NULL, source TEXT NOT NULL, model_json TEXT NOT NULL, final_json TEXT NOT NULL,
  PRIMARY KEY (task_id, turn)
);
CREATE TABLE IF NOT EXISTS turns (
  task_id TEXT NOT NULL, turn INTEGER NOT NULL, started_at TEXT NOT NULL, duration_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (task_id, turn)
);
`;

export const ALL_TABLES = [
  'app_state', 'listings', 'places', 'brief_criteria', 'user_state', 'user_known_listings', 'sessions', 'messages', 'plans', 'subtasks',
  'confirmations', 'bookings', 'sent_messages', 'audit_log', 'llm_calls', 'llm_call_errors', 'turns', 'nlu_readings',
] as const;
