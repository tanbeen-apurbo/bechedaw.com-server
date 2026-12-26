import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/http.ts';
import { dashboardService } from './dashboard.service.ts';

const adminOverview = async (_req: Request, res: Response) => {
  sendSuccess(res, await dashboardService.getAdminOverview());
};

const sellerOverview = async (req: Request, res: Response) => {
  sendSuccess(res, await dashboardService.getSellerOverview(req.user!._id));
};

const userOverview = async (req: Request, res: Response) => {
  sendSuccess(res, await dashboardService.getUserOverview(req.user!._id));
};

export const dashboardController = { adminOverview, sellerOverview, userOverview };
export default dashboardController;
