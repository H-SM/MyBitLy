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

/**
 * Cloud Logging transport, loaded lazily on purpose.
 *
 * `@google-cloud/logging-winston` pulls google-gax and the GRPC stack in, which
 * scripts/build-vercel.mjs leaves out of the serverless bundle. A top-level
 * import would therefore throw at module load on Vercel, before a single
 * request is served - so it is required here, inside the branch that uses it,
 * and a failed require falls back to the console transport instead of crashing.
 */
const cloudLoggingTransport = () => {
  try {
    // eslint-disable-next-line global-require, @typescript-eslint/no-require-imports
    const { LoggingWinston } = require('@google-cloud/logging-winston');
    return new LoggingWinston({
      projectId: process.env.PROJECT_ID,
      redirectToStdout: true,
      prefix: getNodeEnv(),
    });
  } catch {
    return null;
  }
};

/**
 * Picks the transport for where the process actually runs.
 *
 * Console on a developer machine, and on Vercel too: the serverless runtime
 * collects stdout itself, there is no GCP project to log into and no ADC to
 * authenticate with. Cloud Logging is used only when a PROJECT_ID is configured
 * off-Vercel, i.e. the container-on-GCP path the Dockerfile still serves.
 */
const resolveTransports = () => {
  const loggingConsoleTransport = new transports.Console({ level: 'debug' });

  const isLocal = getNodeEnv() === ENVIRONMENT.LOCAL;
  const isServerless = Boolean(process.env.VERCEL);

  if (isLocal || isServerless || !process.env.PROJECT_ID) {
    return [loggingConsoleTransport];
  }

  return [cloudLoggingTransport() ?? loggingConsoleTransport];
};

const winstonLogger = () => {
  return winston.createLogger({
    level: 'info',
    format: logFormatJsonPrettyPrint(),
    transports: resolveTransports(),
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
