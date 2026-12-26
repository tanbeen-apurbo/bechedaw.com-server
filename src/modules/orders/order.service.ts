import crypto from 'node:crypto';
import { ObjectId, type Document } from 'mongodb';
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
import { categoriesCollection } from '../categories/category.model.ts';
import {
  listingsCollection,
  PUBLIC_LISTING_STATUSES,
  type ListingDocument,
} from '../listings/listing.model.ts';
import { notificationsCollection } from '../notifications/notification.model.ts';
import { notificationService } from '../notifications/notification.service.ts';
import { paymentsCollection, type PaymentDocument } from '../payments/payment.model.ts';
import { reviewsCollection } from '../reviews/review.model.ts';
import { usersCollection, type UserDocument } from '../users/user.model.ts';
import {
  isOrderPaymentStatus,
  isOrderStatus,
  ordersCollection,
  type OrderDocument,
  type OrderListingSnapshot,
  type OrderPaymentStatus,
  type OrderStatus,
} from './order.model.ts';

function generateReference(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function serializeUserBrief(doc: Pick<UserDocument, '_id' | 'name' | 'email' | 'image' | 'businessName' | 'phone' | 'createdAt'> | null | undefined) {
  if (!doc) return null;
  return {
    id: doc._id.toHexString(),
    name: doc.name ?? '',
    email: doc.email ?? '',
    profileImage: doc.image ?? null,
    businessName: doc.businessName ?? '',
    phone: doc.phone ?? '',
    createdAt: doc.createdAt ?? null,
  };
}

function serializePayment(doc: PaymentDocument | null | undefined) {
  if (!doc) return null;
  return {
    id: doc._id.toHexString(),
    orderId: doc.orderId.toHexString(),
    transactionId: doc.transactionId,
    stripeSessionId: doc.stripeSessionId ?? null,
    amount: doc.amount,
    currency: doc.currency,
    method: doc.method,
    status: doc.status,
    paidAt: doc.paidAt ?? null,
    refundedAt: doc.refundedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function serializeOrder(order: OrderDocument) {
  return {
    id: order._id.toHexString(),
    orderNumber: order.orderNumber,
    buyerId: order.buyerId.toHexString(),
    sellerId: order.sellerId.toHexString(),
    listingId: order.listingId.toHexString(),
    listing: order.listingSnapshot,
    amount: order.amount,
    currency: order.currency,
    status: order.status,
    paymentStatus: order.paymentStatus,
    shippingAddress: order.shippingAddress,
    shippingPhone: order.shippingPhone,
    transactionId: order.transactionId ?? null,
    paidAt: order.paidAt ?? null,
    shippedAt: order.shippedAt ?? null,
    deliveredAt: order.deliveredAt ?? null,
    cancelledAt: order.cancelledAt ?? null,
    refundedAt: order.refundedAt ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function validateShippingInput(body: Record<string, unknown>) {
  const shippingAddress = pickString(body.shippingAddress);
  if (shippingAddress.length < 10 || shippingAddress.length > 500) {
    throw new ApiError(400, 'Shipping address must be between 10 and 500 characters.', 'VALIDATION_ERROR');
  }
  const shippingPhone = pickString(body.shippingPhone);
  if (!/^[+\d][\d\s-]{5,24}$/.test(shippingPhone)) {
    throw new ApiError(400, 'Enter a valid shipping phone number.', 'VALIDATION_ERROR');
  }
  return { shippingAddress, shippingPhone };
}

async function getCheckoutListing(listingId: ObjectId): Promise<ListingDocument> {
  const listing = await listingsCollection.findOne({ _id: listingId, isDeleted: { $ne: true } });
  if (!listing || !PUBLIC_LISTING_STATUSES.includes(listing.status)) {
    throw new ApiError(400, 'This listing is no longer available for purchase.', 'LISTING_UNAVAILABLE');
  }
  return listing;
}

async function buildSnapshot(listing: ListingDocument): Promise<OrderListingSnapshot> {
  const category = await categoriesCollection.findOne({ _id: listing.categoryId });
  return {
    title: listing.title,
    image: listing.images?.[0] ?? null,
    price: listing.price,
    condition: listing.condition,
    location: listing.location,
    categoryName: category?.name ?? null,
  };
}

async function createStripeCheckoutSession(input: {
  order: OrderDocument;
  payment: PaymentDocument;
  listing: ListingDocument;
  buyer: RequestUser;
}) {
  const { order, payment, listing, buyer } = input;
  const stripe = getStripe();
  const currency = config.stripeCurrency;
  const metadata: Record<string, string> = {
    orderId: order._id.toHexString(),
    listingId: order.listingId.toHexString(),
    buyerId: order.buyerId.toHexString(),
    sellerId: order.sellerId.toHexString(),
    buyerEmail: buyer.email,
    productTitle: order.listingSnapshot.title.slice(0, 480),
    amount: String(order.amount),
    currency,
    paymentId: payment._id.toHexString(),
    transactionId: payment.transactionId,
  };
  const imageUrls = listing.images.filter((url) => /^https?:\/\//i.test(url)).slice(0, 4);

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency,
            unit_amount: toStripeMinorUnits(order.amount, currency),
            product_data: {
              name: order.listingSnapshot.title.slice(0, 120),
              description: (listing.description ?? '').slice(0, 300) || undefined,
              ...(imageUrls.length ? { images: imageUrls } : {}),
            },
          },
        },
      ],
      customer_email: buyer.email || undefined,
      client_reference_id: order._id.toHexString(),
      metadata,
      payment_intent_data: { metadata },
      success_url: `${config.webUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${config.webUrl}/payment/cancel?order_id=${order._id.toHexString()}`,
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    });
  } catch (error) {
    throw mapStripeError(error);
  }

  if (!session.url) {
    throw new ApiError(502, 'Stripe did not return a checkout URL. Please try again.', 'STRIPE_ERROR');
  }

  const now = new Date();
  await Promise.all([
    ordersCollection.updateOne(
      { _id: order._id },
      { $set: { stripeSessionId: session.id, updatedAt: now } },
    ),
    paymentsCollection.updateOne(
      { _id: payment._id },
      {
        $set: {
          stripeSessionId: session.id,
          status: 'pending',
          gatewayResponse: {
            checkoutSessionId: session.id,
            checkoutStatus: session.status,
            paymentStatus: session.payment_status,
          },
          updatedAt: now,
        },
      },
    ),
  ]);

  return {
    orderId: order._id.toHexString(),
    orderNumber: order.orderNumber,
    sessionId: session.id,
    url: session.url,
    amount: order.amount,
    currency,
  };
}

async function prepareCheckoutForOrder(
  user: RequestUser,
  order: OrderDocument,
  listing: ListingDocument,
  shipping: { shippingAddress: string; shippingPhone: string },
) {
  if (order.buyerId.toHexString() !== user._id.toHexString()) {
    throw new ApiError(403, 'You can only pay for your own orders.', 'FORBIDDEN');
  }
  if (order.status !== 'pending' || order.paymentStatus === 'paid') {
    throw new ApiError(409, 'This order is not eligible for payment.', 'ORDER_NOT_PAYABLE');
  }
  if (order.status !== 'pending' || order.paymentStatus !== 'unpaid') {
    throw new ApiError(409, 'This order is not eligible for payment.', 'ORDER_NOT_PAYABLE');
  }

  const seller = await usersCollection.findOne({ _id: order.sellerId });
  if (!seller || seller.isBanned) {
    throw new ApiError(400, 'This seller is no longer available.', 'LISTING_UNAVAILABLE');
  }

  const now = new Date();
  await ordersCollection.updateOne(
    { _id: order._id, status: 'pending', paymentStatus: 'unpaid' },
    { $set: { ...shipping, updatedAt: now } },
  );

  let payment = await paymentsCollection
    .find({ orderId: order._id })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();

  if (payment?.status === 'paid') {
    throw new ApiError(409, 'This order has already been paid.', 'ALREADY_PAID');
  }

  if (payment?.stripeSessionId) {
    // Best-effort expiry of an older checkout session so two sessions are not live.
    try {
      const stripe = getStripe();
      const oldSession = await stripe.checkout.sessions.retrieve(payment.stripeSessionId);
      if (oldSession.status === 'open') {
        await stripe.checkout.sessions.expire(payment.stripeSessionId);
      }
    } catch {
      // Ignore: a new session will still be created for the pending order.
    }
  }

  if (!payment) {
    const doc: PaymentDocument = {
      _id: new ObjectId(),
      orderId: order._id,
      transactionId: order.transactionId || generateReference('PAY'),
      amount: order.amount,
      currency: config.stripeCurrency.toUpperCase(),
      method: 'stripe',
      status: 'pending',
      gatewayResponse: {},
      paidAt: null,
      refundedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await paymentsCollection.insertOne(doc);
    payment = doc;
  }

  return createStripeCheckoutSession({ order, payment, listing, buyer: user });
}

/** Creates a pending order for a listing and redirects the buyer to Stripe Checkout. */
export async function createOrderCheckout(user: RequestUser, body: Record<string, unknown>) {
  if (!isStripeConfigured()) {
    throw new ApiError(
      503,
      'Stripe payments are not configured yet. Add STRIPE_SECRET_KEY on the server to enable checkout.',
      'STRIPE_NOT_CONFIGURED',
    );
  }
  const listingId = requireObjectId(body.listingId, 'listing');
  const shipping = validateShippingInput(body);
  const listing = await getCheckoutListing(listingId);

  if (listing.sellerId.toHexString() === user._id.toHexString()) {
    throw new ApiError(400, 'You cannot purchase your own listing.', 'SELF_PURCHASE');
  }
  const seller = await usersCollection.findOne({ _id: listing.sellerId });
  if (!seller || seller.isBanned) {
    throw new ApiError(400, 'This listing is no longer available for purchase.', 'LISTING_UNAVAILABLE');
  }

  // Reuse an existing unpaid pending order for the same buyer and listing.
  const existingOrder = await ordersCollection
    .find({
      buyerId: user._id,
      listingId,
      status: 'pending',
      paymentStatus: 'unpaid',
    })
    .sort({ createdAt: -1 })
    .limit(1)
    .next();
  if (existingOrder) {
    return prepareCheckoutForOrder(user, existingOrder, listing, shipping);
  }

  const snapshot = await buildSnapshot(listing);
  const now = new Date();
  const orderId = new ObjectId();
  const paymentId = new ObjectId();
  const order: OrderDocument = {
    _id: orderId,
    orderNumber: generateReference('ORD'),
    buyerId: user._id,
    sellerId: listing.sellerId,
    listingId: listing._id,
    listingSnapshot: snapshot,
    amount: listing.price,
    currency: 'BDT',
    status: 'pending',
    paymentStatus: 'unpaid',
    shippingAddress: shipping.shippingAddress,
    shippingPhone: shipping.shippingPhone,
    stripeSessionId: null,
    transactionId: null,
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    refundedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const payment: PaymentDocument = {
    _id: paymentId,
    orderId,
    transactionId: generateReference('PAY'),
    stripeSessionId: null,
    stripePaymentIntentId: null,
    amount: listing.price,
    currency: config.stripeCurrency.toUpperCase(),
    method: 'stripe',
    status: 'pending',
    gatewayResponse: {},
    paidAt: null,
    refundedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    await ordersCollection.insertOne(order, opts);
    await paymentsCollection.insertOne(payment, opts);
  });

  return createStripeCheckoutSession({ order, payment, listing, buyer: user });
}

/** Creates a fresh Stripe Checkout Session for an existing unpaid pending order. */
export async function payExistingOrder(user: RequestUser, orderIdRaw: string) {
  if (!isStripeConfigured()) {
    throw new ApiError(
      503,
      'Stripe payments are not configured yet. Add STRIPE_SECRET_KEY on the server to enable checkout.',
      'STRIPE_NOT_CONFIGURED',
    );
  }
  const orderId = requireObjectId(orderIdRaw, 'order id');
  const order = await ordersCollection.findOne({ _id: orderId, buyerId: user._id });
  if (!order) throw new ApiError(404, 'Order not found.', 'NOT_FOUND');
  if (order.status !== 'pending' || order.paymentStatus !== 'unpaid') {
    throw new ApiError(409, 'This order is not eligible for payment.', 'ORDER_NOT_PAYABLE');
  }
  const listing = await getCheckoutListing(order.listingId);
  return prepareCheckoutForOrder(user, order, listing, {
    shippingAddress: order.shippingAddress,
    shippingPhone: order.shippingPhone,
  });
}

async function buildOrderTimeline(order: OrderDocument, hasReview: boolean) {
  const steps: Array<{ key: string; label: string; at: Date | null; done: boolean }> = [
    { key: 'placed', label: 'Order placed', at: order.createdAt, done: true },
    {
      key: 'confirmed',
      label: 'Payment confirmed',
      at: order.paidAt ?? null,
      done: order.paymentStatus === 'paid' || order.paymentStatus === 'refunded',
    },
    { key: 'shipped', label: 'Shipped', at: order.shippedAt ?? null, done: Boolean(order.shippedAt) },
    { key: 'delivered', label: 'Delivered', at: order.deliveredAt ?? null, done: Boolean(order.deliveredAt) },
    {
      key: 'reviewed',
      label: 'Reviewed',
      at: null,
      done: hasReview,
    },
  ];
  if (order.status === 'cancelled') {
    steps.push({ key: 'cancelled', label: 'Cancelled', at: order.cancelledAt ?? null, done: true });
  }
  if (order.status === 'refunded') {
    steps.push({ key: 'refunded', label: 'Refunded', at: order.refundedAt ?? null, done: true });
  }
  return steps;
}

export async function getOrderDetails(user: RequestUser, orderIdRaw: string) {
  const orderId = requireObjectId(orderIdRaw, 'order id');
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) throw new ApiError(404, 'Order not found.', 'NOT_FOUND');

  const isBuyer = order.buyerId.equals(user._id);
  const isSeller = order.sellerId.equals(user._id);
  const isAdmin = user.role === 'admin';
  if (!isBuyer && !isSeller && !isAdmin) {
    throw new ApiError(404, 'Order not found.', 'NOT_FOUND');
  }

  const [buyerDoc, sellerDoc, paymentDoc, reviewDoc] = await Promise.all([
    usersCollection.findOne({ _id: order.buyerId }),
    usersCollection.findOne({ _id: order.sellerId }),
    paymentsCollection.find({ orderId: order._id }).sort({ createdAt: -1 }).limit(1).next(),
    reviewsCollection.findOne({ orderId: order._id }),
  ]);

  const showBuyerContact = isSeller || isAdmin;
  const buyer = serializeUserBrief(buyerDoc);
  if (buyer && !showBuyerContact) {
    buyer.phone = '';
  }

  const timeline = await buildOrderTimeline(order, Boolean(reviewDoc));
  const canRetryPayment =
    isBuyer && order.status === 'pending' && order.paymentStatus === 'unpaid';

  return {
    ...serializeOrder(order),
    buyer: isBuyer ? serializeUserBrief(buyerDoc) : buyer,
    seller: serializeUserBrief(sellerDoc),
    payment: serializePayment(paymentDoc),
    review: reviewDoc
      ? {
          id: reviewDoc._id.toHexString(),
          rating: reviewDoc.rating,
          comment: reviewDoc.comment,
          createdAt: reviewDoc.createdAt,
        }
      : null,
    timeline,
    permissions: {
      canShip: isSeller && order.status === 'confirmed' && order.paymentStatus === 'paid',
      canDeliver: isBuyer && order.status === 'shipped',
      canReview: isBuyer && order.status === 'delivered' && !reviewDoc,
      canRetryPayment,
      canCancel: isBuyer && order.status === 'pending' && order.paymentStatus === 'unpaid',
      canRefund:
        isAdmin &&
        order.paymentStatus === 'paid' &&
        ['confirmed', 'shipped', 'delivered'].includes(order.status),
    },
  };
}

async function enrichOrders(orders: OrderDocument[], options: { includeBuyer?: boolean } = {}) {
  const userIds = new Set<string>();
  for (const order of orders) {
    userIds.add(order.buyerId.toHexString());
    userIds.add(order.sellerId.toHexString());
  }
  const objectIds = Array.from(userIds).map((id) => new ObjectId(id));
  const [users, reviews] = await Promise.all([
    objectIds.length
      ? usersCollection.find({ _id: { $in: objectIds } }).toArray()
      : Promise.resolve([]),
    orders.length
      ? reviewsCollection
          .find({ orderId: { $in: orders.map((order) => order._id) } }, { projection: { orderId: 1 } })
          .toArray()
      : Promise.resolve([]),
  ]);
  const userMap = new Map(users.map((doc) => [doc._id.toHexString(), serializeUserBrief(doc)]));
  const reviewedOrderIds = new Set(reviews.map((review) => review.orderId.toHexString()));
  return orders.map((order) => ({
    ...serializeOrder(order),
    buyer: options.includeBuyer ? userMap.get(order.buyerId.toHexString()) ?? null : undefined,
    seller: userMap.get(order.sellerId.toHexString()) ?? null,
    hasReview: reviewedOrderIds.has(order._id.toHexString()),
  }));
}

export async function listMyOrders(user: RequestUser, query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const filter: Record<string, unknown> = { buyerId: user._id };
  const status = pickString(query.status);
  if (isOrderStatus(status)) filter.status = status;
  const paymentStatus = pickString(query.paymentStatus);
  if (isOrderPaymentStatus(paymentStatus)) filter.paymentStatus = paymentStatus;

  const [orders, total] = await Promise.all([
    ordersCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    ordersCollection.countDocuments(filter),
  ]);
  const items = await enrichOrders(orders);
  return { items, pagination: buildPagination(page, limit, total) };
}

export async function listSellerSales(user: RequestUser, query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const filter: Record<string, unknown> = {
    sellerId: user._id,
    paymentStatus: { $in: ['paid', 'refunded'] },
  };
  const status = pickString(query.status);
  if (isOrderStatus(status)) filter.status = status;
  const paymentStatus = pickString(query.paymentStatus);
  if (isOrderPaymentStatus(paymentStatus)) filter.paymentStatus = paymentStatus;
  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ orderNumber: regex }, { 'listingSnapshot.title': regex }];
  }

  const [orders, total] = await Promise.all([
    ordersCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    ordersCollection.countDocuments(filter),
  ]);
  const items = await enrichOrders(orders, { includeBuyer: true });
  return { items, pagination: buildPagination(page, limit, total) };
}

export async function listAdminOrders(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const filter: Record<string, unknown> = {};
  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const matchedUsers = await usersCollection
      .find({ $or: [{ name: regex }, { email: regex }] }, { projection: { _id: 1 } })
      .toArray();
    const matchedIds = matchedUsers.map((doc) => doc._id);
    const or: Record<string, unknown>[] = [{ orderNumber: regex }];
    const searchId = toObjectId(search);
    if (searchId) or.push({ _id: searchId });
    if (matchedIds.length) or.push({ buyerId: { $in: matchedIds } }, { sellerId: { $in: matchedIds } });
    filter.$or = or;
  }
  const status = pickString(query.status);
  if (isOrderStatus(status)) filter.status = status;
  const paymentStatus = pickString(query.paymentStatus);
  if (isOrderPaymentStatus(paymentStatus)) filter.paymentStatus = paymentStatus;

  const createdAt: Record<string, Date> = {};
  const dateFrom = pickString(query.dateFrom);
  const dateTo = pickString(query.dateTo);
  if (dateFrom) {
    const from = new Date(dateFrom);
    if (!Number.isNaN(from.getTime())) createdAt.$gte = from;
  }
  if (dateTo) {
    const to = new Date(dateTo);
    if (!Number.isNaN(to.getTime())) {
      to.setHours(23, 59, 59, 999);
      createdAt.$lte = to;
    }
  }
  if (Object.keys(createdAt).length) filter.createdAt = createdAt;

  const [orders, total] = await Promise.all([
    ordersCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    ordersCollection.countDocuments(filter),
  ]);
  const items = await enrichOrders(orders, { includeBuyer: true });
  return { items, pagination: buildPagination(page, limit, total) };
}

async function getOrderForAction(orderIdRaw: string): Promise<OrderDocument> {
  const orderId = requireObjectId(orderIdRaw, 'order id');
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order) throw new ApiError(404, 'Order not found.', 'NOT_FOUND');
  return order;
}

export async function shipOrder(user: RequestUser, orderIdRaw: string) {
  const order = await getOrderForAction(orderIdRaw);
  if (!order.sellerId.equals(user._id)) {
    throw new ApiError(403, 'Only this order\'s seller can mark it as shipped.', 'FORBIDDEN');
  }
  if (order.status !== 'confirmed' || order.paymentStatus !== 'paid') {
    throw new ApiError(409, 'Only paid, confirmed orders can be marked as shipped.', 'INVALID_TRANSITION');
  }
  const updated = await ordersCollection.findOneAndUpdate(
    { _id: order._id, sellerId: user._id, status: 'confirmed', paymentStatus: 'paid' },
    { $set: { status: 'shipped', shippedAt: new Date(), updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(409, 'Order status changed. Refresh and try again.', 'INVALID_TRANSITION');
  await notificationService.create({
    userId: order.buyerId,
    type: 'order',
    title: 'Your order has been shipped',
    message: `"${order.listingSnapshot.title}" is on the way. Mark it delivered once you receive it.`,
    link: `/dashboard/user/orders/${order._id.toHexString()}`,
  });
  return getOrderDetails(user, order._id.toHexString());
}

export async function deliverOrder(user: RequestUser, orderIdRaw: string) {
  const order = await getOrderForAction(orderIdRaw);
  if (!order.buyerId.equals(user._id)) {
    throw new ApiError(403, 'Only this order\'s buyer can confirm delivery.', 'FORBIDDEN');
  }
  if (order.status !== 'shipped') {
    throw new ApiError(409, 'Only shipped orders can be marked as delivered.', 'INVALID_TRANSITION');
  }
  const updated = await ordersCollection.findOneAndUpdate(
    { _id: order._id, buyerId: user._id, status: 'shipped' },
    { $set: { status: 'delivered', deliveredAt: new Date(), updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(409, 'Order status changed. Refresh and try again.', 'INVALID_TRANSITION');
  await notificationService.create({
    userId: order.sellerId,
    type: 'order',
    title: 'Order delivered',
    message: `The buyer confirmed delivery of "${order.listingSnapshot.title}".`,
    link: '/dashboard/seller/sales',
  });
  return getOrderDetails(user, order._id.toHexString());
}

export async function cancelOrder(user: RequestUser, orderIdRaw: string) {
  const order = await getOrderForAction(orderIdRaw);
  if (!order.buyerId.equals(user._id)) {
    throw new ApiError(403, 'Only this order\'s buyer can cancel it.', 'FORBIDDEN');
  }
  if (order.status !== 'pending' || order.paymentStatus !== 'unpaid') {
    throw new ApiError(409, 'Only unpaid pending orders can be cancelled.', 'INVALID_TRANSITION');
  }
  const payment = await paymentsCollection.find({ orderId: order._id }).sort({ createdAt: -1 }).limit(1).next();
  if (payment?.stripeSessionId) {
    try {
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.retrieve(payment.stripeSessionId);
      if (session.status === 'open') await stripe.checkout.sessions.expire(payment.stripeSessionId);
    } catch {
      // Best effort: local cancellation still proceeds.
    }
  }
  const now = new Date();
  await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    await ordersCollection.updateOne(
      { _id: order._id, buyerId: user._id, status: 'pending', paymentStatus: 'unpaid' },
      { $set: { status: 'cancelled', paymentStatus: 'failed', cancelledAt: now, updatedAt: now } },
      opts,
    );
    await paymentsCollection.updateMany(
      { orderId: order._id, status: 'pending' },
      { $set: { status: 'failed', updatedAt: now } },
      opts,
    );
  });
  return getOrderDetails(user, order._id.toHexString());
}

export async function refundOrder(admin: RequestUser, orderIdRaw: string, reasonInput?: unknown) {
  const order = await getOrderForAction(orderIdRaw);
  if (order.paymentStatus !== 'paid' || !['confirmed', 'shipped', 'delivered'].includes(order.status)) {
    throw new ApiError(409, 'Only paid orders can be refunded.', 'INVALID_TRANSITION');
  }
  const payment = await paymentsCollection.find({ orderId: order._id, status: 'paid' }).limit(1).next();
  if (!payment) throw new ApiError(409, 'No captured payment was found for this order.', 'PAYMENT_NOT_FOUND');
  const reference = payment.stripePaymentIntentId || payment.stripeSessionId;
  if (!reference) throw new ApiError(409, 'This payment has no Stripe reference to refund.', 'PAYMENT_REFERENCE_MISSING');

  let refundId = '';
  let refundStatus = 'succeeded';
  try {
    const stripe = getStripe();
    const refund = await stripe.refunds.create({
      ...(payment.stripePaymentIntentId
        ? { payment_intent: payment.stripePaymentIntentId }
        : {}),
      metadata: {
        orderId: order._id.toHexString(),
        paymentId: payment._id.toHexString(),
        reason: pickString(reasonInput).slice(0, 400) || 'Admin refund',
      },
    });
    refundId = refund.id;
    refundStatus = refund.status ?? 'pending';
  } catch (error) {
    throw mapStripeError(error);
  }

  const now = new Date();
  await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    await ordersCollection.updateOne(
      { _id: order._id, paymentStatus: 'paid' },
      {
        $set: {
          status: 'refunded',
          paymentStatus: 'refunded',
          refundedAt: now,
          updatedAt: now,
        },
      },
      opts,
    );
    await paymentsCollection.updateOne(
      { _id: payment._id },
      {
        $set: {
          status: 'refunded',
          refundedAt: now,
          updatedAt: now,
          'gatewayResponse.refundId': refundId,
          'gatewayResponse.refundStatus': refundStatus,
        },
      },
      opts,
    );
    if (order.status !== 'refunded') {
      await listingsCollection.updateOne(
        { _id: order.listingId, status: 'sold', isDeleted: { $ne: true } },
        { $set: { status: 'active', soldAt: null, updatedAt: now } },
        opts,
      );
    }
  });

  await Promise.all([
    notificationService.create({
      userId: order.buyerId,
      type: 'payment',
      title: 'Order refunded',
      message: `Your payment for "${order.listingSnapshot.title}" has been refunded.`,
      link: `/dashboard/user/orders/${order._id.toHexString()}`,
    }),
    notificationService.create({
      userId: order.sellerId,
      type: 'order',
      title: 'Order refunded',
      message: `Order ${order.orderNumber} was refunded by an administrator.`,
      link: '/dashboard/seller/sales',
    }),
  ]);

  return getOrderDetails(admin, order._id.toHexString());
}

export async function countUserNotificationsUnread(userId: ObjectId) {
  return notificationsCollection.countDocuments({ userId, read: false });
}

export const orderService = {
  createOrderCheckout,
  payExistingOrder,
  getOrderDetails,
  listMyOrders,
  listSellerSales,
  listAdminOrders,
  shipOrder,
  deliverOrder,
  cancelOrder,
  refundOrder,
};

export default orderService;
