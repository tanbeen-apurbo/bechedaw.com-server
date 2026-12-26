import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_PAYMENT_STATUSES = ['unpaid', 'paid', 'failed', 'refunded'] as const;
export type OrderPaymentStatus = (typeof ORDER_PAYMENT_STATUSES)[number];

export interface OrderListingSnapshot {
  title: string;
  image: string | null;
  price: number;
  condition: string;
  location: string;
  categoryName: string | null;
}

export interface OrderDocument {
  _id: ObjectId;
  orderNumber: string;
  buyerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  listingSnapshot: OrderListingSnapshot;
  amount: number;
  currency: 'BDT';
  status: OrderStatus;
  paymentStatus: OrderPaymentStatus;
  shippingAddress: string;
  shippingPhone: string;
  stripeSessionId?: string | null;
  transactionId?: string | null;
  paidAt?: Date | null;
  shippedAt?: Date | null;
  deliveredAt?: Date | null;
  cancelledAt?: Date | null;
  refundedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function isOrderPaymentStatus(value: unknown): value is OrderPaymentStatus {
  return typeof value === 'string' && (ORDER_PAYMENT_STATUSES as readonly string[]).includes(value);
}

export const ordersCollection = db.collection<OrderDocument>('orders');
