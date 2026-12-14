import admin from 'firebase-admin';

import { CONFIG } from './config';

const config = {
  projectId: CONFIG.PROJECT_ID,
};

export const firebase = admin.apps.length > 0 ? admin.app() : admin.initializeApp(config);
