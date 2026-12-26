import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate, requireAdmin, requireApprovedSeller } from '../../middleware/auth.ts';
import orderController from './order.controller.ts';

export const orderRouter = Router();

const checkoutLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many checkout attempts. Please wait a moment and try again.',
    code: 'RATE_LIMITED',
  },
});

orderRouter.post('/checkout', authenticate, checkoutLimiter, orderController.checkout);
orderRouter.get('/my', authenticate, orderController.myOrders);
orderRouter.get('/sales', authenticate, requireApprovedSeller, orderController.sales);
orderRouter.get('/admin/all', authenticate, requireAdmin, orderController.adminOrders);
orderRouter.post('/:id/pay', authenticate, checkoutLimiter, orderController.pay);
orderRouter.get('/:id', authenticate, orderController.details);
orderRouter.patch('/:id/ship', authenticate, requireApprovedSeller, orderController.ship);
orderRouter.patch('/:id/deliver', authenticate, orderController.deliver);
orderRouter.patch('/:id/cancel', authenticate, orderController.cancel);
orderRouter.patch('/:id/refund', authenticate, requireAdmin, orderController.refund);

export default orderRouter;
