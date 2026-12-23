import { ComposerOutputSchema, type ComposerCard, type ComposerInput, type ComposerOutput, type ListingView } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { fold } from '@gofind/shared/normalize/text';
import { extractJson } from './extractJson';
import { COMPOSER_SYSTEM, MAX_TOKENS, wrapData } from './prompts';
import type { LlmLike } from './types';

/** Fixed template copy (to be moved into core/reply/copy.ts when that module lands). */
export const COMPOSER_COPY = {
  stalePrice: 'Giá có thể đã thay đổi',
  best: (id: string) => `Đề xuất: ${id}.`,
  greeting: (name: string) => `Chào ${name || 'anh/chị'},`,
  intro: (id: string) => `em thấy tin ${id} và muốn hẹn xem nhà lúc {{slot}}.`,
  askLead: 'Cho em hỏi thêm:',
  thanks: 'Cảm ơn anh/chị!',
};

const SLOT = '{{slot}}';

/** Strip control chars and angle brackets, cut to 40 chars: listing-sourced text is data, never instructions. */
export const sanitizeField = (s: string) => s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

/** The only listing shape the composer ever sees: no title, description, address or phone. */
export function toComposerCard(v: ListingView): ComposerCard {
  return {
    id: v.id,
    area: sanitizeField(v.area),
    price_tr: Math.round(v.price_vnd / 1e5) / 10,
    br: v.bedrooms,
    m2: v.size_m2,
    ...(v.distance && { km: Math.round(v.distance.km * 10) / 10 }),
    stale: v.labels.stale_price,
    pet: v.pet_policy,
    feat: v.feat.slice(0, 7),
  };
}

/** Code-side checks the model cannot talk its way around. */
export function validateComposer(o: ComposerOutput, i: ComposerInput): boolean {
  if (!ComposerOutputSchema.safeParse(o).success) return false;
  const all = `${o.compare}\n${o.message}`;
  if (!i.top.every((c) => o.compare.includes(c.id))) return false;
  if (/\d{9,}/.test(all.replace(/[\s.\-()+]/g, ''))) return false;
  if (!o.message.includes(SLOT)) return false;
  const fm = fold(o.message);
  if (!i.ask.every((a) => fm.includes(fold(a)))) return false;
  if (i.top.some((c) => c.stale) && /trong ngan sach/.test(fold(all))) return false;
  return true;
}

/** Deterministic fallback (0 tokens). Always passes validateComposer. */
export function templateComposer(i: ComposerInput): ComposerOutput {
  const line = (c: ComposerCard) => {
    const parts = [`${formatVnd(Math.round(c.price_tr * 1e6))}`, `${c.br}PN`, `${c.m2} m²`];
    if (c.km !== undefined) parts.push(`cách mốc ${String(c.km).replace('.', ',')} km`);
    if (c.feat.length) parts.push(c.feat.slice(0, 3).join(', '));
    return `${c.id} (${c.area}): ${parts.join(', ')}${c.stale ? `. ${COMPOSER_COPY.stalePrice}` : ''}.`;
  };
  let compare = [...i.top.map(line), COMPOSER_COPY.best(i.best)].join('\n');
  if (compare.length > 600) compare = [...i.top.map((c) => `${c.id}: ${formatVnd(Math.round(c.price_tr * 1e6))}, ${c.br}PN`), COMPOSER_COPY.best(i.best)].join('\n').slice(0, 600);
  const ask = i.ask.length ? ` ${COMPOSER_COPY.askLead} ${i.ask.join(', ')}.` : '';
  const message = `${COMPOSER_COPY.greeting(sanitizeField(i.owner_name))} ${COMPOSER_COPY.intro(i.best)}${ask} ${COMPOSER_COPY.thanks}`.slice(0, 400);
  return { compare, message };
}

export async function runComposer(
  llm: LlmLike, i: ComposerInput, opts: { compact: boolean; subtask_id: string },
): Promise<{ output: ComposerOutput; source: 'model' | 'template'; call_ids: string[] }> {
  const input: ComposerInput = { ...i, owner_name: sanitizeField(i.owner_name), top: i.top.map((c) => ({ ...c, area: sanitizeField(c.area) })) };
  const base = opts.compact ? MAX_TOKENS.composerCompact : MAX_TOKENS.composer;
  const user = wrapData(input);
  const call_ids: string[] = [];
  let retry_of: string | undefined;
  for (const max_tokens of [base, Math.ceil(base * 1.5)]) {
    const r = await llm.call({ agent: 'composer', purpose: 'compose', subtask_id: opts.subtask_id, system: COMPOSER_SYSTEM, user, max_tokens, json: true, retry_of });
    if (r.call_id) call_ids.push(r.call_id);
    if (!r.ok) break; // provider error: do not spend another call, fall back
    const parsed = ComposerOutputSchema.safeParse(extractJson(r.text));
    if (parsed.success && validateComposer(parsed.data, input)) return { output: parsed.data, source: 'model', call_ids };
    retry_of = r.call_id || undefined;
  }
  return { output: templateComposer(input), source: 'template', call_ids };
}
