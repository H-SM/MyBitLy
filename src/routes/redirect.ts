import express from 'express';

import { redirectToLongUrl } from '../controllers/url';
import { redirectRateLimiter } from '../middlewares/rateLimiter.middleware';

/**
 * Mounted at the root, after every other route, so short codes live on the bare
 * domain: `https://mybit.ly/aB3dE7`.
 */
const redirectRouter = express.Router();

redirectRouter.get('/:shortCode', redirectRateLimiter, redirectToLongUrl);

export default redirectRouter;
