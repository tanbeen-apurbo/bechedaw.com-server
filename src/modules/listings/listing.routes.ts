import { Router } from 'express';
import {
  authenticate,
  optionalAuth,
  requireAdmin,
  requireApprovedSeller,
  requireApprovedSellerOrAdmin,
} from '../../middleware/auth.ts';
import { uploadListingImages } from '../../utils/files.ts';
import listingController from './listing.controller.ts';

export const listingRouter = Router();

listingRouter.get('/', optionalAuth, listingController.list);
listingRouter.get('/featured', listingController.featured);
listingRouter.get('/seller/mine', authenticate, requireApprovedSeller, listingController.listMine);
listingRouter.post('/', authenticate, requireApprovedSeller, uploadListingImages, listingController.create);

listingRouter.get('/admin/all', authenticate, requireAdmin, listingController.listAdmin);
listingRouter.patch('/admin/:id/:action', authenticate, requireAdmin, listingController.adminAction);

listingRouter.get('/:id', optionalAuth, listingController.getOne);
listingRouter.patch('/:id', authenticate, requireApprovedSeller, uploadListingImages, listingController.update);
listingRouter.delete('/:id', authenticate, requireApprovedSellerOrAdmin, listingController.remove);

export default listingRouter;
