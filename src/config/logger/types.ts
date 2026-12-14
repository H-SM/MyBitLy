export type ILogTimer = {
  label: string;
  start: number;
};

export type IRequestContextLogs = {
  performance: Record<string, any>;
  info: Record<string, any>;
  errors: Record<string, any>;
  timing: Record<string, any>;
};
