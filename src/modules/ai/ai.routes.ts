import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { optionalAuth } from '../../middleware/auth.ts';
import aiController from './ai.controller.ts';

export const aiRouter = Router();

const assistantLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many assistant requests. Please wait a moment and try again.',
    code: 'RATE_LIMITED',
  },
});

aiRouter.post('/assistant', optionalAuth, assistantLimiter, aiController.assistant);
aiRouter.post('/chat', optionalAuth, assistantLimiter, aiController.assistant);

export default aiRouter;
