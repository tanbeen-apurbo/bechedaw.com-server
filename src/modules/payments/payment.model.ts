import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export const PAYMENT_RECORD_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;
export type PaymentRecordStatus = (typeof PAYMENT_RECORD_STATUSES)[number];

export interface PaymentDocument {
  _id: ObjectId;
  orderId: ObjectId;
  transactionId: string;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  amount: number;
  currency: string;
  method: 'stripe';
  status: PaymentRecordStatus;
  gatewayResponse: Record<string, unknown>;
  paidAt?: Date | null;
  refundedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function isPaymentRecordStatus(value: unknown): value is PaymentRecordStatus {
  return typeof value === 'string' && (PAYMENT_RECORD_STATUSES as readonly string[]).includes(value);
}

export const paymentsCollection = db.collection<PaymentDocument>('payments');
