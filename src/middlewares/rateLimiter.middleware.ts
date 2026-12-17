import type { Request } from 'express';
import { rateLimit } from 'express-rate-limit';

import { CONFIG } from '../config/config';
import { TooManyRequestsException } from '../exceptions/TooManyRequestsException';

/**
 * Two budgets, because the two verbs cost very different amounts. Creating a
 * link hashes, reads and writes, and may re-hash on a collision; following one
 * is a single indexed read. Keyed by client IP, which `request-ip` has already
 * resolved from the proxy headers.
 */
const limiter = (limit: number) =>
  rateLimit({
    windowMs: CONFIG.RATE_LIMIT_WINDOW_MS,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req: Request) => req.clientIp || req.ip || 'unknown',
    // The custom keyGenerator above trips express-rate-limit's IPv6 validation.
    validate: false,
    handler: (req, res, next) =>
      next(new TooManyRequestsException('Rate limit exceeded. Retry after the window resets.')),
  });

export const writeRateLimiter = limiter(CONFIG.RATE_LIMIT_WRITE_MAX);
export const redirectRateLimiter = limiter(CONFIG.RATE_LIMIT_READ_MAX);
