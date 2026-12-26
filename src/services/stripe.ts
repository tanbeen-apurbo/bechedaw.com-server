import Stripe from 'stripe';
import { config } from '../config/env.ts';
import { ApiError } from '../utils/http.ts';

let stripeClient: Stripe | null = null;

export function isStripeConfigured(): boolean {
  return Boolean(config.stripeSecretKey);
}

export function getStripe(): Stripe {
  if (!config.stripeSecretKey) {
    throw new ApiError(
      503,
      'Stripe payments are not configured. Add STRIPE_SECRET_KEY to the server environment.',
      'STRIPE_NOT_CONFIGURED',
    );
  }
  if (!stripeClient) {
    stripeClient = new Stripe(config.stripeSecretKey);
  }
  return stripeClient;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf',
  'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf',
]);

/** Converts a major-unit amount (e.g. BDT taka) into Stripe's smallest unit. */
export function toStripeMinorUnits(amount: number, currency: string): number {
  if (ZERO_DECIMAL_CURRENCIES.has(currency.toLowerCase())) return Math.round(amount);
  return Math.round(amount * 100);
}

export function mapStripeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const stripeError = error as {
    type?: string;
    code?: string;
    statusCode?: number;
    message?: string;
  };
  const type = stripeError?.type ?? '';
  const statusCode = stripeError?.statusCode;

  if (type === 'StripeInvalidRequestError' || statusCode === 400 || statusCode === 404) {
    return new ApiError(
      502,
      'Stripe could not process this payment request. Please try again.',
      'STRIPE_REQUEST_FAILED',
    );
  }
  if (type === 'StripeAuthenticationError' || statusCode === 401) {
    return new ApiError(
      503,
      'Payment gateway credentials are invalid. Please contact support.',
      'STRIPE_AUTH_FAILED',
    );
  }
  if (type === 'StripeRateLimitError' || statusCode === 429) {
    return new ApiError(
      503,
      'The payment gateway is busy right now. Please try again in a moment.',
      'STRIPE_RATE_LIMITED',
    );
  }
  if (type === 'StripeAPIError' || (typeof statusCode === 'number' && statusCode >= 500)) {
    return new ApiError(
      502,
      'The payment gateway is temporarily unavailable. Your order is safe; please try again.',
      'STRIPE_UNAVAILABLE',
    );
  }
  if (type === 'StripeConnectionError') {
    return new ApiError(
      502,
      'Could not reach the payment gateway. Check your connection and try again.',
      'STRIPE_CONNECTION_ERROR',
    );
  }
  return new ApiError(
    502,
    'Payment verification failed temporarily. Please try again.',
    'STRIPE_ERROR',
  );
}

export const stripeService = {
  isStripeConfigured,
  getStripe,
  toStripeMinorUnits,
  mapStripeError,
};

export default stripeService;
