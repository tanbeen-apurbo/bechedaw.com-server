import { Router } from 'express';
import {
  authenticate,
  requireAdmin,
  requireApprovedSeller,
} from '../../middleware/auth.ts';
import dashboardController from './dashboard.controller.ts';

export const dashboardRouter = Router();

dashboardRouter.get('/admin/overview', authenticate, requireAdmin, dashboardController.adminOverview);
dashboardRouter.get('/seller/overview', authenticate, requireApprovedSeller, dashboardController.sellerOverview);
dashboardRouter.get('/user/overview', authenticate, dashboardController.userOverview);

export default dashboardRouter;
