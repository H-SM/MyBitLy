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
    USER_LOOP_ID: 'userLoopId',
  },
};
