import dotenv from 'dotenv';

dotenv.config({ quiet: true });

class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

class Config {
  readonly NODE_ENV: string;
  readonly PROJECT_ID: string;

  constructor() {
    this.NODE_ENV = this.getRequiredEnvVar('NODE_ENV');
    this.PROJECT_ID = this.getRequiredEnvVar('PROJECT_ID');
  }

  private getRequiredEnvVar(name: string): string {
    const value = process.env[name];
    if (value === undefined || value === null || value.trim() === '') {
      if (this.NODE_ENV && this.NODE_ENV === 'test') {
        // Testing environment
        return '';
      }

      throw new ConfigError(`Required environment variable "${name}" is missing or empty`);
    }
    return value;
  }

  private getOptionalEnvVar(name: string): string {
    return process.env[name] || '';
  }
}

let configInstance: Config;

try {
  configInstance = new Config();
} catch (error) {
  console.error('Failed to initialize configuration:', error);
  process.exit(1); // Exit the process if config fails
}

export const CONFIG = configInstance;
