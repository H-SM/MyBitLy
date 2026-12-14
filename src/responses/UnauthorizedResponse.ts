import { IResponseType } from './types';

export class UnauthorizedResponse implements IResponseType {
  message: string;

  name = 'Unauthorized';

  status = 401;

  constructor(message: string) {
    this.message = message;
  }
}
