import { createHash } from 'crypto';

import { SHORT_CODE } from '../../constants';
import { toBase62 } from '../../utils/base62';

const CODE_SPACE = BigInt(SHORT_CODE.ALPHABET.length) ** BigInt(SHORT_CODE.LENGTH);

/**
 * Hashes the long URL and folds the digest into the 6-character code space.
 *
 * Deterministic at `attempt` 0, so the same URL shortens to the same code and a
 * repeat request costs one read instead of a new row. `attempt` salts the hash
 * to walk off a collision, which is why the write path can be slower than the
 * read path.
 */
export const generateShortCode = (longUrl: string, attempt = 0): string => {
  const input = attempt === 0 ? longUrl : `${longUrl}#${attempt}`;
  const digest = createHash('sha256').update(input).digest();
  return toBase62(digest.readBigUInt64BE(0) % CODE_SPACE, SHORT_CODE.LENGTH);
};

export default generateShortCode;
