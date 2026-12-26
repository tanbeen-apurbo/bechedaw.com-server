import { Router } from 'express';
import { authenticate } from '../../middleware/auth.ts';
import notificationController from './notification.controller.ts';

export const notificationRouter = Router();

notificationRouter.use(authenticate);
notificationRouter.get('/', notificationController.list);
notificationRouter.patch('/read-all', notificationController.markAllRead);
notificationRouter.patch('/:id/read', notificationController.markRead);

export default notificationRouter;
