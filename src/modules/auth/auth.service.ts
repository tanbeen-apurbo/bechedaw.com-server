import { ObjectId } from 'mongodb';
import { auth } from '../../config/auth.ts';
import { db } from '../../config/db.ts';
import { ApiError, pickString } from '../../utils/http.ts';
import { normalizeEmail, validatePasswordPolicy } from '../../utils/password.ts';
import { uploadedFileUrl } from '../../utils/files.ts';
import {
  isSellerStatus,
  toPublicUser,
  usersCollection,
  type SellerStatus,
  type UserDocument,
  type UserRole,
} from '../users/user.model.ts';
import type { RequestUser } from '../../types/request-user.ts';

const authApi = auth.api as unknown as {
  signUpEmail: (input: { body: Record<string, unknown> }) => Promise<{
    token?: string;
    user: { id: string; email: string; name: string };
  }>;
  signInEmail: (input: { body: { email: string; password: string } }) => Promise<{
    token?: string;
    user: { id: string; email: string; name: string };
  }>;
  signJWT: (input: { body: { payload: Record<string, unknown> } }) => Promise<{ token: string }>;
  verifyJWT: (input: { body: { token: string } }) => Promise<{
    payload: Record<string, unknown>;
  }>;
};

export async function signAccessToken(user: {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}): Promise<string> {
  const result = await authApi.signJWT({
    body: {
      payload: {
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    },
  });
  return result.token;
}

export async function verifyAccessToken(token: string): Promise<Record<string, unknown> | null> {
  try {
    const result = await authApi.verifyJWT({ body: { token } });
    return result.payload ?? null;
  } catch {
    return null;
  }
}

function extractAuthErrorMessage(error: unknown): { status: number; message: string; code: string } {
  const anyError = error as {
    status?: number;
    statusCode?: number;
    body?: { message?: string; code?: string };
    message?: string;
  };
  const rawMessage = anyError?.body?.message ?? anyError?.message ?? '';
  const code = anyError?.body?.code ?? '';
  const status = anyError?.status ?? anyError?.statusCode ?? 400;
  const lower = rawMessage.toLowerCase();

  if (lower.includes('already exists') || lower.includes('email already') || code === 'USER_ALREADY_EXISTS') {
    return { status: 409, message: 'An account with this email already exists.', code: 'EMAIL_IN_USE' };
  }
  if (lower.includes('invalid email or password') || code === 'INVALID_EMAIL_OR_PASSWORD') {
    return { status: 401, message: 'Incorrect email or password.', code: 'INVALID_CREDENTIALS' };
  }
  if (lower.includes('password') && lower.includes('least')) {
    return { status: 400, message: rawMessage, code: 'WEAK_PASSWORD' };
  }
  return {
    status: status >= 400 && status < 600 ? status : 400,
    message: rawMessage || 'Authentication failed.',
    code: code || 'AUTH_FAILED',
  };
}

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  roleSelection: 'buy' | 'sell';
  profileImageUrl?: string;
}

export async function registerUser(input: RegisterInput, profileFile?: Express.Multer.File) {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);

  if (name.length < 2) throw new ApiError(400, 'Name must be at least 2 characters.', 'VALIDATION_ERROR');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(400, 'Enter a valid email address.', 'VALIDATION_ERROR');
  }
  const passwordError = validatePasswordPolicy(input.password);
  if (passwordError) throw new ApiError(400, passwordError, 'WEAK_PASSWORD');

  const existing = await usersCollection.findOne({ email });
  if (existing) throw new ApiError(409, 'An account with this email already exists.', 'EMAIL_IN_USE');

  const role: UserRole = input.roleSelection === 'sell' ? 'seller' : 'user';
  const sellerStatus: SellerStatus | null = role === 'seller' ? 'pending' : null;
  const image = profileFile ? await uploadedFileUrl(profileFile) : input.profileImageUrl?.trim() || null;

  let result: { user: { id: string } };
  try {
    result = await authApi.signUpEmail({
      body: {
        name,
        email,
        password: input.password,
        role,
        sellerStatus,
      },
    });
  } catch (error) {
    const mapped = extractAuthErrorMessage(error);
    throw new ApiError(mapped.status, mapped.message, mapped.code);
  }

  const userId = new ObjectId(result.user.id);
  const update: Partial<UserDocument> = {
    role,
    sellerStatus,
    image,
    phone: '',
    address: '',
    businessName: '',
    businessDescription: '',
    isBanned: false,
    wishlist: [],
    updatedAt: new Date(),
  };
  const updated = await usersCollection.findOneAndUpdate(
    { _id: userId },
    { $set: update },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(500, 'Account was created but the profile could not be loaded.', 'ACCOUNT_ERROR');

  const publicUser = toPublicUser(updated);
  const token = await signAccessToken(publicUser);
  return { token, user: publicUser };
}

export async function loginUser(rawEmail: string, password: string) {
  const email = normalizeEmail(rawEmail);
  if (!email || !password) {
    throw new ApiError(400, 'Email and password are required.', 'VALIDATION_ERROR');
  }

  let result: { user: { id: string } };
  try {
    result = await authApi.signInEmail({ body: { email, password } });
  } catch (error) {
    const mapped = extractAuthErrorMessage(error);
    throw new ApiError(mapped.status, mapped.message, mapped.code);
  }

  const userId = new ObjectId(result.user.id);
  const doc = await usersCollection.findOne({ _id: userId });
  if (!doc) throw new ApiError(401, 'Incorrect email or password.', 'INVALID_CREDENTIALS');
  if (doc.isBanned) {
    throw new ApiError(403, 'Your account has been suspended. Please contact support.', 'ACCOUNT_BANNED');
  }

  const publicUser = toPublicUser(doc);
  const token = await signAccessToken(publicUser);
  return { token, user: publicUser };
}

/**
 * Completes a Google (Better Auth) sign-in: loads the user created/linked by
 * Better Auth, fills in marketplace profile defaults and issues an API JWT.
 */
export async function loginWithOAuthUser(userId: string) {
  if (!/^[0-9a-fA-F]{24}$/.test(userId)) {
    throw new ApiError(401, 'Google sign-in could not be completed.', 'INVALID_CREDENTIALS');
  }
  const _id = new ObjectId(userId);
  let doc = await usersCollection.findOne({ _id });
  if (!doc) throw new ApiError(401, 'Google sign-in could not be completed.', 'INVALID_CREDENTIALS');
  if (doc.isBanned) {
    throw new ApiError(403, 'Your account has been suspended. Please contact support.', 'ACCOUNT_BANNED');
  }

  const patch: Partial<UserDocument> = {};
  if (!isRole(doc.role)) patch.role = 'user';
  if (doc.sellerStatus === undefined) patch.sellerStatus = null;
  if (doc.isBanned === undefined) patch.isBanned = false;
  if (!Array.isArray(doc.wishlist)) patch.wishlist = [];
  if (typeof doc.phone !== 'string') patch.phone = '';
  if (typeof doc.address !== 'string') patch.address = '';
  if (typeof doc.businessName !== 'string') patch.businessName = '';
  if (typeof doc.businessDescription !== 'string') patch.businessDescription = '';
  if (doc.emailVerified === undefined) patch.emailVerified = true;
  if (Object.keys(patch).length > 0) {
    patch.updatedAt = new Date();
    const updated = await usersCollection.findOneAndUpdate(
      { _id },
      { $set: patch },
      { returnDocument: 'after' },
    );
    if (!updated) throw new ApiError(401, 'Google sign-in could not be completed.', 'INVALID_CREDENTIALS');
    doc = updated;
  }

  const publicUser = toPublicUser(doc);
  const token = await signAccessToken(publicUser);
  return { token, user: publicUser };
}

export async function loadRequestUser(userId: string): Promise<RequestUser | null> {
  if (!/^[0-9a-fA-F]{24}$/.test(userId)) return null;
  const doc = await usersCollection.findOne({ _id: new ObjectId(userId) });
  if (!doc) return null;
  const publicUser = toPublicUser(doc);
  return { ...publicUser, _id: doc._id };
}

export function isRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'user' || value === 'seller';
}

export function normalizeSellerStatus(value: unknown): SellerStatus | null {
  return isSellerStatus(value) ? value : null;
}

export const authService = {
  registerUser,
  loginUser,
  loginWithOAuthUser,
  loadRequestUser,
  signAccessToken,
  verifyAccessToken,
};

export default authService;
