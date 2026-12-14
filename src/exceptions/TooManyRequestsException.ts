import Exception from '.';

export class TooManyRequestsException extends Exception {
  constructor(message?: string) {
    super(message || 'Too Many Request', 429);
    this.name = this.constructor.name;
  }
}
