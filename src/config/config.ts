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
    // Optional since the service deploys to Vercel rather than GCP: there is no
    // project to address, and runtime config arrives as Vercel environment
    // variables instead of through Secret Manager. Still read when it is set, so
    // the container-on-GCP path keeps Cloud Logging and firebase-admin pointed
    // at the right project.
    this.PROJECT_ID = this.getOptionalEnvVar('PROJECT_ID');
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
