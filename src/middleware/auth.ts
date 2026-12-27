import type { NextFunction, Request, Response } from 'express';
import type {} from '../types/express.ts';
import { ApiError, pickString } from '../utils/http.ts';
import { loadRequestUser, verifyAccessToken } from '../modules/auth/auth.service.ts';
import type { UserRole } from '../modules/users/user.model.ts';

function readBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return '';
  return header.slice('Bearer '.length).trim();
}

async function resolveUser(req: Request): Promise<void> {
  const token = readBearerToken(req);
  if (!token) return;
  const payload = await verifyAccessToken(token);
  const userId = pickString(payload?.sub);
  if (!userId) return;
  const user = await loadRequestUser(userId);
  if (!user) return;
  if (user.isBanned) {
    throw new ApiError(403, 'Your account has been suspended. Please contact support.', 'ACCOUNT_BANNED');
  }
  req.user = user;
}

/** Requires a cryptographically verified JWT whose subject still exists and is not banned. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = readBearerToken(req);
    if (!token) throw new ApiError(401, 'Authentication required.', 'UNAUTHORIZED');
    const payload = await verifyAccessToken(token);
    const userId = pickString(payload?.sub);
    if (!userId) throw new ApiError(401, 'Invalid or expired session. Please log in again.', 'UNAUTHORIZED');
    const user = await loadRequestUser(userId);
    if (!user) throw new ApiError(401, 'Invalid or expired session. Please log in again.', 'UNAUTHORIZED');
    if (user.isBanned) {
      throw new ApiError(403, 'Your account has been suspended. Please contact support.', 'ACCOUNT_BANNED');
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

/** Attaches req.user when a valid token is supplied, otherwise continues as a guest. */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    await resolveUser(req);
    next();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
      next(error);
      return;
    }
    next();
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new ApiError(401, 'Authentication required.', 'UNAUTHORIZED'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'));
      return;
    }
    next();
  };
}

export const requireAdmin = requireRole('admin');

export const requireApprovedSeller = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    next(new ApiError(401, 'Authentication required.', 'UNAUTHORIZED'));
    return;
  }
  if (req.user.role !== 'seller') {
    next(new ApiError(403, 'Only seller accounts can access this resource.', 'SELLER_ONLY'));
    return;
  }
  if (req.user.sellerStatus !== 'approved') {
    next(
      new ApiError(
        403,
        req.user.sellerStatus === 'pending'
          ? 'Your seller account is pending admin approval.'
          : 'Your seller account is not approved.',
        'SELLER_NOT_APPROVED',
      ),
    );
    return;
  }
  next();
};

/** Sellers (any status) can view their own dashboard status screen. */
export const requireSellerAccount = requireRole('seller');

/** Buyers, pending sellers, and rejected sellers may submit a seller application; approved sellers and admins may not. */
export const requireSellerApplicant = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    next(new ApiError(401, 'Authentication required.', 'UNAUTHORIZED'));
    return;
  }
  const canApply =
    req.user.role === 'user' ||
    (req.user.role === 'seller' &&
      (req.user.sellerStatus === 'pending' || req.user.sellerStatus === 'rejected'));
  if (!canApply) {
    next(new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'));
    return;
  }
  next();
};

/** Allows an approved seller or an admin (used for listing delete). */
export const requireApprovedSellerOrAdmin = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    next(new ApiError(401, 'Authentication required.', 'UNAUTHORIZED'));
    return;
  }
  if (req.user.role === 'admin') {
    next();
    return;
  }
  if (req.user.role !== 'seller' || req.user.sellerStatus !== 'approved') {
    next(
      new ApiError(
        403,
        req.user.role === 'seller'
          ? 'Your seller account is pending admin approval.'
          : 'Only approved sellers can perform this action.',
        req.user.role === 'seller' ? 'SELLER_NOT_APPROVED' : 'SELLER_ONLY',
      ),
    );
    return;
  }
  next();
};
