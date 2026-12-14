import Exception from '.';

export class NotFoundException extends Exception {
  constructor(message?: string) {
    super(message || 'Not Found', 404);
    this.name = this.constructor.name;
  }
}
