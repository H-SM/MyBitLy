import { LoggingWinston } from '@google-cloud/logging-winston';
import cls from 'cls-hooked';
import winston, { format, transports } from 'winston';

import { ENVIRONMENT, TRACE_CONSTANTS } from '../../constants';
import { getNodeEnv } from '../../utils';

const transformInfo = () =>
  winston.format(info => {
    const clsRequestTracingNS = cls.getNamespace(TRACE_CONSTANTS.REQUEST_CONTEXT.NAMESPACE);

    info.traceId = clsRequestTracingNS?.get(TRACE_CONSTANTS.REQUEST_CONTEXT.TRACE_ID);
    info.parentId = clsRequestTracingNS?.get(TRACE_CONSTANTS.REQUEST_CONTEXT.PARENT_ID);
    info.spanId = clsRequestTracingNS?.get(TRACE_CONSTANTS.REQUEST_CONTEXT.SPAN_ID);

    return info;
  })();

const logFormatJsonPrettyPrint = () =>
  format.combine(
    format.splat(),
    format.timestamp({
      format: 'DD-MMM-YYYY HH:mm:ss',
    }),
    format.errors({ stack: true }),
    transformInfo(),
    format.json(),
    format.prettyPrint()
  );

const winstonLogger = () => {
  const loggingConsoleTransport = new transports.Console({ level: 'debug' });
  const loggingWinstonTransport = new LoggingWinston({
    projectId: process.env.PROJECT_ID,
    redirectToStdout: true,
    prefix: getNodeEnv(),
  });
  return winston.createLogger({
    level: 'info',
    format: logFormatJsonPrettyPrint(),
    transports: getNodeEnv() === ENVIRONMENT.LOCAL ? [loggingConsoleTransport] : [loggingWinstonTransport],
    handleExceptions: false,
  });
};

const logger = winstonLogger();

export default logger;

export class Timer {
  protected label: string;
  protected startAt: number;
  constructor(label: string) {
    this.label = label;
    this.startAt = performance.now();
  }
  end = () => {
    const timeElapsed = performance.now() - this.startAt;
    logger.info(`${this.label} took ${timeElapsed}ms`, {
      timeElapsed,
    });
  };
}

export class IntervalTimer extends Timer {
  private counter: number;
  constructor(label: string) {
    super(label);
    this.counter = 0;
    this.startAt = 0;
  }
  start = () => {
    this.startAt = performance.now();
  };
  end = () => {
    this.counter = this.counter + performance.now() - this.startAt;
  };
  print = () => {
    logger.info(`${this.label} took ${this.counter}ms`);
  };
}
