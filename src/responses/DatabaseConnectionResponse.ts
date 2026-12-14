import { IResponseType } from './types';

export class DatabaseConnectionResponse implements IResponseType {
  name = 'DatabaseConnection';

  status = 500;

  message: string;

  constructor(message: string) {
    this.message = message;
  }
}
