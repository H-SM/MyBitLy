export enum ENVIRONMENT {
  LOCAL = 'local',
  DEVELOPMENT = 'dev',
  PRODUCTION = 'prod',
  BETA = 'beta',
  QA = 'qa',
}

export const TRACE_CONSTANTS = {
  HTTP_HEADERS: {
    TRACE_ID: 'trace-id',
    PARENT_ID: 'parent-id',
    SPAN_ID: 'span-id',
  },
  REQUEST_CONTEXT: {
    NAMESPACE: 'request-context',
    TRACE_ID: 'traceId',
    PARENT_ID: 'parentId',
    SPAN_ID: 'spanId',
    USER_ID: 'userId',
  },
};

export const SHORT_CODE = {
  /** 62^6 is 56.8 billion codes, which is well past what this will ever hold. */
  LENGTH: 6,
  /** Attempts the generator gets to find a free code before it gives up. */
  MAX_ATTEMPTS: 5,
  ALPHABET: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  /** Matches a generated code or a custom alias. */
  PATTERN: /^[A-Za-z0-9_-]{3,32}$/,
};
