import { IResponseType } from './types';

export class ErrorResponse implements IResponseType {
  message: string;

  name = 'Server Error';

  status = 500;

  constructor(message: string, status?: number) {
    this.message = message;
    if (status) {
      this.status = status;
    }
  }
}
