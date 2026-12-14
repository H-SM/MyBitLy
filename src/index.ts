/* eslint-disable import/first, import/order, import/newline-after-import, simple-import-sort/imports */

import 'reflect-metadata';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import requestIp from 'request-ip';

import errorHandler from './middlewares/errorHandler.middleware';
import notFoundHandler from './middlewares/notFoundHandler.middleware';
import apiRouter from './routes';
import requestDataTrimmer from './middlewares/requestDataTrimmer.middleware';
import requestLogger from './middlewares/requestLogger.middleware';
import requstTracing from './middlewares/requestTracing.middleware';
import logger from './config/logger';
import swaggerUi from 'swagger-ui-express';
import swaggerDocument from '../docs/swagger.json';

const { PORT } = process.env;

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

app.listen(PORT, () => {
  try {
    logger.info(`Listening at http://localhost:${PORT}`);
  } catch (error) {
    logger.error(error);
  }
});

app.use(notFoundHandler);
app.use(errorHandler);
