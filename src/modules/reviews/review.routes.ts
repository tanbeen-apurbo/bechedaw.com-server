import { Router } from 'express';
import { authenticate, requireAdmin } from '../../middleware/auth.ts';
import reviewController from './review.controller.ts';

export const reviewRouter = Router();

// Public routes
reviewRouter.get('/testimonials', reviewController.testimonials);
reviewRouter.get('/listing/:listingId', reviewController.listByListing);
reviewRouter.get('/listing/:listingId/summary', reviewController.listingSummary);
reviewRouter.get('/seller/:sellerId', reviewController.listBySeller);
reviewRouter.get('/seller/:sellerId/summary', reviewController.sellerSummary);

// Authenticated user routes
reviewRouter.post('/', authenticate, reviewController.create);
reviewRouter.get('/my', authenticate, reviewController.mine);

// Admin routes
reviewRouter.get('/admin/all', authenticate, requireAdmin, reviewController.adminList);
reviewRouter.delete('/:id', authenticate, requireAdmin, reviewController.remove);

export default reviewRouter;
