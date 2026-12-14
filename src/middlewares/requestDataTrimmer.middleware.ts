import { NextFunction } from 'express';

import { IRequest, IResponse } from '../services/types';
import { trimmer } from '../utils';

const requestDataTrimmer = (req: IRequest, res: IResponse, next: NextFunction): void => {
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') {
    req.body = trimmer(req.body);
  }

  next();
};

export default requestDataTrimmer;
