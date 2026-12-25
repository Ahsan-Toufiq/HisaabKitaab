import express from 'express';
import { createHkApi } from './app.js';

export function createHkListener({ trustProxyHops = 0, ...options }) {
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    throw new Error('Invalid HK proxy hop count.');
  }
  const api = createHkApi(options);
  const app = express();
  app.disable('x-powered-by');
  if (trustProxyHops) app.set('trust proxy', trustProxyHops);
  app.use('/api/hk', api.router);
  return { handle: app, close: api.close };
}
