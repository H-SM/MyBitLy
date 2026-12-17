import { IResponseType } from './types';

export class SuccessResponse implements IResponseType {
  message: string;

  name = 'SuccessResponse';

  status: number;

  data: any;

  constructor(msg: string, data?: Record<string, unknown> | Array<any>, status = 200) {
    this.message = msg;
    this.data = data || undefined;
    this.status = status;
  }
}
