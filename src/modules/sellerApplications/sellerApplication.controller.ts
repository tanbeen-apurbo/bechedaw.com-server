import type { Request, Response } from 'express';
import { ApiError, sendSuccess } from '../../utils/http.ts';
import { sellerApplicationService } from './sellerApplication.service.ts';

const apply = async (req: Request, res: Response) => {
  const application = await sellerApplicationService.applyForSeller(
    req.user!,
    (req.body ?? {}) as Record<string, unknown>,
    req.file,
  );
  sendSuccess(res, application, 201);
};

const mine = async (req: Request, res: Response) => {
  const data = await sellerApplicationService.getMyApplications(req.user!._id);
  sendSuccess(res, data);
};

const listAdmin = async (req: Request, res: Response) => {
  const data = await sellerApplicationService.listApplicationsAdmin(req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const approve = async (req: Request, res: Response) => {
  const application = await sellerApplicationService.reviewApplication(
    req.user!._id.toHexString(),
    String(req.params.id),
    'approved',
  );
  sendSuccess(res, application);
};

const reject = async (req: Request, res: Response) => {
  const reason = req.body?.reason ?? req.body?.rejectionReason;
  if (!reason || typeof reason !== 'string' || !reason.trim()) {
    throw new ApiError(400, 'Provide a rejection reason.', 'VALIDATION_ERROR');
  }
  const application = await sellerApplicationService.reviewApplication(
    req.user!._id.toHexString(),
    String(req.params.id),
    'rejected',
    reason,
  );
  sendSuccess(res, application);
};

export const sellerApplicationController = { apply, mine, listAdmin, approve, reject };
export default sellerApplicationController;
