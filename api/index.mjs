import { createApp } from '../backend/src/index.js';
import { connect } from '../backend/src/models.js';

const app = createApp();
app.set('trust proxy', 1);
let ready;

export default async function handler(req, res) {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32 || !process.env.WEB_ORIGIN || process.env.COOKIE_SECURE !== 'true') return res.status(503).json({ message: 'Server is not configured' });
    ready ||= connect(process.env.MONGODB_URI).catch(error => { ready = undefined; throw error; });
  try { await ready; } catch (error) { const names = ['Error', 'TypeError', 'MongoInvalidArgumentError', 'MongoRuntimeError', 'MongoNetworkError', 'MongoServerError', 'MongooseError', 'MongoParseError', 'MongoServerSelectionError', 'MongooseServerSelectionError']; const codes = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ESERVFAIL']; console.error('DB failure:', names.includes(error?.name) ? error.name : 'unclassified', codes.includes(error?.code) || Number.isInteger(error?.code) ? error.code : 'no-code'); return res.status(503).json({ message: 'Database unavailable' }); }
      return app(req, res);
}