/**
 * Vercel serverless entrypoint.
 *
 * Vercel invokes the default export once per request instead of running a
 * listener, so this file adapts the shared app rather than duplicating it.
 * `src/index.ts` is the listening entrypoint for local dev and the container.
 *
 * Runtime configuration (DATABASE_URL and friends) comes from Vercel project
 * environment variables - there is no GCP Secret Manager fetch here. See the
 * deployment section of the README.
 */
import { createApp } from '../src/app';

const app = createApp();

export default app;
