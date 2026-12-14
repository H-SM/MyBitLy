import Exception from '.';

export class BadRequestException extends Exception {
  constructor(message?: string) {
    super(message || 'Bad Request', 400);
    this.name = this.constructor.name;
  }
}
