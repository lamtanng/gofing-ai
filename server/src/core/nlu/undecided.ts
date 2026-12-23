import { fold } from '@gofind/shared/normalize/text';

const AMOUNT = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`(?:trieu|tr|cu|chai|m)`;
const EITHER_OR = new RegExp(String.raw`(?<![\w.,])${AMOUNT}\s*${UNIT}?\s+(?:hay|hoac)\s+(?:la\s+)?${AMOUNT}\s*${UNIT}\b`);

/** "10 hay 13 triệu": the user is still weighing two amounts, so neither is a decision. */
export const undecidedAmount = (text: string): boolean => EITHER_OR.test(fold(text));
