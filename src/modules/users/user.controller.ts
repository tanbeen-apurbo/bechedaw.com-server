import type { Request, Response } from 'express';
import { ApiError, sendSuccess } from '../../utils/http.ts';
import { isUserRole } from './user.model.ts';
import { userService } from './user.service.ts';

const getMe = async (req: Request, res: Response) => {
  const user = await userService.getFreshUser(req.user!._id.toHexString());
  const { _id: _ignored, ...publicUser } = user;
  sendSuccess(res, publicUser);
};

const updateMe = async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const user = await userService.updateProfile(req.user!, body, req.file);
  sendSuccess(res, user);
};

const listUsers = async (req: Request, res: Response) => {
  const data = await userService.listUsersAdmin(req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const getUser = async (req: Request, res: Response) => {
  const data = await userService.getUserDetails(req.user!._id.toHexString(), String(req.params.id));
  sendSuccess(res, data);
};

const banUser = async (req: Request, res: Response) => {
  const user = await userService.setUserBanned(req.user!._id.toHexString(), String(req.params.id), true);
  sendSuccess(res, user);
};

const unbanUser = async (req: Request, res: Response) => {
  const user = await userService.setUserBanned(req.user!._id.toHexString(), String(req.params.id), false);
  sendSuccess(res, user);
};

const promoteToSeller = async (req: Request, res: Response) => {
  const user = await userService.promoteToSeller(String(req.params.id));
  sendSuccess(res, user);
};

const updateRole = async (req: Request, res: Response) => {
  const role: unknown = req.body?.role;
  if (!isUserRole(role)) {
    throw new ApiError(400, 'Role must be one of admin, user, or seller.', 'VALIDATION_ERROR');
  }
  const user = await userService.updateUserRole(req.user!._id.toHexString(), String(req.params.id), role);
  sendSuccess(res, user);
};

export const userController = {
  getMe,
  updateMe,
  listUsers,
  getUser,
  banUser,
  unbanUser,
  promoteToSeller,
  updateRole,
};

export default userController;
