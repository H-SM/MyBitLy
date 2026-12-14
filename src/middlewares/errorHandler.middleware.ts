import { NextFunction, Request, Response } from 'express';
import { ValidationError } from 'joi';
import _ from 'lodash';
import { ZodError } from 'zod';

import logger from '../config/logger';
import Exception from '../exceptions';
import { IResponseType } from '../responses/types';

const isResponseType = (obj: any): obj is IResponseType => {
  return 'status' in obj && 'message' in obj;
};

const isJoiError = (err: any): err is ValidationError => {
  return err.isJoi === true && _.has(err, 'details');
};

const errorHandler = (err: any, req: Request, res: Response, next: NextFunction): void => {
  try {
    logger.error(JSON.parse(JSON.stringify(err)));
  } catch {
    logger.error(JSON.stringify(err));
  }

  const isBoom =
    (_.get(err, 'metadata.isBoom') === true && _.has(err, 'metadata') && _.has(err, 'metadata.output')) ||
    (_.get(err, 'isBoom') === true && _.has(err, 'output'));

  const isZodError = _.get(err, 'issues') && err.issues.length > 0 && err instanceof ZodError;

  if (isBoom) {
    const { statusCode, payload } = err.metadata ? err.metadata.output : err.output;
    const customMessage = err.data?.originalError?.message || payload.message;
    res.status(statusCode).send({
      error: payload.error,
      message: customMessage,
      status: statusCode,
      data: err.data || null,
    });
  } else if (isJoiError(err)) {
    // Handle Joi validation errors
    const formatError = err.details.map(detail => ({
      field: detail.path.join('.'),
      message: detail.message,
      context: detail.context,
    }));
    res.status(400).send({
      error: formatError,
      message: 'Validation failed',
      status: 400,
    });
  } else if (isZodError) {
    const formatError = err.issues.map((issue: any) => ({
      path: issue.path.join('.'),
      message: issue.message,
      expected: issue.expected,
      received: issue.received,
    }));
    res.status(400).send({
      error: formatError,
      message: 'Invalid payload',
      status: 400,
    });
  } else {
    const formattedError: { message: string; status: number; data?: any } = {
      message: err as string,
      status: 500,
    };
    if (err instanceof Exception) {
      formattedError.message = err.message;
      formattedError.status = err.status || 500;
    } else if (isResponseType(err)) {
      formattedError.message = err.message;
      formattedError.status = err.status;
      formattedError.data = err.data && (err.data as string);
    } else if (err instanceof Error) {
      formattedError.message = err.message;
    } else if (typeof err === 'object') {
      formattedError.message = JSON.stringify(err);
    }

    res.status(formattedError.status).json(formattedError);
  }
};

export default errorHandler;
