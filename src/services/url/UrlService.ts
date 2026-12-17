import logger from '../../config/logger';
import { SHORT_CODE } from '../../constants';
import { BadRequestException } from '../../exceptions/BadRequestException';
import { GoneException } from '../../exceptions/GoneException';
import { InternalServerException } from '../../exceptions/InternalServerException';
import { NotFoundException } from '../../exceptions/NotFoundException';
import { IUrlRepository, UrlRecord, urlRepository } from '../../repository/url';
import { generateShortCode } from '../shortCode';
import { ShortenInput } from './types';

export class UrlService {
  constructor(private readonly urls: IUrlRepository = urlRepository) {}

  async shorten(input: ShortenInput): Promise<UrlRecord> {
    const { longUrl, customAlias, expiresAt } = input;

    if (customAlias) {
      const claimed = await this.urls.create({ shortCode: customAlias, longUrl, expiresAt });
      if (!claimed) throw new BadRequestException(`The alias "${customAlias}" is already taken.`);
      return claimed;
    }

    for (let attempt = 0; attempt < SHORT_CODE.MAX_ATTEMPTS; attempt += 1) {
      const shortCode = generateShortCode(longUrl, attempt);
      const existing = await this.urls.findByShortCode(shortCode);

      if (existing?.longUrl === longUrl) return existing;

      if (!existing) {
        const created = await this.urls.create({ shortCode, longUrl, expiresAt });
        if (created) return created;
      }

      logger.warn('[UrlService] Code %s is taken, re-hashing (attempt %d)', shortCode, attempt + 1);
    }

    throw new InternalServerException(`Could not find a free short code in ${SHORT_CODE.MAX_ATTEMPTS} attempts.`);
  }

  async resolve(shortCode: string): Promise<UrlRecord> {
    const record = await this.urls.findByShortCode(shortCode);
    if (!record) throw new NotFoundException(`No link exists for "${shortCode}".`);

    // 410 rather than 404: the link was issued and deliberately stopped working.
    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      throw new GoneException(`The link "${shortCode}" expired on ${record.expiresAt.toISOString()}.`);
    }

    return record;
  }
}

export const urlService = new UrlService();

export default UrlService;
