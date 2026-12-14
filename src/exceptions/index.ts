class Exception extends Error {
  public message: string;

  public status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = this.constructor.name;
    this.message = message;
    this.status = status || 500;
    Error.captureStackTrace(this, this.constructor);
  }

  get statusCode() {
    return this.status;
  }

  get toJson() {
    return {
      status: this.status,
      name: this.name,
      message: this.message,
    };
  }
}

export default Exception;
