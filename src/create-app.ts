import express, { type NextFunction, type Request, type Response } from 'express';
import cors, { type CorsOptions } from 'cors';
import multer from 'multer';
import { toNodeHandler } from 'better-auth/node';
import { ZodError } from 'zod';
import { assertRuntimeConfig, config, isGoogleAuthConfigured, isImgbbConfigured } from './config/env.ts';
import { auth } from './config/auth.ts';
import { connectToMongoDB, isMongoConnected } from './config/db.ts';
import { isStripeConfigured } from './services/stripe.ts';
import { apiRouter } from './routes/index.ts';
import { ApiError, sendError } from './utils/http.ts';

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  const normalized = origin.replace(/\/+$/, '');
  if (config.corsOrigins.includes(normalized)) return true;
  // Local development convenience across ports.
  if (config.nodeEnv !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
    return true;
  }
  return false;
}

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) callback(null, true);
    else callback(new ApiError(403, 'Origin is not allowed by CORS policy.', 'CORS_BLOCKED'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With'],
  exposedHeaders: ['Content-Length'],
  credentials: false,
  maxAge: 86400,
  optionsSuccessStatus: 204,
};

export function createApp(app = express()) {
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(cors(corsOptions));

  // Better Auth handles email/password + Google OAuth endpoints at /api/auth/*.
  // Mounted before json parsing because the handler consumes the raw request stream.
  app.all('/api/auth/*splat', toNodeHandler(auth));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      index: false,
      fallthrough: true,
      maxAge: '1d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    }),
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.use('/api', async (_req, res, next) => {
    try {
      assertRuntimeConfig();
      await connectToMongoDB();
      next();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[api] Database connection failed:', message);
      sendError(res, 503, 'The API database is temporarily unavailable. Please try again.', 'DATABASE_UNAVAILABLE');
    }
  });

  app.get('/', (_req, res) => {
    res.json({
      success: true,
      data: {
        name: 'Bechedaw.com API',
        description: 'Community buy & sell marketplace API',
        health: '/api/health',
        apiBase: '/api/v1',
      },
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        status: 'ok',
        service: 'bechedaw-api',
        database: isMongoConnected() ? 'connected' : 'disconnected',
        stripeConfigured: isStripeConfigured(),
        aiConfigured: Boolean(config.geminiApiKey),
        googleAuthConfigured: isGoogleAuthConfigured(),
        imgbbConfigured: isImgbbConfigured(),
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use('/api/v1', apiRouter);

  app.use((_req, res) => {
    sendError(res, 404, 'Route not found.', 'NOT_FOUND');
  });

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof ApiError) {
      sendError(res, error.status, error.message, error.code, error.details);
      return;
    }
    if (error instanceof ZodError) {
      const details = error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      sendError(res, 400, details[0]?.message ?? 'Invalid request data.', 'VALIDATION_ERROR', details);
      return;
    }
    if (error instanceof multer.MulterError) {
      const message =
        error.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file is too large.'
          : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE'
            ? 'Too many files or an unexpected file field was uploaded.'
            : 'File upload failed.';
      sendError(res, 400, message, 'UPLOAD_ERROR');
      return;
    }
    const maybeBodyError = error as { type?: string; status?: number };
    if (maybeBodyError?.type === 'entity.parse.failed') {
      sendError(res, 400, 'Request body contains invalid JSON.', 'INVALID_JSON');
      return;
    }
    if (maybeBodyError?.type === 'entity.too.large') {
      sendError(res, 413, 'Request body is too large.', 'PAYLOAD_TOO_LARGE');
      return;
    }
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[api] Unhandled error:', message);
    sendError(res, 500, 'Something went wrong on the server. Please try again.', 'INTERNAL_ERROR');
  });

  return app;
}

export default createApp;
