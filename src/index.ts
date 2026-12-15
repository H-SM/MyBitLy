/**
 * Long-running entrypoint: local development (`yarn dev`) and the Docker image.
 *
 * The serverless deployment does NOT come through here - Vercel imports
 * `api/index.ts`, which exports the same app without a listener. Anything that
 * belongs to the app itself goes in `src/app.ts` so both paths get it.
 */
import { createApp } from './app';
import logger from './config/logger';

const { PORT } = process.env;

const app = createApp();

app.listen(PORT, () => {
  try {
    logger.info(`Listening at http://localhost:${PORT}`);
  } catch (error) {
    logger.error(error);
  }
});

export default app;
