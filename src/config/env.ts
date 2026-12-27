import 'dotenv/config';
import path from 'node:path';

function buildMongoUri(): string {
  const direct = process.env.MONGODB_URI?.trim();
  if (direct) return direct;

  const user = process.env.DB_USER?.trim();
  const password = process.env.DB_PASSWORD?.trim();
  const host = process.env.MONGODB_HOST?.trim();
  if (user && password && host) {
    return `mongodb+srv://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}/?retryWrites=true&w=majority`;
  }
  return '';
}

const corsOrigins = (process.env.CORS_ORIGINS ?? process.env.WEB_URL ?? 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const webUrl = (process.env.WEB_URL ?? process.env.CLIENT_URL ?? 'http://localhost:3000')
  .trim()
  .replace(/\/+$/, '');

const betterAuthSecret = (
  process.env.BETTER_AUTH_SECRET ??
  process.env.JWT_SECRET ??
  ''
).trim();

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? process.env.API_PORT ?? 5000),
  webUrl,
  corsOrigins,
  mongoUri: buildMongoUri(),
  mongoDb: process.env.MONGODB_DB?.trim() || process.env.DB_NAME?.trim() || 'bechedawDB',
  betterAuthSecret,
  betterAuthUrl: (process.env.BETTER_AUTH_URL ?? 'http://localhost:5000').replace(/\/+$/, ''),
  jwtSecret: (process.env.JWT_SECRET ?? betterAuthSecret).trim(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || '7d',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY?.trim() || '',
  stripeCurrency: (process.env.STRIPE_CURRENCY?.trim() || 'bdt').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_AI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || '',
  imgbbApiKey: process.env.IMGBB_API_KEY?.trim() || '',
  imgbbUploadUrl: 'https://api.imgbb.com/1/upload',
  uploadDir: path.resolve(process.cwd(), 'uploads'),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 5 * 1024 * 1024),
} as const;

export function isGoogleAuthConfigured(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

export function isImgbbConfigured(): boolean {
  return Boolean(config.imgbbApiKey);
}

export function assertRuntimeConfig(): void {
  if (!config.mongoUri) {
    throw new Error('MONGODB_URI is not configured. Add it to app/.env or environment settings.');
  }
  if (!config.betterAuthSecret || config.betterAuthSecret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET must be set to at least 32 characters.');
  }
  if (!config.jwtSecret) {
    throw new Error('JWT_SECRET is not configured.');
  }
}
