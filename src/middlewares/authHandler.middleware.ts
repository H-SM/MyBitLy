import Boom from '@hapi/boom';
import { NextFunction } from 'express';

import { firebase } from '../config/firebase';
import { IRequest, IResponse } from '../services/types';

const authHandler = async (req: IRequest, res: IResponse, next: NextFunction): Promise<void> => {
  if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer ')) {
    throw Boom.unauthorized('Authorization missing');
  }

  const idToken = req.headers.authorization.split('Bearer ')[1];
  try {
    const decodedToken = await firebase.auth().verifyIdToken(idToken);

    const userId = decodedToken.uid;
    req.userId = userId;

    next();
    return;
  } catch {
    next(Boom.unauthorized('Unauthorized user'));
  }
};

export default authHandler;
