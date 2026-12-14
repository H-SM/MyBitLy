import Exception from '.';

export class UnauthorizedException extends Exception {
  constructor(message?: string) {
    super(message || 'Too Many Request', 401);
    this.name = this.constructor.name;
  }
}
