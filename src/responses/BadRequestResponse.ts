import { IResponseType } from './types';

export class BadRequestResponse implements IResponseType {
  message: any;

  name = 'BadRequest';

  status = 400;

  data?: unknown;
  isKnown: boolean;

  constructor(msg: any, data?: unknown, isKnown?: boolean) {
    this.message = msg;
    this.data = data;
    this.getIsKnown(isKnown);
  }

  private getIsKnown(isKnown?: boolean) {
    if (isKnown) {
      this.isKnown = isKnown;
    }
  }
}
