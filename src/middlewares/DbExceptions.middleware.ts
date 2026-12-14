import { Prisma } from '@prisma/client';

export class PrismaExceptionHandler {
  static handle(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      switch (error.code) {
        case 'P2002':
          throw new Error('Unique constraint violation: Duplicate entry');
        case 'P2003':
          throw new Error('Foreign key constraint violation');
        case 'P2025':
          throw new Error('Record not found');
        default:
          throw new Error(`Database error: ${error.message}`);
      }
    } else if (error instanceof Prisma.PrismaClientUnknownRequestError) {
      throw new Error('An unknown database error occurred');
    } else if (error instanceof Prisma.PrismaClientRustPanicError) {
      throw new Error('A Prisma-related panic occurred');
    } else if (error instanceof Prisma.PrismaClientValidationError) {
      throw new Error('Invalid query provided');
    } else {
      throw error; // Re-throw if it's not a Prisma error
    }
  }
}
