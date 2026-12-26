import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { db } from '../../config/db.ts';
import { ApiError, asyncHandler, pickString, sendSuccess } from '../../utils/http.ts';

interface NewsletterSubscriberDocument {
  _id?: unknown;
  email: string;
  createdAt: Date;
  updatedAt: Date;
}

const newsletterCollection = db.collection<NewsletterSubscriberDocument>('newsletterSubscribers');

export const newsletterRouter = Router();

const newsletterLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many subscription attempts. Please try again later.',
    code: 'RATE_LIMITED',
  },
});

newsletterRouter.post(
  '/',
  newsletterLimiter,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = pickString(body.email).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new ApiError(400, 'Enter a valid email address.', 'VALIDATION_ERROR');
    }
    const now = new Date();
    await newsletterCollection.updateOne(
      { email },
      { $set: { email, updatedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true },
    );
    sendSuccess(res, { email, subscribed: true, message: 'You are subscribed to Bechedaw.com updates.' }, 201);
  }),
);

export default newsletterRouter;
