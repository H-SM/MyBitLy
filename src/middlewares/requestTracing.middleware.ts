import cls from 'cls-hooked';
import { randomBytes } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { jwtDecode } from 'jwt-decode';
import * as uuid from 'uuid';

import logger, { Timer } from '../config/logger';
import { TRACE_CONSTANTS } from '../constants';

const clsRequestTracingNS = cls.createNamespace(TRACE_CONSTANTS.REQUEST_CONTEXT.NAMESPACE);

const requstTracing = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const mainTimer = new Timer('[Performance Tracking][Middleware] requstTracing : ');
  clsRequestTracingNS.bindEmitter(req);
  clsRequestTracingNS.bindEmitter(res);

  const traceId = req.headers[TRACE_CONSTANTS.HTTP_HEADERS.TRACE_ID] || uuid.v4().replaceAll('-', '');
  const parentId = req.headers[TRACE_CONSTANTS.HTTP_HEADERS.PARENT_ID] || 'na';
  const spanId = randomBytes(8).toString('hex');

  clsRequestTracingNS.run(() => {
    clsRequestTracingNS.set(TRACE_CONSTANTS.REQUEST_CONTEXT.TRACE_ID, traceId);
    clsRequestTracingNS.set(TRACE_CONSTANTS.REQUEST_CONTEXT.PARENT_ID, parentId);
    clsRequestTracingNS.set(TRACE_CONSTANTS.REQUEST_CONTEXT.SPAN_ID, spanId);

    /* 
    // TODO: remove after integrating sentry
    setTags({
      traceId,
      parentId: parentId as string,
      spanId,
    }); */

    // Add any unauthenticated paths (provider webhooks, etc.) here to skip token
    // decoding for them, e.g.:
    //   if (req.path.includes('/webhook/event')) {
    //     next();
    //     return;
    //   }
    const authBearerToken = req.headers.authorization?.split('Bearer ')[1];
    let decodedAuthBearerToken: any = {};
    try {
      decodedAuthBearerToken = authBearerToken ? jwtDecode(authBearerToken) : null;

      // Decoded, not verified - this is for log correlation only. `authHandler`
      // is what actually verifies the token, and it resolves the same subject as
      // `uid`; Firebase ID tokens carry it as both `user_id` and `sub`.
      clsRequestTracingNS.set(
        TRACE_CONSTANTS.REQUEST_CONTEXT.USER_ID,
        decodedAuthBearerToken.user_id ?? decodedAuthBearerToken.sub
      );

      /* 
      // TODO: remove after integrating sentry
      setUser({
        id: decodedAuthBearerToken.user_id,
        email: decodedAuthBearerToken.email,
        username: decodedAuthBearerToken.name,
      });
      */
    } catch {
      logger.info('Error while decoding the user token', authBearerToken);
    }

    next();
  });
  mainTimer.end();
};

export default requstTracing;
