import { IResponseType } from './types';

export class ValidationResponse implements IResponseType {
  message: string;

  name = 'Validation';

  status = 403;

  constructor(message: string) {
    this.message = message;
  }
}
