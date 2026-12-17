import express from 'express';

import urlRouter from './url';

const router = express.Router();

router.get('/', (req, res) => {
  res.send({
    name: 'mybitly',
    message: 'MyBitLy Service is up and running!',
    docs: '/docs',
    endpoints: ['POST /v1/urls', 'GET /{shortCode}'],
  });
});

router.use(urlRouter);

export default router;
