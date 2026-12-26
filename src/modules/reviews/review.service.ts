import { ObjectId, type Document } from 'mongodb';
import { ApiError, buildPagination, escapeRegex, pickString } from '../../utils/http.ts';
import { requireObjectId, toObjectId } from '../../utils/ids.ts';
import type { RequestUser } from '../../types/request-user.ts';
import { listingsCollection } from '../listings/listing.model.ts';
import { notificationService } from '../notifications/notification.service.ts';
import { ordersCollection } from '../orders/order.model.ts';
import { usersCollection } from '../users/user.model.ts';
import { reviewsCollection, type ReviewDocument } from './review.model.ts';

interface PublicReview {
  id: string;
  orderId: string;
  reviewerId: string;
  sellerId: string;
  listingId: string;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
  reviewer?: { id: string; name: string; profileImage: string | null } | null;
  listing?: { id: string; title: string; image: string | null } | null;
}

function serializeReview(doc: ReviewDocument): PublicReview {
  return {
    id: doc._id.toHexString(),
    orderId: doc.orderId.toHexString(),
    reviewerId: doc.reviewerId.toHexString(),
    sellerId: doc.sellerId.toHexString(),
    listingId: doc.listingId.toHexString(),
    rating: doc.rating,
    comment: doc.comment,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function mapAggregatedReview(doc: Document): PublicReview {
  const reviewer = doc.reviewer as { _id?: ObjectId; name?: string; image?: string | null } | null | undefined;
  const listing = doc.listing as { _id?: ObjectId; title?: string; images?: string[] } | null | undefined;
  return {
    id: (doc._id as ObjectId).toHexString(),
    orderId: (doc.orderId as ObjectId).toHexString(),
    reviewerId: (doc.reviewerId as ObjectId).toHexString(),
    sellerId: (doc.sellerId as ObjectId).toHexString(),
    listingId: (doc.listingId as ObjectId).toHexString(),
    rating: Number(doc.rating),
    comment: String(doc.comment ?? ''),
    createdAt: doc.createdAt as Date,
    updatedAt: doc.updatedAt as Date,
    reviewer: reviewer
      ? {
          id: reviewer._id?.toHexString() ?? '',
          name: reviewer.name ?? 'Bechedaw buyer',
          profileImage: reviewer.image ?? null,
        }
      : null,
    listing: listing
      ? {
          id: listing._id?.toHexString() ?? '',
          title: listing.title ?? '',
          image: Array.isArray(listing.images) && listing.images.length ? listing.images[0] : null,
        }
      : null,
  };
}

function withLookupsPipeline(): Document[] {
  return [
    {
      $lookup: {
        from: 'user',
        localField: 'reviewerId',
        foreignField: '_id',
        as: 'reviewer',
        pipeline: [{ $project: { name: 1, image: 1 } }],
      },
    },
    {
      $lookup: {
        from: 'listings',
        localField: 'listingId',
        foreignField: '_id',
        as: 'listing',
        pipeline: [{ $project: { title: 1, images: { $slice: ['$images', 1] } } }],
      },
    },
    {
      $addFields: {
        reviewer: { $arrayElemAt: ['$reviewer', 0] },
        listing: { $arrayElemAt: ['$listing', 0] },
      },
    },
  ];
}

export async function createReview(user: RequestUser, body: Record<string, unknown>): Promise<PublicReview> {
  const orderId = requireObjectId(body.orderId, 'order id');
  const order = await ordersCollection.findOne({ _id: orderId });
  if (!order || !order.buyerId.equals(user._id)) {
    throw new ApiError(404, 'Order not found.', 'NOT_FOUND');
  }
  if (order.status !== 'delivered') {
    throw new ApiError(
      400,
      'You can only review an order after confirming delivery.',
      'ORDER_NOT_DELIVERED',
    );
  }
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ApiError(400, 'Rating must be a whole number from 1 to 5.', 'VALIDATION_ERROR');
  }
  const comment = pickString(body.comment);
  if (comment.length < 2 || comment.length > 1000) {
    throw new ApiError(400, 'Review comment must be between 2 and 1000 characters.', 'VALIDATION_ERROR');
  }

  const existing = await reviewsCollection.findOne({ orderId: order._id });
  if (existing) {
    throw new ApiError(409, 'You have already reviewed this order.', 'REVIEW_EXISTS');
  }

  const now = new Date();
  const doc: ReviewDocument = {
    _id: new ObjectId(),
    orderId: order._id,
    reviewerId: user._id,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating,
    comment,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await reviewsCollection.insertOne(doc);
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      throw new ApiError(409, 'You have already reviewed this order.', 'REVIEW_EXISTS');
    }
    throw error;
  }

  await notificationService.create({
    userId: order.sellerId,
    type: 'review',
    title: `New ${rating}-star review`,
    message: `${user.name} reviewed "${order.listingSnapshot.title}": "${comment.slice(0, 140)}"`,
    link: '/dashboard/seller/reviews',
  });

  return serializeReview(doc);
}

export async function listListingReviews(listingIdRaw: string, query: Record<string, unknown>) {
  const listingId = requireObjectId(listingIdRaw, 'listing id');
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const pipeline: Document[] = [
    { $match: { listingId } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    ...withLookupsPipeline(),
  ];
  const [docs, total] = await Promise.all([
    reviewsCollection.aggregate(pipeline).toArray(),
    reviewsCollection.countDocuments({ listingId }),
  ]);
  return {
    items: docs.map(mapAggregatedReview),
    pagination: buildPagination(page, limit, total),
  };
}

export async function listSellerReviews(sellerIdRaw: string, query: Record<string, unknown>) {
  const sellerId = requireObjectId(sellerIdRaw, 'seller id');
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const pipeline: Document[] = [
    { $match: { sellerId } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    ...withLookupsPipeline(),
  ];
  const [docs, total] = await Promise.all([
    reviewsCollection.aggregate(pipeline).toArray(),
    reviewsCollection.countDocuments({ sellerId }),
  ]);
  return {
    items: docs.map(mapAggregatedReview),
    pagination: buildPagination(page, limit, total),
  };
}

export async function getReviewSummary(filterInput: { listingId?: string; sellerId?: string }) {
  const match: Record<string, unknown> = {};
  const listingId = toObjectId(filterInput.listingId);
  if (listingId) match.listingId = listingId;
  const sellerId = toObjectId(filterInput.sellerId);
  if (sellerId) match.sellerId = sellerId;
  if (!Object.keys(match).length) return null;

  const rows = await reviewsCollection
    .aggregate<{
      averageRating: number;
      count: number;
      distribution: Record<string, number>;
    }>([
      { $match: match },
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$rating' },
          count: { $sum: 1 },
          r1: { $sum: { $cond: [{ $eq: ['$rating', 1] }, 1, 0] } },
          r2: { $sum: { $cond: [{ $eq: ['$rating', 2] }, 1, 0] } },
          r3: { $sum: { $cond: [{ $eq: ['$rating', 3] }, 1, 0] } },
          r4: { $sum: { $cond: [{ $eq: ['$rating', 4] }, 1, 0] } },
          r5: { $sum: { $cond: [{ $eq: ['$rating', 5] }, 1, 0] } },
        },
      },
      {
        $project: {
          _id: 0,
          averageRating: { $round: ['$averageRating', 2] },
          count: 1,
          distribution: { 1: '$r1', 2: '$r2', 3: '$r3', 4: '$r4', 5: '$r5' },
        },
      },
    ])
    .toArray();
  const row = rows[0];
  return {
    averageRating: row?.averageRating ?? 0,
    count: row?.count ?? 0,
    distribution: row?.distribution ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
}

export async function getListingRatingSummary(listingIdRaw: string) {
  const summary = await getReviewSummary({ listingId: listingIdRaw });
  return summary ?? { averageRating: 0, count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
}

export async function getSellerRatingSummary(sellerIdRaw: string) {
  const summary = await getReviewSummary({ sellerId: sellerIdRaw });
  return summary ?? { averageRating: 0, count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
}

export async function listMyReviews(user: RequestUser, query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const pipeline: Document[] = [
    { $match: { reviewerId: user._id } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    ...withLookupsPipeline(),
  ];
  const [docs, total] = await Promise.all([
    reviewsCollection.aggregate(pipeline).toArray(),
    reviewsCollection.countDocuments({ reviewerId: user._id }),
  ]);
  return {
    items: docs.map(mapAggregatedReview),
    pagination: buildPagination(page, limit, total),
  };
}

export async function listTestimonials(limitInput: unknown) {
  const limit = Math.min(12, Math.max(1, Number(limitInput) || 6));
  const pipeline: Document[] = [
    { $match: { rating: { $gte: 4 }, comment: { $exists: true, $ne: '' } } },
    { $sort: { rating: -1, createdAt: -1 } },
    { $limit: limit },
    ...withLookupsPipeline(),
    {
      $lookup: {
        from: 'user',
        localField: 'sellerId',
        foreignField: '_id',
        as: 'seller',
        pipeline: [{ $project: { businessName: 1 } }],
      },
    },
    { $addFields: { seller: { $arrayElemAt: ['$seller', 0] } } },
  ];
  const docs = await reviewsCollection.aggregate(pipeline).toArray();
  return docs.map((doc) => {
    const review = mapAggregatedReview(doc);
    const seller = doc.seller as { businessName?: string } | null | undefined;
    return {
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      reviewer: review.reviewer,
      listing: review.listing,
      sellerBusinessName: seller?.businessName ?? '',
    };
  });
}

export async function listAdminReviews(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const match: Record<string, unknown> = {};
  const rating = Number(query.rating);
  if (Number.isInteger(rating) && rating >= 1 && rating <= 5) match.rating = rating;
  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const users = await usersCollection
      .find({ $or: [{ name: regex }, { email: regex }] }, { projection: { _id: 1 } })
      .toArray();
    const userIds = users.map((doc) => doc._id);
    const listings = await listingsCollection
      .find({ title: regex }, { projection: { _id: 1 } })
      .toArray();
    const listingIds = listings.map((doc) => doc._id);
    match.$or = [
      { comment: regex },
      ...(userIds.length ? [{ reviewerId: { $in: userIds } }] : []),
      ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
    ];
  }
  const pipeline: Document[] = [
    { $match: match },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    ...withLookupsPipeline(),
  ];
  const [docs, total] = await Promise.all([
    reviewsCollection.aggregate(pipeline).toArray(),
    reviewsCollection.countDocuments(match),
  ]);
  return {
    items: docs.map(mapAggregatedReview),
    pagination: buildPagination(page, limit, total),
  };
}

export async function deleteReviewAdmin(reviewIdRaw: string) {
  const _id = requireObjectId(reviewIdRaw, 'review id');
  const existing = await reviewsCollection.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Review not found.', 'NOT_FOUND');
  await reviewsCollection.deleteOne({ _id });
  await notificationService.create({
    userId: existing.reviewerId,
    type: 'review',
    title: 'Review removed',
    message: 'Your review was removed by a marketplace administrator because it did not follow our guidelines.',
    link: '/dashboard/user/reviews',
  });
  return { id: _id.toHexString(), deleted: true as const };
}

export const reviewService = {
  createReview,
  listListingReviews,
  listSellerReviews,
  getListingRatingSummary,
  getSellerRatingSummary,
  listMyReviews,
  listTestimonials,
  listAdminReviews,
  deleteReviewAdmin,
};

export default reviewService;
