import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { db, mongoClient } from './db.ts';
import { config, isGoogleAuthConfigured } from './env.ts';

const trustedOrigins = Array.from(
  new Set([config.betterAuthUrl, config.webUrl, ...config.corsOrigins].filter(Boolean)),
);

const socialProviders = isGoogleAuthConfigured()
  ? {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
      },
    }
  : undefined;

/**
 * Better Auth owns credential storage (user/account collections in MongoDB).
 * The JWT plugin signs short-lived access tokens (EdDSA/JWKS) that the Express
 * middleware cryptographically verifies before trusting any claim.
 * Google OAuth is handled by Better Auth's Google social provider; the Express
 * callback bridge then exchanges the Better Auth session for an API JWT.
 */
export const auth = betterAuth({
  baseURL: config.betterAuthUrl,
  secret: config.betterAuthSecret,
  database: mongodbAdapter(db, { client: mongoClient }),
  trustedOrigins,
  ...(socialProviders ? { socialProviders } : {}),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
  },
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ['google'],
      // Email/password sign-ups in this app are not email-verified, so allow a
      // verified Google account with the same email to link to an existing user.
      requireLocalEmailVerified: false,
    },
  },
  user: {
    additionalFields: {
      role: {
        type: 'string',
        required: false,
        defaultValue: 'user',
        input: true,
      },
      sellerStatus: {
        type: 'string',
        required: false,
        input: true,
      },
      phone: {
        type: 'string',
        required: false,
        input: true,
      },
      address: {
        type: 'string',
        required: false,
        input: true,
      },
      businessName: {
        type: 'string',
        required: false,
        input: true,
      },
      businessDescription: {
        type: 'string',
        required: false,
        input: true,
      },
      isBanned: {
        type: 'boolean',
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },
  plugins: [
    jwt({
      jwt: {
        issuer: 'bechedaw',
        audience: 'bechedaw-api',
        expirationTime: config.jwtExpiresIn,
      },
    }),
  ],
});
