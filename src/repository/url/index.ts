import { IUrlRepository } from './IUrlRepository';
import { PrismaUrlRepository } from './PrismaUrlRepository';

export * from './IUrlRepository';
export { PrismaUrlRepository } from './PrismaUrlRepository';

export const urlRepository: IUrlRepository = new PrismaUrlRepository();
