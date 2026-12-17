import { NextFunction, Request, Response } from 'express';

import { CONFIG } from '../../config/config';
import logger from '../../config/logger';
import { SHORT_CODE } from '../../constants';
import { createUrlSchema } from '../../models/schema/url';
import { SuccessResponse } from '../../responses/SuccessResponse';
import { urlService } from '../../services/url/UrlService';

/** POST /v1/urls */
export const createShortUrl = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { error, value } = createUrlSchema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) throw error;

    const url = await urlService.shorten(value);
    logger.info('[UrlController] Shortened %s to %s', url.longUrl, url.shortCode);

    const response = new SuccessResponse(
      'Short URL created',
      {
        shortUrl: `${CONFIG.BASE_URL}/${url.shortCode}`,
        shortCode: url.shortCode,
        longUrl: url.longUrl,
        expiresAt: url.expiresAt,
      },
      201
    );

    res.status(response.status).send(response);
  } catch (error) {
    next(error);
  }
};

/** GET /{shortCode} */
export const redirectToLongUrl = async (
  req: Request<{ shortCode: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { shortCode } = req.params;

    // Anything that cannot be a code is not this route's business, so it falls
    // through to notFoundHandler rather than costing a database read.
    if (!SHORT_CODE.PATTERN.test(shortCode)) {
      next();
      return;
    }

    const url = await urlService.resolve(shortCode);
    logger.info('[UrlController] Redirecting %s to %s', shortCode, url.longUrl);

    res.redirect(302, url.longUrl);
  } catch (error) {
    next(error);
  }
};
