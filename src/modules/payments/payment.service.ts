import type Stripe from 'stripe';
import { ObjectId } from 'mongodb';
import { withTransaction } from '../../config/db.ts';
import { config } from '../../config/env.ts';
import { ApiError, buildPagination, escapeRegex, pickString } from '../../utils/http.ts';
import { requireObjectId, toObjectId } from '../../utils/ids.ts';
import type { RequestUser } from '../../types/request-user.ts';
import {
  getStripe,
  isStripeConfigured,
  mapStripeError,
  toStripeMinorUnits,
} from '../../services/stripe.ts';
import {
  listingsCollection,
  PUBLIC_LISTING_STATUSES,
  type ListingDocument,
} from '../listings/listing.model.ts';
import { notificationService } from '../notifications/notification.service.ts';
import {
  ordersCollection,
  type OrderDocument,
} from '../orders/order.model.ts';
import { usersCollection, type UserDocument } from '../users/user.model.ts';
import {
  isPaymentRecordStatus,
  paymentsCollection,
  type PaymentDocument,
} from './payment.model.ts';

class ListingUnavailableError extends Error {
  constructor() {
    super('Listing unavailable after payment');
    this.name = 'ListingUnavailableError';
  }
}

async function retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session> {
  const stripe = getStripe();
  try {
    return await stripe.checkout.sessions.retrieve(sessionId);
  } catch (error) {
    const anyError = error as { statusCode?: number; code?: string };
    if (anyError?.statusCode === 404 || anyError?.code === 'resource_missing') {
      throw new ApiError(404, 'Payment session not found.', 'SESSION_NOT_FOUND');
    }
    throw mapStripeError(error);
  }
}

function paymentIntentIdFromSession(session: Stripe.Checkout.Session): string | null {
  const intent = session.payment_intent;
  if (!intent) return null;
  return typeof intent === 'string' ? intent : intent.id;
}

function safeGatewaySummary(session: Stripe.Checkout.Session) {
  return {
    checkoutSessionId: session.id,
    checkoutStatus: session.status,
    paymentStatus: session.payment_status,
    amountTotal: session.amount_total ?? null,
    currency: session.currency ?? null,
    paymentIntentId: paymentIntentIdFromSession(session),
  };
}

function validateSessionMetadata(session: Stripe.Checkout.Session, order: OrderDocument, payment: PaymentDocument) {
  const metadata = (session.metadata ?? {}) as Record<string, string | undefined>;
  const orderId = order._id.toHexString();
  const mismatches: string[] = [];

  if (!metadata.orderId || metadata.orderId !== orderId) mismatches.push('orderId');
  if (!metadata.buyerId || metadata.buyerId !== order.buyerId.toHexString()) mismatches.push('buyerId');
  if (!metadata.listingId || metadata.listingId !== order.listingId.toHexString()) mismatches.push('listingId');
  if (!metadata.sellerId || metadata.sellerId !== order.sellerId.toHexString()) mismatches.push('sellerId');
  if (metadata.paymentId && metadata.paymentId !== payment._id.toHexString()) mismatches.push('paymentId');
  if (session.client_reference_id && session.client_reference_id !== orderId) mismatches.push('clientReferenceId');
  if (!payment.orderId.equals(order._id)) mismatches.push('paymentOrder');

  if (mismatches.length > 0) {
    throw new ApiError(
      400,
      'This payment session does not match the expected order.',
      'SESSION_MISMATCH',
      { mismatches },
    );
  }
}

function currentResult(
  order: OrderDocument,
  payment: PaymentDocument,
  extra: Record<string, unknown> = {},
) {
  const paid =
    order.paymentStatus === 'paid' ||
    (order.paymentStatus === 'refunded' && payment.status === 'refunded' ? false : false);
  const status =
    order.paymentStatus === 'refunded' || order.status === 'refunded'
      ? 'refunded'
      : order.paymentStatus === 'paid'
        ? 'paid'
        : order.status === 'cancelled'
          ? 'cancelled'
          : order.status === 'pending' && payment.status === 'failed'
            ? 'expired'
            : 'pending';
  return {
    status,
    paid,
    orderId: order._id.toHexString(),
    orderNumber: order.orderNumber,
    orderStatus: order.status,
    paymentStatus: order.paymentStatus,
    transactionId: order.transactionId ?? payment.transactionId,
    paymentIntentId: payment.stripePaymentIntentId ?? null,
    ...extra,
  };
}

async function refundUnavailablePayment(
  order: OrderDocument,
  payment: PaymentDocument,
  session: Stripe.Checkout.Session,
  intentId: string | null,
) {
  if (!intentId) {
    throw new ApiError(
      409,
      'The listing sold out but this payment could not be refunded automatically. Please contact support.',
      'LISTING_UNAVAILABLE',
    );
  }
  let refundId: string | null = null;
  let refundStatus = 'pending';
  try {
    const refund = await getStripe().refunds.create({
      payment_intent: intentId,
      metadata: {
        orderId: order._id.toHexString(),
        paymentId: payment._id.toHexString(),
        reason: 'listing_unavailable_after_payment',
      },
    });
    refundId = refund.id;
    refundStatus = refund.status ?? 'pending';
  } catch (error) {
    throw mapStripeError(error);
  }

  const now = new Date();
  await withTransaction(async (dbSession) => {
    const opts = dbSession ? { session: dbSession } : {};
    await paymentsCollection.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: 'refunded',
          stripeSessionId: session.id,
          stripePaymentIntentId: intentId,
          refundedAt: now,
          updatedAt: now,
          gatewayResponse: {
            ...safeGatewaySummary(session),
            refundId,
            refundStatus,
            refundReason: 'listing_unavailable_after_payment',
          },
        },
      },
      opts,
    );
    await ordersCollection.updateOne(
      { _id: order._id, paymentStatus: { $in: ['unpaid', 'failed'] } },
      {
        $set: {
          status: 'refunded',
          paymentStatus: 'refunded',
          refundedAt: now,
          stripeSessionId: session.id,
          transactionId: payment.transactionId,
          updatedAt: now,
        },
      },
      opts,
    );
  });

  await Promise.all([
    notificationService.create({
      userId: order.buyerId,
      type: 'payment',
      title: 'Payment refunded',
      message: `"${order.listingSnapshot.title}" was sold to another buyer. Your payment has been refunded.`,
      link: `/dashboard/user/orders/${order._id.toHexString()}`,
    }),
    notificationService.create({
      userId: order.sellerId,
      type: 'order',
      title: 'Order could not be fulfilled',
      message: `Order ${order.orderNumber} was paid after the listing was already sold. The buyer was refunded.`,
      link: '/dashboard/seller/sales',
    }),
  ]);

  return currentResult(order, payment, {
    status: 'refunded',
    paid: false,
    orderStatus: 'refunded',
    paymentStatus: 'refunded',
    refunded: true,
    message: 'This listing was sold to another buyer. Your payment has been refunded automatically.',
  });
}

async function processCheckoutSession(
  session: Stripe.Checkout.Session,
  order: OrderDocument,
  payment: PaymentDocument,
) {
  const metadata = (session.metadata ?? {}) as Record<string, string | undefined>;
  validateSessionMetadata(session, order, payment);

  // Already finalized orders are idempotently reported without touching state again.
  if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded' || order.status === 'refunded') {
    return currentResult(order, payment, {
      alreadyProcessed: true,
      message:
        order.paymentStatus === 'refunded' || order.status === 'refunded'
          ? 'This order has been refunded.'
          : 'Payment was already verified for this order.',
    });
  }

  const now = new Date();
  const gatewaySummary = safeGatewaySummary(session);

  if (session.status === 'expired') {
    await paymentsCollection.updateOne(
      { _id: payment._id, status: { $in: ['pending', 'failed'] } },
      {
        $set: {
          status: 'failed',
          stripeSessionId: session.id,
          gatewayResponse: gatewaySummary,
          updatedAt: now,
        },
      },
    );
    return currentResult(order, { ...payment, status: 'failed' }, {
      status: 'expired',
      paid: false,
      checkoutStatus: 'expired',
      message: 'This checkout session has expired. You can retry payment from your order.',
    });
  }

  if (session.payment_status !== 'paid') {
    await paymentsCollection.updateOne(
      { _id: payment._id, status: 'pending' },
      {
        $set: {
          gatewayResponse: gatewaySummary,
          stripeSessionId: session.id,
          updatedAt: now,
        },
      },
    );
    return currentResult(order, payment, {
      status: 'pending',
      paid: false,
      checkoutStatus: session.status,
      message: 'Payment has not been completed yet.',
    });
  }

  // Stripe reports the session as paid: verify amount + currency against the DB order.
  const expectedCurrency = config.stripeCurrency.toLowerCase();
  const sessionCurrency = (session.currency ?? '').toLowerCase();
  const expectedMinor = toStripeMinorUnits(order.amount, expectedCurrency);
  if (sessionCurrency !== expectedCurrency || session.amount_total !== expectedMinor) {
    await paymentsCollection.updateOne(
      { _id: payment._id },
      {
        $set: {
          gatewayResponse: {
            ...gatewaySummary,
            expectedCurrency,
            expectedMinor,
            mismatch: true,
          },
          updatedAt: now,
        },
      },
    );
    throw new ApiError(
      409,
      'Payment amount or currency does not match this order. Please contact support.',
      'PAYMENT_MISMATCH',
    );
  }

  const intentId = paymentIntentIdFromSession(session);
  let transactionResult:
    | { alreadyProcessed: boolean; order: OrderDocument; payment: PaymentDocument }
    | undefined;

  try {
    transactionResult = await withTransaction(async (dbSession) => {
      const opts = dbSession ? { session: dbSession } : {};
      const freshOrder = await ordersCollection.findOne({ _id: order._id }, opts);
      const freshPayment = await paymentsCollection.findOne({ _id: payment._id }, opts);
      if (!freshOrder || !freshPayment) {
        throw new ApiError(404, 'Order or payment record not found.', 'NOT_FOUND');
      }
      if (freshOrder.paymentStatus === 'paid' || freshOrder.paymentStatus === 'refunded') {
        return { alreadyProcessed: true, order: freshOrder, payment: freshPayment };
      }
      if (freshOrder.status !== 'pending') {
        throw new ApiError(409, 'This order is no longer eligible for payment confirmation.', 'INVALID_TRANSITION');
      }

      // Atomically claim the listing so two buyers can never both receive it.
      const listingUpdate = await listingsCollection.updateOne(
        {
          _id: freshOrder.listingId,
          status: { $in: PUBLIC_LISTING_STATUSES },
          isDeleted: { $ne: true },
        },
        {
          $set: {
            status: 'sold',
            soldAt: now,
            isFeatured: false,
            updatedAt: now,
          },
        },
        opts,
      );
      if (listingUpdate.matchedCount === 0) {
        throw new ListingUnavailableError();
      }

      const updatedPayment = await paymentsCollection.findOneAndUpdate(
        { _id: freshPayment._id, status: { $in: ['pending', 'failed'] } },
        {
          $set: {
            status: 'paid',
            stripeSessionId: session.id,
            stripePaymentIntentId: intentId,
            transactionId: freshPayment.transactionId,
            gatewayResponse: gatewaySummary,
            paidAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: 'after', ...opts },
      );
      if (!updatedPayment) {
        const reread = await paymentsCollection.findOne({ _id: freshPayment._id }, opts);
        if (reread?.status === 'paid') {
          return { alreadyProcessed: true, order: freshOrder, payment: reread };
        }
        throw new ApiError(409, 'Payment was already processed.', 'DUPLICATE_PAYMENT');
      }

      const updatedOrder = await ordersCollection.findOneAndUpdate(
        {
          _id: freshOrder._id,
          status: 'pending',
          paymentStatus: { $in: ['unpaid', 'failed'] },
        },
        {
          $set: {
            status: 'confirmed',
            paymentStatus: 'paid',
            stripeSessionId: session.id,
            transactionId: freshPayment.transactionId,
            paidAt: now,
            updatedAt: now,
          },
        },
        { returnDocument: 'after', ...opts },
      );
      if (!updatedOrder) {
        throw new ApiError(409, 'Order state changed while confirming payment.', 'INVALID_TRANSITION');
      }
      return { alreadyProcessed: false, order: updatedOrder, payment: updatedPayment };
    });
  } catch (error) {
    if (error instanceof ListingUnavailableError) {
      return refundUnavailablePayment(order, payment, session, intentId);
    }
    throw error;
  }

  if (!transactionResult) {
    throw new ApiError(500, 'Payment confirmation did not complete.', 'PAYMENT_ERROR');
  }
  const { alreadyProcessed, order: finalOrder, payment: finalPayment } = transactionResult;

  if (!alreadyProcessed) {
    await Promise.all([
      notificationService.create({
        userId: finalOrder.sellerId,
        type: 'order',
        title: 'New order received',
        message: `"${finalOrder.listingSnapshot.title}" was purchased. Prepare it for shipping.`,
        link: '/dashboard/seller/sales',
      }),
      notificationService.create({
        userId: finalOrder.buyerId,
        type: 'payment',
        title: 'Payment successful',
        message: `Your payment for "${finalOrder.listingSnapshot.title}" is confirmed. The seller will ship it soon.`,
        link: `/dashboard/user/orders/${finalOrder._id.toHexString()}`,
      }),
    ]);
  }

  return currentResult(finalOrder, finalPayment, {
    alreadyProcessed,
    message: alreadyProcessed
      ? 'Payment was already verified for this order.'
      : 'Payment verified. Your order is confirmed.',
  });
}

export async function verifyCheckoutSession(user: RequestUser, sessionIdInput: unknown) {
  const sessionId = pickString(sessionIdInput);
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
    throw new ApiError(400, 'A valid Stripe Checkout session id is required.', 'VALIDATION_ERROR');
  }
  if (!isStripeConfigured()) {
    throw new ApiError(
      503,
      'Stripe payments are not configured. Add STRIPE_SECRET_KEY on the server.',
      'STRIPE_NOT_CONFIGURED',
    );
  }

  const session = await retrieveCheckoutSession(sessionId);
  const metadata = (session.metadata ?? {}) as Record<string, string | undefined>;
  const orderId = toObjectId(metadata.orderId);
  if (!orderId) throw new ApiError(400, 'Payment session is missing an order reference.', 'SESSION_MISMATCH');

  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) throw new ApiError(404, 'Order not found for this payment session.', 'ORDER_NOT_FOUND');
  if (!order.buyerId.equals(user._id)) {
    throw new ApiError(403, 'This payment session does not belong to your account.', 'FORBIDDEN');
  }

  const paymentId = toObjectId(metadata.paymentId);
  let payment = paymentId ? await paymentsCollection.findOne({ _id: paymentId }) : null;
  if (!payment) payment = await paymentsCollection.findOne({ orderId: order._id, stripeSessionId: session.id });
  if (!payment) {
    payment = await paymentsCollection.findOne({ orderId: order._id }, { sort: { createdAt: -1 } });
  }
  if (!payment) throw new ApiError(404, 'Payment record not found for this order.', 'PAYMENT_NOT_FOUND');

  const result = await processCheckoutSession(session, order, payment);
  return { ...result, synced: true };
}

export async function syncPaymentStatus(user: RequestUser, orderIdRaw: string) {
  const orderId = requireObjectId(orderIdRaw, 'order id');
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) throw new ApiError(404, 'Order not found.', 'NOT_FOUND');
  const isBuyer = order.buyerId.equals(user._id);
  const isSeller = order.sellerId.equals(user._id);
  const isAdmin = user.role === 'admin';
  if (!isBuyer && !isSeller && !isAdmin) {
    throw new ApiError(404, 'Order not found.', 'NOT_FOUND');
  }

  const payment = await paymentsCollection
    .find({ orderId: order._id })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();

  let synced = false;
  let warning: string | undefined;

  if (
    order.status === 'pending' &&
    order.paymentStatus === 'unpaid' &&
    order.stripeSessionId &&
    isStripeConfigured() &&
    payment
  ) {
    try {
      const session = await retrieveCheckoutSession(order.stripeSessionId);
      const metadata = (session.metadata ?? {}) as Record<string, string | undefined>;
      if (metadata.orderId === order._id.toHexString()) {
        const result = await processCheckoutSession(session, order, payment);
        return { ...result, synced: true };
      }
      warning = 'Stored checkout session does not match this order.';
    } catch (error) {
      // Temporary gateway failures keep the local pending state intact for retries/polling.
      warning = error instanceof ApiError ? error.message : 'Could not reach the payment gateway.';
      if (error instanceof ApiError && ['SESSION_MISMATCH', 'PAYMENT_MISMATCH'].includes(error.code)) {
        throw error;
      }
    }
  }

  const freshOrder = await ordersCollection.findOne({ _id: order._id });
  const freshPayment = await paymentsCollection
    .find({ orderId: order._id })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  return {
    ...currentResult(freshOrder ?? order, freshPayment ?? payment ?? {
      _id: new ObjectId(),
      orderId: order._id,
      transactionId: order.transactionId ?? '',
      amount: order.amount,
      currency: order.currency,
      method: 'stripe',
      status: 'pending',
      gatewayResponse: {},
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    }),
    synced,
    ...(warning ? { warning } : {}),
  };
}

export async function listAdminPayments(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const filter: Record<string, unknown> = {};

  const status = pickString(query.status ?? query.paymentStatus);
  if (isPaymentRecordStatus(status)) filter.status = status;

  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const matchingOrders = await ordersCollection
      .find({ orderNumber: regex }, { projection: { _id: 1 } })
      .toArray();
    const orderIds = matchingOrders.map((order) => order._id);
    const searchOrderId = toObjectId(search);
    if (searchOrderId) orderIds.push(searchOrderId);
    filter.$or = [
      { transactionId: regex },
      { stripePaymentIntentId: regex },
      { stripeSessionId: regex },
      ...(orderIds.length ? [{ orderId: { $in: orderIds } }] : []),
    ];
  }

  const [payments, total] = await Promise.all([
    paymentsCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    paymentsCollection.countDocuments(filter),
  ]);

  const orderIds = payments.map((payment) => payment.orderId);
  const orders = orderIds.length
    ? await ordersCollection.find({ _id: { $in: orderIds } }).toArray()
    : [];
  const orderMap = new Map(orders.map((order) => [order._id.toHexString(), order]));
  const userIds = new Set<string>();
  for (const order of orders) {
    userIds.add(order.buyerId.toHexString());
    userIds.add(order.sellerId.toHexString());
  }
  const users = userIds.size
    ? await usersCollection
        .find({ _id: { $in: Array.from(userIds).map((id) => new ObjectId(id)) } })
        .toArray()
    : [];
  const userMap = new Map<string, UserDocument>(users.map((user) => [user._id.toHexString(), user]));

  const items = payments.map((payment) => {
    const order = orderMap.get(payment.orderId.toHexString());
    const buyer = order ? userMap.get(order.buyerId.toHexString()) : undefined;
    const seller = order ? userMap.get(order.sellerId.toHexString()) : undefined;
    return {
      id: payment._id.toHexString(),
      transactionId: payment.transactionId,
      orderId: payment.orderId.toHexString(),
      orderNumber: order?.orderNumber ?? '',
      listingId: order?.listingId.toHexString() ?? '',
      listingTitle: order?.listingSnapshot.title ?? '',
      buyer: order && buyer ? { id: buyer._id.toHexString(), name: buyer.name, email: buyer.email } : null,
      seller: order && seller ? { id: seller._id.toHexString(), name: seller.name, email: seller.email } : null,
      amount: payment.amount,
      currency: payment.currency,
      method: payment.method,
      status: payment.status,
      stripeSessionId: payment.stripeSessionId ?? null,
      stripePaymentIntentId: payment.stripePaymentIntentId ?? null,
      paidAt: payment.paidAt ?? null,
      refundedAt: payment.refundedAt ?? null,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  });

  return { items, pagination: buildPagination(page, limit, total) };
}

export async function getSellerStripeAccountSummary() {
  // Reserved for future seller payout reporting; not used by the MVP.
  return { configured: isStripeConfigured() };
}

export const paymentService = {
  verifyCheckoutSession,
  syncPaymentStatus,
  listAdminPayments,
};

export default paymentService;
