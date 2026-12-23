import { parseMoney } from '@gofind/shared/normalize/money';
import { fold } from '@gofind/shared/normalize/text';

const AMOUNT = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`(?:trieu|tr|cu|chai|m)`;
const EITHER_OR = new RegExp(String.raw`(?<![\w.,])(${AMOUNT})\s*(${UNIT})?\s+(?:hay|hoac)\s+(?:la\s+)?(${AMOUNT})\s*(${UNIT})\b`);

/** "10 hay 13 triệu": the user is still weighing two amounts, so neither is a decision. Both are returned, lower first. */
export function undecidedAmounts(text: string): [number, number] | null {
  const m = EITHER_OR.exec(fold(text));
  if (!m) return null;
  const [a, b] = [parseMoney(`${m[1]} ${m[2] ?? m[4]}`)?.max, parseMoney(`${m[3]} ${m[4]}`)?.max];
  return a === undefined || b === undefined || a === b ? null : [Math.min(a, b), Math.max(a, b)];
}
