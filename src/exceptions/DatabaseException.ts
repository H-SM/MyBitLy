import { Prisma } from '@prisma/client';

import Exception from '.';

export class DatabaseException extends Exception {
  constructor(message?: string, error: unknown | null = null) {
    let statusCode = 500;
    let statusMessage = message || 'Database Exception';
    if (error && error instanceof Prisma.PrismaClientKnownRequestError) {
      switch (error.code) {
        case 'P2002': {
          statusMessage = `Unique constraint violation: Duplicate entry provided ${error.meta ? error.meta.target : ''}`;
          statusCode = 400;
          break;
        }
        case 'P2003': {
          statusMessage = `Foreign key constraint violation ${error.meta ? error.meta.target : ''}`;
          statusCode = 400;
          break;
        }
        case 'P2025': {
          statusMessage = `Foreign key constraint violation ${error.meta ? error.meta.target : ''}`;
          statusCode = 404;
          break;
        }
        default: {
          statusMessage = `Database error: ${error.message}`;
        }
      }
    } else if (error instanceof Prisma.PrismaClientUnknownRequestError) {
      statusMessage = 'An unknown database error occurred';
    } else if (error instanceof Prisma.PrismaClientRustPanicError) {
      statusMessage = 'A database-related panic occurred';
    } else if (error instanceof Prisma.PrismaClientValidationError) {
      statusMessage = 'Invalid query provided';
      statusCode = 400;
    }

    super(statusMessage, statusCode);
    this.name = this.constructor.name;
  }
}
