import { Router } from 'express';
import { config } from '../config/env.ts';
import { isMongoConnected } from '../config/db.ts';
import { isStripeConfigured } from '../services/stripe.ts';
import { aiRouter } from '../modules/ai/ai.routes.ts';
import { authRouter } from '../modules/auth/auth.routes.ts';
import { categoryRouter } from '../modules/categories/category.routes.ts';
import { dashboardRouter } from '../modules/dashboard/dashboard.routes.ts';
import { listingRouter } from '../modules/listings/listing.routes.ts';
import { newsletterRouter } from '../modules/newsletter/newsletter.routes.ts';
import { notificationRouter } from '../modules/notifications/notification.routes.ts';
import { orderRouter } from '../modules/orders/order.routes.ts';
import { paymentRouter } from '../modules/payments/payment.routes.ts';
import { reviewRouter } from '../modules/reviews/review.routes.ts';
import { sellerApplicationRouter } from '../modules/sellerApplications/sellerApplication.routes.ts';
import { userRouter } from '../modules/users/user.routes.ts';
import { wishlistRouter } from '../modules/wishlist/wishlist.routes.ts';

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      service: 'bechedaw-api',
      database: isMongoConnected() ? 'connected' : 'disconnected',
      stripeConfigured: isStripeConfigured(),
      aiConfigured: Boolean(config.geminiApiKey),
      timestamp: new Date().toISOString(),
    },
  });
});

apiRouter.use('/auth', authRouter);
apiRouter.use('/users', userRouter);
apiRouter.use('/categories', categoryRouter);
apiRouter.use('/listings', listingRouter);
apiRouter.use('/seller-applications', sellerApplicationRouter);
apiRouter.use('/wishlist', wishlistRouter);
apiRouter.use('/orders', orderRouter);
apiRouter.use('/payments', paymentRouter);
apiRouter.use('/reviews', reviewRouter);
apiRouter.use('/notifications', notificationRouter);
apiRouter.use('/dashboard', dashboardRouter);
apiRouter.use('/ai', aiRouter);
apiRouter.use('/newsletter', newsletterRouter);

apiRouter.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'API route not found.',
    code: 'NOT_FOUND',
  });
});

export default apiRouter;
