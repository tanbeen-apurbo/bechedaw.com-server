import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../../middleware/auth.ts';
import { uploadSingleImage } from '../../utils/files.ts';
import authController from './auth.controller.ts';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please wait a few minutes and try again.',
    code: 'RATE_LIMITED',
  },
});

authRouter.post('/register', authLimiter, uploadSingleImage, authController.register);
authRouter.post('/login', authLimiter, authController.login);
authRouter.get('/me', authenticate, authController.me);
authRouter.post('/logout', authenticate, authController.logout);

export default authRouter;
