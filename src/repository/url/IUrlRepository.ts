export interface UrlRecord {
  shortCode: string;
  longUrl: string;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface NewUrl {
  shortCode: string;
  longUrl: string;
  expiresAt?: Date | null;
}

export interface IUrlRepository {
  findByShortCode(shortCode: string): Promise<UrlRecord | null>;

  /** Resolves to `null` when the code is already taken, so callers can retry. */
  create(url: NewUrl): Promise<UrlRecord | null>;
}
