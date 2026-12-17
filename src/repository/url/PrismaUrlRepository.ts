import { Prisma } from '@prisma/client';

import { PrismaExceptionHandler } from '../../middlewares/DbExceptions.middleware';
import prisma from '../../models/Prisma';
import { IUrlRepository, NewUrl, UrlRecord } from './IUrlRepository';

const UNIQUE_VIOLATION = 'P2002';

export class PrismaUrlRepository implements IUrlRepository {
  async findByShortCode(shortCode: string): Promise<UrlRecord | null> {
    return prisma.url.findUnique({ where: { shortCode } });
  }

  async create(url: NewUrl): Promise<UrlRecord | null> {
    try {
      return await prisma.url.create({
        data: { shortCode: url.shortCode, longUrl: url.longUrl, expiresAt: url.expiresAt ?? null },
      });
    } catch (error) {
      // A taken code is an expected outcome here, not a failure: the service
      // re-hashes and tries again. Everything else is a real database error.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        return null;
      }
      return PrismaExceptionHandler.handle(error);
    }
  }
}

export default PrismaUrlRepository;
