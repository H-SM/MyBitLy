import { NextFunction } from 'express';

import { IRequest, IResponse } from '../services/types';

export type Middleware = (
  request: IRequest,
  response: IResponse,
  nextFunction: NextFunction,
  ...params: any
) => Promise<IResponse | NextFunction | undefined>;
