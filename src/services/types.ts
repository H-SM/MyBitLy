import Express from 'express';

type userRequestProps = { id?: string; userId?: string; file?: any };
export type IRequest = Express.Request & userRequestProps;
export type IResponse = Express.Response;
