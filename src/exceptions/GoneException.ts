import Exception from '.';

export class GoneException extends Exception {
  constructor(message?: string) {
    super(message || 'Gone', 410);
    this.name = this.constructor.name;
  }
}
