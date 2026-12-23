import type { ComposerInput } from '@gofind/shared/contracts';
import { ruleParse } from '../../core/nlu/ruleParse';
import { templateComposer } from './composer';
import type { LlmRequest } from './types';

function dataOf(user: string): any {
  const m = /^<data>([\s\S]*)<\/data>$/.exec(user.trim());
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

/**
 * Mock provider used when no API key is set: deterministic, offline, still goes through llm.call (metered with
 * usage_source "mock" and 0 tokens). nlu → rule parser, composer → template, anything else → {"ok":true}.
 */
export function mockResponder(req: Pick<LlmRequest, 'agent' | 'user'>): string {
  const d = dataOf(req.user);
  if (req.agent === 'nlu') return JSON.stringify(ruleParse(typeof d?.text === 'string' ? d.text : ''));
  if (req.agent === 'composer') {
    const i: ComposerInput = { top: Array.isArray(d?.top) ? d.top : [], best: String(d?.best ?? ''), owner_name: String(d?.owner_name ?? ''), ask: Array.isArray(d?.ask) ? d.ask : [] };
    return JSON.stringify(templateComposer(i));
  }
  return '{"ok":true}';
}
