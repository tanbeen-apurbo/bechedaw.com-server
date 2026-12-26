import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { db, mongoClient } from './db.ts';
import { config } from './env.ts';

/**
 * Better Auth owns credential storage (user/account collections in MongoDB).
 * The JWT plugin signs short-lived access tokens (EdDSA/JWKS) that the Express
 * middleware cryptographically verifies before trusting any claim.
 */
export const auth = betterAuth({
  baseURL: config.betterAuthUrl,
  secret: config.betterAuthSecret,
  database: mongodbAdapter(db, { client: mongoClient }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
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
