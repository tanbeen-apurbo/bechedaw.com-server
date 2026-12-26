import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate, requireAdmin } from '../../middleware/auth.ts';
import paymentController from './payment.controller.ts';

export const paymentRouter = Router();

const verifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 80,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many payment verification attempts. Please wait a moment and try again.',
    code: 'RATE_LIMITED',
  },
});

// Server-side Stripe verification without webhooks.
paymentRouter.post('/verify', authenticate, verifyLimiter, paymentController.verify);
paymentRouter.get('/status/:orderId', authenticate, verifyLimiter, paymentController.status);
paymentRouter.get('/admin/all', authenticate, requireAdmin, paymentController.adminList);

export default paymentRouter;
