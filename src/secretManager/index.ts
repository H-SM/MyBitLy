import { SecretManagerServiceClient } from '@google-cloud/secret-manager';

import { CONFIG } from '../config/config';
import logger from '../config/logger';
import { Secret } from './constants';

export class SecretManager {
  private secrets: SecretManagerServiceClient;
  constructor() {
    this.secrets = new SecretManagerServiceClient();
  }

  public async getSecret(secret: Secret): Promise<string | undefined> {
    try {
      const [version] = await this.secrets.accessSecretVersion({
        name: `projects/${CONFIG.PROJECT_ID}/secrets/${secret}/versions/latest`,
      });

      const payload = version.payload?.data?.toString();
      if (!payload) {
        throw new Error(`Secret value for ${secret} is undefined.`);
      }
      return payload;
    } catch (error) {
      logger.error(`Error while fetching secret ${secret}`, { error });
      throw error;
    }
  }
}
