import { Router } from 'express';
import { authenticate, requireAdmin } from '../../middleware/auth.ts';
import { uploadSingleImage } from '../../utils/files.ts';
import userController from './user.controller.ts';

export const userRouter = Router();

userRouter.get('/me', authenticate, userController.getMe);
userRouter.patch('/me', authenticate, uploadSingleImage, userController.updateMe);

userRouter.get('/', authenticate, requireAdmin, userController.listUsers);
userRouter.get('/:id', authenticate, requireAdmin, userController.getUser);
userRouter.patch('/:id/ban', authenticate, requireAdmin, userController.banUser);
userRouter.patch('/:id/unban', authenticate, requireAdmin, userController.unbanUser);
userRouter.patch('/:id/promote', authenticate, requireAdmin, userController.promoteToSeller);
userRouter.patch('/:id/role', authenticate, requireAdmin, userController.updateRole);

export default userRouter;
