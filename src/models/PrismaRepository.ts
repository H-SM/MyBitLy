import { injectable } from 'inversify';

import logger from '../config/logger';
import prisma from './Prisma';

@injectable()
export class PrismaRepository {
  async connect() {
    try {
      await prisma.$connect();
      logger.info('Initiated pgsql connection successfully');
    } catch (error: any) {
      logger.error(`Error while initialising pgsql connection: ${error}`);
    }
  }

  async disconnect() {
    try {
      await prisma.$disconnect();
      logger.info('Destoryed pgsql connection successfully');
    } catch (error: any) {
      logger.error(`Error while destorying pgsql connection: ${error}`);
    }
  }
}
