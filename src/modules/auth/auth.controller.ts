import type { Request, Response } from 'express';
import { ApiError, pickString, sendSuccess } from '../../utils/http.ts';
import { authService } from './auth.service.ts';

const register = async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const roleSelectionRaw = pickString(body.roleSelection).toLowerCase();
  const roleRaw = pickString(body.role).toLowerCase();
  let roleSelection: 'buy' | 'sell';
  if (roleSelectionRaw === 'sell' || roleRaw === 'seller') roleSelection = 'sell';
  else if (roleSelectionRaw === 'buy' || roleRaw === 'user' || roleRaw === '') roleSelection = 'buy';
  else throw new ApiError(400, 'Role selection must be Buy or Sell.', 'VALIDATION_ERROR');

  const result = await authService.registerUser(
    {
      name: pickString(body.name),
      email: pickString(body.email),
      password: typeof body.password === 'string' ? body.password : '',
      roleSelection,
      profileImageUrl: pickString(body.profileImage),
    },
    req.file,
  );
  sendSuccess(res, result, 201);
};

const login = async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const result = await authService.loginUser(
    pickString(body.email),
    typeof body.password === 'string' ? body.password : '',
  );
  sendSuccess(res, result);
};

const me = async (req: Request, res: Response) => {
  const { _id: _ignored, ...user } = req.user!;
  sendSuccess(res, user);
};

const logout = async (_req: Request, res: Response) => {
  // Tokens are stateless and short-lived; the client discards the bearer token.
  sendSuccess(res, { message: 'Logged out successfully.' });
};

export const authController = { register, login, me, logout };
export default authController;
