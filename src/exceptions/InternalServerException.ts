import Exception from '.';

export class InternalServerException extends Exception {
  constructor(message?: string) {
    super(message || 'Internal Server Exception', 500);
    this.name = this.constructor.name;
  }
}
