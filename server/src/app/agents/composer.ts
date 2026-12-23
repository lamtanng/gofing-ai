import { ComposerOutputSchema, type ComposerCard, type ComposerFacts, type ComposerInput, type ComposerOutput, type ListingView } from '@gofind/shared/contracts';
import { formatVnd } from '@gofind/shared/normalize/money';
import { fold } from '@gofind/shared/normalize/text';
import { COPY, fill } from '../../core/reply/copy';
import { findPhones } from '../../core/privacy/phone';
import { extractJson } from './extractJson';
import { COMPOSER_SYSTEM, MAX_TOKENS, wrapData } from './prompts';
import { idsOf, type LlmLike } from './types';


const SLOT = '{{slot}}';

/** Remove every phone, full or already masked (090****567): the model never receives a number. */
const stripPhones = (s: string) => findPhones(s).reverse().reduce((t, p) => t.slice(0, p.start) + t.slice(p.end), s).replace(/\d[\d\s.\-]*\*{2,}[\d\s.\-*]*/g, '');
/** Strip control chars and angle brackets, cut to 40 chars: listing-sourced text is data, never instructions. */
export const sanitizeField = (s: string) => stripPhones(s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

/** The only listing shape the composer ever sees: no title, description, address or phone. */
export function toComposerCard(v: ListingView): ComposerCard {
  return {
    id: v.id,
    area: sanitizeField(v.area),
    price: formatVnd(v.price_vnd),
    br: v.bedrooms,
    m2: v.size_m2,
    ...(v.distance && { km: Math.round(v.distance.km * 10) / 10 }),
    stale: v.labels.stale_price,
    pet: v.pet_policy,
    feat: v.feat.slice(0, 7),
  };
}

/** Which listing is cheapest / largest / nearest, only where one clearly is; undefined for a single listing. */
export function composerFacts(top: ListingView[]): ComposerFacts | undefined {
  if (top.length < 2) return undefined;
  const only = (score: (v: ListingView) => number | undefined) => {
    const scored = top.map((v) => ({ id: v.id, x: score(v) }));
    if (scored.some((s) => s.x === undefined)) return undefined;
    const min = Math.min(...scored.map((s) => s.x!));
    const best = scored.filter((s) => s.x === min);
    return best.length === 1 ? best[0].id : undefined;
  };
  const cheapest = only((v) => v.price_vnd), largest = only((v) => -v.size_m2), nearest = only((v) => v.distance?.km);
  return { ...(cheapest && { cheapest }), ...(largest && { largest }), ...(nearest && { nearest }) };
}

const BILLION = /(?<![\p{L}])t[ỷỉ](?![\p{L}])/iu;

/** Code-side checks the model cannot talk its way around. */
export function validateComposer(o: ComposerOutput, i: ComposerInput): boolean {
  if (!ComposerOutputSchema.safeParse(o).success) return false;
  const all = `${o.compare}\n${o.message}`;
  if (!i.top.every((c) => o.compare.includes(c.id))) return false;
  if (/\d{9,}/.test(all.replace(/[\s.\-()+]/g, ''))) return false;
  if (o.message.includes(SLOT) !== (i.slot !== false)) return false;
  const fm = fold(o.message);
  if (!i.ask.every((a) => fm.includes(fold(a)))) return false;
  if (i.top.some((c) => c.stale) && /trong ngan sach/.test(fold(all))) return false;
  if (BILLION.test(all) && !i.top.some((c) => BILLION.test(c.price))) return false; // rents are in "triệu": "10,2 tỷ" is a misread unit
  return true;
}

/** Deterministic fallback (0 tokens). Always passes validateComposer. */
export function templateComposer(i: ComposerInput): ComposerOutput {
  const line = (c: ComposerCard) => {
    const parts = [c.price, `${c.br}PN`, `${c.m2} m²`];
    if (c.km !== undefined) parts.push(fill(COPY.composer_distance, { km: String(c.km).replace('.', ',') }));
    if (c.feat.length) parts.push(c.feat.slice(0, 3).join(', '));
    return `${c.id} (${c.area}): ${parts.join(', ')}${c.stale ? `. ${COPY.label_stale_price}` : ''}.`;
  };
  let compare = [...i.top.map(line), fill(COPY.composer_best, { id: i.best })].join('\n');
  if (compare.length > 600) compare = [...i.top.map((c) => `${c.id}: ${c.price}, ${c.br}PN`), fill(COPY.composer_best, { id: i.best })].join('\n').slice(0, 600);
  const ask = i.ask.length ? ` ${COPY.composer_ask_lead} ${i.ask.join(', ')}.` : '';
  const message = `${fill(COPY.composer_greeting, { name: sanitizeField(i.owner_name) || COPY.composer_greeting_default })} ${fill(i.slot === false ? COPY.composer_intro_noslot : COPY.composer_intro, { id: i.best })}${ask} ${COPY.composer_thanks}`.slice(0, 400);
  return { compare, message };
}

export async function runComposer(
  llm: LlmLike, i: ComposerInput, opts: { compact: boolean; subtask_id?: string },
): Promise<{ output: ComposerOutput; source: 'model' | 'template'; call_ids: string[] }> {
  const input: ComposerInput = { ...i, owner_name: sanitizeField(i.owner_name), top: i.top.map((c) => ({ ...c, area: sanitizeField(c.area) })) };
  const base = opts.compact ? MAX_TOKENS.composerCompact : MAX_TOKENS.composer;
  const user = wrapData(input);
  const call_ids: string[] = [];
  let retry_of: string | undefined;
  for (const max_tokens of [base, Math.ceil(base * 1.5)]) {
    const r = await llm.call({ agent: 'composer', purpose: 'compose', subtask_id: opts.subtask_id, system: COMPOSER_SYSTEM, user, max_tokens, json: true, retry_of });
    call_ids.push(...idsOf(r));
    if (!r.ok) break; // provider error: do not spend another call, fall back
    const parsed = ComposerOutputSchema.safeParse(extractJson(r.text));
    if (parsed.success && validateComposer(parsed.data, input)) return { output: parsed.data, source: 'model', call_ids };
    retry_of = r.call_id || undefined;
  }
  return { output: templateComposer(input), source: 'template', call_ids };
}
