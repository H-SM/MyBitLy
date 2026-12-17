import { SHORT_CODE } from '../constants';

const BASE = BigInt(SHORT_CODE.ALPHABET.length);

/** Fixed-width base62, left-padded, so every code is exactly `length` characters. */
export const toBase62 = (value: bigint, length: number): string => {
  let remaining = value;
  let encoded = '';

  for (let position = 0; position < length; position += 1) {
    encoded = SHORT_CODE.ALPHABET[Number(remaining % BASE)] + encoded;
    remaining /= BASE;
  }

  return encoded;
};

export default toBase62;
