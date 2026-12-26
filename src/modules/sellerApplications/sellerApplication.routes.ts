import { Router } from 'express';
import { authenticate, requireAdmin, requireSellerApplicant } from '../../middleware/auth.ts';
import { uploadDocument } from '../../utils/files.ts';
import sellerApplicationController from './sellerApplication.controller.ts';

export const sellerApplicationRouter = Router();

sellerApplicationRouter.post(
  '/',
  authenticate,
  requireSellerApplicant,
  uploadDocument,
  sellerApplicationController.apply,
);
sellerApplicationRouter.get('/me', authenticate, sellerApplicationController.mine);
sellerApplicationRouter.get('/', authenticate, requireAdmin, sellerApplicationController.listAdmin);
sellerApplicationRouter.patch('/:id/approve', authenticate, requireAdmin, sellerApplicationController.approve);
sellerApplicationRouter.patch('/:id/reject', authenticate, requireAdmin, sellerApplicationController.reject);

export default sellerApplicationRouter;
