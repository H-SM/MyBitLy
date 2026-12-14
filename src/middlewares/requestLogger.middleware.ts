/* eslint-disable func-names */
import cls from 'cls-hooked';
import { NextFunction } from 'express';
import _ from 'lodash';

import logger from '../config/logger';
import { IRequestContextLogs } from '../config/logger/types';
import { TRACE_CONSTANTS } from '../constants';
import { IRequest, IResponse } from '../services/types';

const requestLogger = async (req: IRequest & Record<string, any>, res: IResponse, next: NextFunction) => {
  const clsRequestTracingNS = cls.getNamespace(TRACE_CONSTANTS.REQUEST_CONTEXT.NAMESPACE);
  if (clsRequestTracingNS) req.id = clsRequestTracingNS.get(TRACE_CONSTANTS.REQUEST_CONTEXT.TRACE_ID) as string;
  req.startTime = performance.now();

  const defaultRequestContextLogs: IRequestContextLogs = {
    performance: {},
    info: {},
    errors: {},
    timing: {},
  };

  if (clsRequestTracingNS && req.id) clsRequestTracingNS.set(req.id, defaultRequestContextLogs);

  let responseBody: any;
  const originalSend = res.send;

  res.send = function (...args: [body?: any]) {
    const [body] = args;
    responseBody = body;
    return originalSend.apply(this, args);
  };

  res.on('finish', () => {
    const reqId = req.id;

    const logData: IRequestContextLogs =
      clsRequestTracingNS && clsRequestTracingNS.get(req.id as any)
        ? clsRequestTracingNS.get(req.id as any)
        : {
            performance: {},
            info: {},
            errors: {},
            timing: {},
            externalApiCall: [],
          };

    const responseTime = _.round(performance.now() - req.startTime);
    const summary = `${req.method} ${res.statusCode} ${responseTime} ${req.originalUrl}`;

    const log = {
      reqId,
      summary,
      endpoint: req.originalUrl,
      req: {
        method: req.method,
        url: req.url,
        query: req.query,
        params: req.params,
        body: req.body,
        headers: req.headers,
        httpVersion: req.httpVersion,
        path: req.route?.path ?? req.path,
      },
      statusCode: res.statusCode,
      responseTime,
      remotePort: req.socket.remotePort || null,
      remoteHost: req.socket.remoteAddress || req.clientIp || null,
      performanceLog: Object.keys(logData.performance).length === 0 ? null : logData.performance,
      timingLog: Object.keys(logData.timing).length === 0 ? null : logData.timing,
      infoLog: Object.keys(logData.info).length === 0 ? null : logData.info,
      errorLog: Object.keys(logData.errors).length === 0 ? null : logData.errors,
    } as any;

    if (!res.statusCode.toString().startsWith('2')) {
      if (res.get('Content-Type')?.includes('application/json')) {
        try {
          log.responseBody = JSON.parse(responseBody);
        } catch {
          log.responseBody = responseBody;
        }
      } else {
        log.responseBody = responseBody?.toString();
      }
    }

    delete log.req.headers.authorization;

    logger.info('request_finish', log);
  });
  next();
};

export default requestLogger;
