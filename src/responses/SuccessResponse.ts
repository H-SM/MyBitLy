import { IResponseType } from './types';

export class SuccessResponse implements IResponseType {
  message: string;

  name = 'SuccessResponse';

  status = 200;

  data: any;

  constructor(msg: string, data?: Record<string, unknown> | Array<any>) {
    this.message = msg;
    this.data = data || undefined;
  }
}
