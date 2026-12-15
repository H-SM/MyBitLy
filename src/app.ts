/* eslint-disable import/first, import/order, import/newline-after-import, simple-import-sort/imports */

import 'reflect-metadata';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import requestIp from 'request-ip';

import errorHandler from './middlewares/errorHandler.middleware';
import notFoundHandler from './middlewares/notFoundHandler.middleware';
import apiRouter from './routes';
import requestDataTrimmer from './middlewares/requestDataTrimmer.middleware';
import requestLogger from './middlewares/requestLogger.middleware';
import requstTracing from './middlewares/requestTracing.middleware';
import swaggerUi from 'swagger-ui-express';
import swaggerDocument from '../docs/swagger.json';

/**
 * Builds the Express app without binding a port.
 *
 * Two entrypoints share it: `src/index.ts` adds `listen()` for local dev and the
 * container, and `api/index.ts` hands the app straight to Vercel, which invokes
 * it per request and never wants a listener. Keeping the middleware chain here
 * means neither entrypoint can drift from the other.
 */
export const createApp = (): Express => {
  const app = express();

  app.use(requestIp.mw());

  app.use(helmet());
  app.use(morgan('tiny'));
  app.use(cors());

  app.use(express.json());

  app.use(requstTracing);
  app.use(requestLogger);
  app.use(requestDataTrimmer);

  app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
  app.use('/v1', apiRouter);

  // Order matters: both of these have to sit after every route, or an unmatched
  // path would fall through to Express's default handler instead of the Boom 404.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

export default createApp;
