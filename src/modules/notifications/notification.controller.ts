import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/http.ts';
import { notificationService } from './notification.service.ts';

const list = async (req: Request, res: Response) => {
  const data = await notificationService.list(req.user!._id, req.query.page, req.query.limit);
  sendSuccess(res, data);
};

const markRead = async (req: Request, res: Response) => {
  const data = await notificationService.markRead(req.user!._id, String(req.params.id));
  sendSuccess(res, data);
};

const markAllRead = async (req: Request, res: Response) => {
  await notificationService.markAllRead(req.user!._id);
  sendSuccess(res, { message: 'All notifications marked as read.' });
};

export const notificationController = { list, markRead, markAllRead };
export default notificationController;
