import express from 'express';

import { createShortUrl } from '../controllers/url';
import { writeRateLimiter } from '../middlewares/rateLimiter.middleware';

const urlRouter = express.Router();

urlRouter.post('/urls', writeRateLimiter, createShortUrl);

export default urlRouter;
