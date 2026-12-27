import type { Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../../config/auth.ts';
import { config, isGoogleAuthConfigured } from '../../config/env.ts';
import { ApiError, pickString, sendSuccess } from '../../utils/http.ts';
import { authService } from './auth.service.ts';

const socialApi = auth.api as unknown as {
  signInSocial: (input: {
    body: {
      provider: 'google';
      callbackURL: string;
      errorCallbackURL: string;
      newUserCallbackURL?: string;
      disableRedirect?: boolean;
    };
    headers: Headers;
    returnHeaders: true;
  }) => Promise<{ headers: Headers; response: { url?: string } }>;
  getSession: (input: { headers: Headers }) => Promise<{ user?: { id?: string } } | null>;
};

function sanitizeNext(value: unknown): string {
  const raw = pickString(value);
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || raw.length > 300) {
    return '';
  }
  return raw;
}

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

/**
 * Kicks off the Google OAuth flow through Better Auth's Google provider.
 * Better Auth stores the OAuth state cookie, then we redirect the browser to Google.
 */
const googleStart = async (req: Request, res: Response) => {
  if (!isGoogleAuthConfigured()) {
    throw new ApiError(503, 'Google sign-in is not configured on the server.', 'GOOGLE_NOT_CONFIGURED');
  }
  const next = sanitizeNext(req.query.next);
  const completeBase = `${config.betterAuthUrl}/api/v1/auth/google/complete`;
  const callbackURL = next ? `${completeBase}?next=${encodeURIComponent(next)}` : completeBase;
  const errorCallbackURL = `${config.webUrl}/login?error=google`;

  const { headers, response } = await socialApi.signInSocial({
    body: {
      provider: 'google',
      callbackURL,
      errorCallbackURL,
      newUserCallbackURL: callbackURL,
      disableRedirect: true,
    },
    headers: fromNodeHeaders(req.headers),
    returnHeaders: true,
  });

  const url = response?.url;
  if (!url) {
    throw new ApiError(502, 'Could not start Google sign-in. Please try again.', 'GOOGLE_START_FAILED');
  }

  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const cookie of setCookies) res.append('Set-Cookie', cookie);
  res.redirect(302, url);
};

/**
 * Google returns to Better Auth's /api/auth/callback/google, which creates a
 * Better Auth session and redirects here. We exchange that session for the
 * marketplace API JWT and hand it to the frontend callback page via the URL hash.
 */
const googleComplete = async (req: Request, res: Response) => {
  const next = sanitizeNext(req.query.next);
  const fail = (code: string) => {
    const params = new URLSearchParams({ error: code });
    res.redirect(302, `${config.webUrl}/login?${params.toString()}`);
  };

  try {
    const session = await socialApi.getSession({ headers: fromNodeHeaders(req.headers) });
    const userId = session?.user?.id;
    if (!userId) {
      fail('google');
      return;
    }
    const result = await authService.loginWithOAuthUser(userId);
    const query = next ? `?next=${encodeURIComponent(next)}` : '';
    res.redirect(
      302,
      `${config.webUrl}/auth/google/callback${query}#token=${encodeURIComponent(result.token)}`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
      fail('google_suspended');
      return;
    }
    console.error(
      '[auth] Google sign-in completion failed:',
      error instanceof Error ? error.message : String(error),
    );
    fail('google');
  }
};

export const authController = { register, login, me, logout, googleStart, googleComplete };
export default authController;
