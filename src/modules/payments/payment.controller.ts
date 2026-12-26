import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/http.ts';
import { paymentService } from './payment.service.ts';

const verify = async (req: Request, res: Response) => {
  const data = await paymentService.verifyCheckoutSession(req.user!, req.body?.sessionId);
  sendSuccess(res, data);
};

const status = async (req: Request, res: Response) => {
  const data = await paymentService.syncPaymentStatus(req.user!, String(req.params.orderId));
  sendSuccess(res, data);
};

const adminList = async (req: Request, res: Response) => {
  const data = await paymentService.listAdminPayments(req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

export const paymentController = { verify, status, adminList };
export default paymentController;
