import { ObjectId, type Document } from 'mongodb';
import { db, withTransaction } from '../../config/db.ts';
import { ApiError, buildPagination, escapeRegex, pickString } from '../../utils/http.ts';
import { requireObjectId, toObjectId } from '../../utils/ids.ts';
import { filesToUrls, isSafeImageUrl } from '../../utils/files.ts';
import type { RequestUser } from '../../types/request-user.ts';
import { categoriesCollection } from '../categories/category.model.ts';
import { usersCollection } from '../users/user.model.ts';
import { notificationService } from '../notifications/notification.service.ts';
import {
  LISTING_CONDITIONS,
  PUBLIC_LISTING_STATUSES,
  listingsCollection,
  type ListingCondition,
  type ListingDocument,
  type ListingStatus,
  type PublicListing,
} from './listing.model.ts';

const SORTS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  price_asc: { price: 1, createdAt: -1 },
  price_desc: { price: -1, createdAt: -1 },
  popular: { views: -1, createdAt: -1 },
};

export interface ListingQuery {
  search?: string;
  q?: string;
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  condition?: string;
  location?: string;
  sort?: string;
  featured?: string;
  sellerId?: string;
  page?: string;
  limit?: string;
}

async function getBannedSellerIds(): Promise<ObjectId[]> {
  const docs = await usersCollection
    .find({ isBanned: true }, { projection: { _id: 1 } })
    .toArray();
  return docs.map((doc) => doc._id);
}

async function resolveCategoryId(value: string): Promise<ObjectId | null | 'not-found'> {
  if (!value) return null;
  const _id = toObjectId(value);
  if (_id) return _id;
  const category = await categoriesCollection.findOne({
    $or: [
      { slug: value.toLowerCase() },
      { name: { $regex: `^${escapeRegex(value)}$`, $options: 'i' } },
    ],
  });
  return category ? category._id : 'not-found';
}

async function buildPublicFilter(query: ListingQuery): Promise<Record<string, unknown>> {
  const bannedSellerIds = await getBannedSellerIds();
  const filter: Record<string, unknown> = {
    isDeleted: { $ne: true },
    status: { $in: PUBLIC_LISTING_STATUSES },
    sellerId: { $nin: bannedSellerIds },
  };

  const search = pickString(query.search ?? query.q);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: regex }, { description: regex }, { location: regex }];
  }

  const categoryRaw = pickString(query.category);
  if (categoryRaw) {
    const resolved = await resolveCategoryId(categoryRaw);
    filter.categoryId = resolved === 'not-found' ? { $in: [] } : resolved;
  }

  const priceFilter: Record<string, number> = {};
  const minPrice = Number(query.minPrice);
  const maxPrice = Number(query.maxPrice);
  if (query.minPrice !== undefined && query.minPrice !== '' && Number.isFinite(minPrice) && minPrice >= 0) {
    priceFilter.$gte = minPrice;
  }
  if (query.maxPrice !== undefined && query.maxPrice !== '' && Number.isFinite(maxPrice) && maxPrice >= 0) {
    priceFilter.$lte = maxPrice;
  }
  if (Object.keys(priceFilter).length) filter.price = priceFilter;

  const conditionRaw = pickString(query.condition);
  if (conditionRaw) {
    const conditions = conditionRaw
      .split(',')
      .map((value) => value.trim())
      .filter((value): value is ListingCondition =>
        (LISTING_CONDITIONS as readonly string[]).includes(value),
      );
    if (conditions.length) filter.condition = { $in: conditions };
    else filter.condition = { $in: [] };
  }

  const location = pickString(query.location);
  if (location) filter.location = { $regex: new RegExp(escapeRegex(location), 'i') };

  if (query.featured === 'true') filter.isFeatured = true;

  const sellerId = toObjectId(query.sellerId);
  if (sellerId) filter.sellerId = sellerId;

  return filter;
}

function mapAggregatedListing(doc: Document): PublicListing {
  const category = doc.category as
    | { _id: ObjectId; name: string; slug: string }
    | null
    | undefined;
  const seller = doc.seller as
    | {
        _id: ObjectId;
        name?: string;
        image?: string | null;
        businessName?: string | null;
        createdAt?: Date;
      }
    | null
    | undefined;
  return {
    id: (doc._id as ObjectId).toHexString(),
    title: doc.title as string,
    description: doc.description as string,
    images: Array.isArray(doc.images) ? (doc.images as string[]) : [],
    price: Number(doc.price),
    categoryId: (doc.categoryId as ObjectId).toHexString(),
    category: category
      ? { id: category._id.toHexString(), name: category.name, slug: category.slug }
      : null,
    condition: doc.condition as ListingCondition,
    location: doc.location as string,
    sellerId: (doc.sellerId as ObjectId).toHexString(),
    seller: seller
      ? {
          id: seller._id.toHexString(),
          name: seller.name ?? '',
          profileImage: seller.image ?? null,
          businessName: seller.businessName ?? '',
          createdAt: seller.createdAt ?? null,
        }
      : null,
    status: doc.status as ListingStatus,
    isFeatured: Boolean(doc.isFeatured),
    views: Number(doc.views ?? 0),
    rejectionReason: (doc.rejectionReason as string | null | undefined) ?? null,
    soldAt: (doc.soldAt as Date | null | undefined) ?? null,
    createdAt: doc.createdAt as Date,
    updatedAt: doc.updatedAt as Date,
    ...(typeof doc.salesCount === 'number' ? { salesCount: doc.salesCount } : {}),
  };
}

async function aggregateListings(
  filter: Record<string, unknown>,
  sort: Record<string, 1 | -1>,
  skip: number,
  limit: number,
  options: { withSellerEmail?: boolean; withSalesCount?: boolean } = {},
): Promise<PublicListing[]> {
  const pipeline: Document[] = [
    { $match: filter },
    { $sort: sort },
    { $skip: skip },
    { $limit: limit },
    {
      $lookup: {
        from: 'categories',
        localField: 'categoryId',
        foreignField: '_id',
        as: 'category',
        pipeline: [{ $project: { name: 1, slug: 1 } }],
      },
    },
    {
      $lookup: {
        from: 'user',
        localField: 'sellerId',
        foreignField: '_id',
        as: 'seller',
        pipeline: [
          {
            $project: {
              name: 1,
              image: 1,
              businessName: 1,
              createdAt: 1,
              ...(options.withSellerEmail ? { email: 1, phone: 1 } : {}),
            },
          },
        ],
      },
    },
    {
      $addFields: {
        category: { $arrayElemAt: ['$category', 0] },
        seller: { $arrayElemAt: ['$seller', 0] },
      },
    },
  ];
  if (options.withSalesCount) {
    pipeline.push({
      $lookup: {
        from: 'orders',
        let: { listingId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ['$listingId', '$$listingId'] },
              paymentStatus: 'paid',
              status: { $in: ['confirmed', 'shipped', 'delivered'] },
            },
          },
          { $count: 'count' },
        ],
        as: 'sales',
      },
    });
    pipeline.push({
      $addFields: { salesCount: { $ifNull: [{ $arrayElemAt: ['$sales.count', 0] }, 0] } },
    });
    pipeline.push({ $project: { sales: 0 } });
  }

  const docs = await listingsCollection.aggregate(pipeline).toArray();
  return docs.map((doc) => {
    const mapped = mapAggregatedListing(doc);
    if (options.withSellerEmail && doc.seller) {
      const seller = doc.seller as { email?: string; phone?: string | null };
      return { ...mapped, sellerEmail: seller.email ?? '', sellerPhone: seller.phone ?? '' } as PublicListing;
    }
    return mapped;
  });
}

export async function searchListings(query: ListingQuery) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 12));
  const sortKey = pickString(query.sort);
  const sort = SORTS[sortKey] ?? SORTS.newest;
  const filter = await buildPublicFilter(query);
  const [items, total] = await Promise.all([
    aggregateListings(filter, sort, (page - 1) * limit, limit),
    listingsCollection.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

export async function getFeaturedListings(limit = 8): Promise<PublicListing[]> {
  const filter = await buildPublicFilter({ featured: 'true' });
  return aggregateListings(filter, SORTS.newest, 0, Math.min(Math.max(limit, 1), 24));
}

export async function getListingById(
  idOrSlug: string,
  viewer?: RequestUser,
  includeNonPublic = false,
): Promise<PublicListing> {
  const _id = toObjectId(idOrSlug);
  if (!_id) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');

  const raw = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!raw) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');

  const isOwner = viewer?._id.equals(raw.sellerId) ?? false;
  const isAdmin = viewer?.role === 'admin';
  const isPublic = PUBLIC_LISTING_STATUSES.includes(raw.status);
  if (!isPublic && !isOwner && !isAdmin && !includeNonPublic) {
    throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  }
  if (isPublic) {
    const seller = await usersCollection.findOne(
      { _id: raw.sellerId },
      { projection: { isBanned: 1 } },
    );
    if (seller?.isBanned && !isOwner && !isAdmin) {
      throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
    }
  }
  if (isPublic && !isOwner && !isAdmin) {
    await listingsCollection.updateOne({ _id }, { $inc: { views: 1 } });
  }

  const docs = await aggregateListings({ _id }, SORTS.newest, 0, 1);
  const listing = docs[0];
  if (!listing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');

  let wishlisted = false;
  if (viewer) {
    const userDoc = await usersCollection.findOne(
      { _id: viewer._id },
      { projection: { wishlist: 1 } },
    );
    wishlisted = Array.isArray(userDoc?.wishlist)
      ? userDoc.wishlist.some((item) => item.equals(_id))
      : false;
  }
  return { ...listing, ...(wishlisted ? { wishlisted: true } : {}) } as PublicListing;
}

async function parseImageInput(
  body: Record<string, unknown>,
  files?: Express.Multer.File[],
): Promise<string[] | null> {
  const fromFiles = await filesToUrls(files);
  let fromBody: string[] = [];
  const raw = body.images;
  if (Array.isArray(raw)) {
    fromBody = raw.map((item) => String(item).trim()).filter(Boolean);
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) fromBody = parsed.map((item) => String(item).trim()).filter(Boolean);
      else fromBody = [raw.trim()];
    } catch {
      fromBody = raw.split(',').map((item) => item.trim()).filter(Boolean);
    }
  } else if (files === undefined && body.images === undefined) {
    return null;
  }
  const all = [...fromBody, ...fromFiles];
  if (all.length === 0) throw new ApiError(400, 'At least one image is required.', 'VALIDATION_ERROR');
  if (all.length > 5) throw new ApiError(400, 'A listing can have at most 5 images.', 'VALIDATION_ERROR');
  for (const image of all) {
    if (!isSafeImageUrl(image)) {
      throw new ApiError(400, 'Listing images must be valid URLs or uploaded files.', 'VALIDATION_ERROR');
    }
  }
  return Array.from(new Set(all));
}

function validatePrice(value: unknown): number {
  const price = typeof value === 'string' ? Number(value) : (value as number);
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > 100_000_000) {
    throw new ApiError(400, 'Price must be a positive number.', 'VALIDATION_ERROR');
  }
  return Math.round(price * 100) / 100;
}

interface ListingInput {
  title?: unknown;
  description?: unknown;
  categoryId?: unknown;
  condition?: unknown;
  price?: unknown;
  location?: unknown;
  images?: unknown;
}

export async function createListing(
  seller: RequestUser,
  body: ListingInput,
  files?: Express.Multer.File[],
): Promise<PublicListing> {
  const title = pickString(body.title);
  if (title.length < 3 || title.length > 120) {
    throw new ApiError(400, 'Title must be between 3 and 120 characters.', 'VALIDATION_ERROR');
  }
  const description = pickString(body.description);
  if (description.length < 10 || description.length > 4000) {
    throw new ApiError(400, 'Description must be between 10 and 4000 characters.', 'VALIDATION_ERROR');
  }
  const categoryId = requireObjectId(body.categoryId, 'category');
  const category = await categoriesCollection.findOne({ _id: categoryId, isActive: true });
  if (!category) throw new ApiError(400, 'Select a valid active category.', 'VALIDATION_ERROR');
  if (!(LISTING_CONDITIONS as readonly string[]).includes(pickString(body.condition))) {
    throw new ApiError(400, 'Condition must be new, like-new, used, or refurbished.', 'VALIDATION_ERROR');
  }
  const price = validatePrice(body.price);
  const location = pickString(body.location);
  if (location.length < 2 || location.length > 100) {
    throw new ApiError(400, 'Location must be between 2 and 100 characters.', 'VALIDATION_ERROR');
  }
  const images = await parseImageInput(body as Record<string, unknown>, files);
  if (!images) throw new ApiError(400, 'At least one image is required.', 'VALIDATION_ERROR');

  const now = new Date();
  const doc: ListingDocument = {
    _id: new ObjectId(),
    title,
    description,
    images,
    price,
    categoryId,
    condition: body.condition as ListingCondition,
    location,
    sellerId: seller._id,
    status: 'pending',
    isFeatured: false,
    views: 0,
    rejectionReason: null,
    isDeleted: false,
    soldAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await listingsCollection.insertOne(doc);
  return getListingById(doc._id.toHexString(), seller);
}

export async function updateListing(
  seller: RequestUser,
  id: string,
  body: ListingInput,
  files?: Express.Multer.File[],
): Promise<PublicListing> {
  const _id = requireObjectId(id, 'listing id');
  const existing = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!existing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  if (!existing.sellerId.equals(seller._id)) {
    throw new ApiError(403, 'You can only edit your own listings.', 'FORBIDDEN');
  }
  if (existing.status === 'sold') {
    throw new ApiError(400, 'Sold listings cannot be edited.', 'INVALID_OPERATION');
  }

  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (body.title !== undefined) {
    const title = pickString(body.title);
    if (title.length < 3 || title.length > 120) {
      throw new ApiError(400, 'Title must be between 3 and 120 characters.', 'VALIDATION_ERROR');
    }
    set.title = title;
  }
  if (body.description !== undefined) {
    const description = pickString(body.description);
    if (description.length < 10 || description.length > 4000) {
      throw new ApiError(400, 'Description must be between 10 and 4000 characters.', 'VALIDATION_ERROR');
    }
    set.description = description;
  }
  if (body.categoryId !== undefined) {
    const categoryId = requireObjectId(body.categoryId, 'category');
    const category = await categoriesCollection.findOne({ _id: categoryId, isActive: true });
    if (!category) throw new ApiError(400, 'Select a valid active category.', 'VALIDATION_ERROR');
    set.categoryId = categoryId;
  }
  if (body.condition !== undefined) {
    if (!(LISTING_CONDITIONS as readonly string[]).includes(pickString(body.condition))) {
      throw new ApiError(400, 'Condition must be new, like-new, used, or refurbished.', 'VALIDATION_ERROR');
    }
    set.condition = body.condition;
  }
  if (body.price !== undefined) set.price = validatePrice(body.price);
  if (body.location !== undefined) {
    const location = pickString(body.location);
    if (location.length < 2 || location.length > 100) {
      throw new ApiError(400, 'Location must be between 2 and 100 characters.', 'VALIDATION_ERROR');
    }
    set.location = location;
  }
  if (body.images !== undefined || files !== undefined) {
    const images = await parseImageInput(body as Record<string, unknown>, files);
    if (!images) throw new ApiError(400, 'At least one image is required.', 'VALIDATION_ERROR');
    set.images = images;
  }

  // Any seller edit sends the listing back through moderation.
  set.status = 'pending';
  set.rejectionReason = null;
  set.isFeatured = false;

  await listingsCollection.updateOne({ _id, sellerId: seller._id }, { $set: set });
  return getListingById(_id.toHexString(), seller);
}

export async function deleteListing(
  actor: RequestUser,
  id: string,
  asAdmin = false,
): Promise<{ id: string; deleted: true }> {
  const _id = requireObjectId(id, 'listing id');
  const existing = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!existing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  if (!asAdmin && !existing.sellerId.equals(actor._id)) {
    throw new ApiError(403, 'You can only delete your own listings.', 'FORBIDDEN');
  }
  if (!asAdmin && existing.status === 'sold') {
    throw new ApiError(400, 'Sold listings cannot be deleted. Historical orders are preserved.', 'INVALID_OPERATION');
  }
  await listingsCollection.updateOne(
    { _id },
    {
      $set: {
        isDeleted: true,
        status: 'rejected',
        isFeatured: false,
        rejectionReason: asAdmin ? 'Removed by administrator' : 'Deleted by seller',
        updatedAt: new Date(),
      },
    },
  );
  return { id: _id.toHexString(), deleted: true };
}

export async function getListingsByIds(ids: ObjectId[]): Promise<PublicListing[]> {
  if (ids.length === 0) return [];
  const docs = await aggregateListings(
    { _id: { $in: ids }, isDeleted: { $ne: true } },
    { createdAt: -1 },
    0,
    ids.length,
  );
  const byId = new Map(docs.map((listing) => [listing.id, listing]));
  return ids.map((id) => byId.get(id.toHexString())).filter((item): item is PublicListing => Boolean(item));
}

export async function listSellerListings(sellerId: ObjectId, query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 12));
  const sortKey = pickString(query.sort);
  const sort = SORTS[sortKey] ?? SORTS.newest;
  const filter: Record<string, unknown> = { sellerId, isDeleted: { $ne: true } };
  const status = pickString(query.status);
  if (status) filter.status = status;
  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: regex }, { description: regex }];
  }
  const [items, total] = await Promise.all([
    aggregateListings(filter, sort, (page - 1) * limit, limit, { withSalesCount: true }),
    listingsCollection.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

export async function listAdminListings(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const sortKey = pickString(query.sort);
  const sort = SORTS[sortKey] ?? SORTS.newest;
  const filter: Record<string, unknown> = { isDeleted: { $ne: true } };

  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const sellers = await usersCollection
      .find({ $or: [{ name: regex }, { email: regex }] }, { projection: { _id: 1 } })
      .toArray();
    const sellerIds = sellers.map((seller) => seller._id);
    filter.$or = [
      { title: regex },
      { description: regex },
      { location: regex },
      ...(sellerIds.length ? [{ sellerId: { $in: sellerIds } }] : []),
    ];
  }
  const status = pickString(query.status);
  if (status) filter.status = status;
  const categoryRaw = pickString(query.category ?? query.categoryId);
  if (categoryRaw) {
    const resolved = await resolveCategoryId(categoryRaw);
    filter.categoryId = resolved === 'not-found' ? { $in: [] } : resolved;
  }
  const condition = pickString(query.condition);
  if (condition) filter.condition = condition;
  if (query.featured === 'true') filter.isFeatured = true;

  const [items, total] = await Promise.all([
    aggregateListings(filter, sort, (page - 1) * limit, limit, {
      withSellerEmail: true,
      withSalesCount: true,
    }),
    listingsCollection.countDocuments(filter),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
}

export async function approveListing(listingId: string): Promise<PublicListing> {
  const _id = requireObjectId(listingId, 'listing id');
  const existing = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!existing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  if (existing.status === 'sold') {
    throw new ApiError(400, 'A sold listing cannot be approved again.', 'INVALID_OPERATION');
  }
  const updated = await listingsCollection.findOneAndUpdate(
    { _id },
    { $set: { status: 'active', rejectionReason: null, updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  await notificationService.create({
    userId: existing.sellerId,
    type: 'listing',
    title: 'Listing approved',
    message: `Your listing "${existing.title}" is now live on Bechedaw.com.`,
    link: `/listings/${_id.toHexString()}`,
  });
  return getListingById(_id.toHexString());
}

export async function rejectListing(listingId: string, reasonInput: unknown): Promise<PublicListing> {
  const _id = requireObjectId(listingId, 'listing id');
  const existing = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!existing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  if (existing.status === 'sold') {
    throw new ApiError(400, 'A sold listing cannot be rejected.', 'INVALID_OPERATION');
  }
  const reason = pickString(reasonInput) || 'Did not meet marketplace guidelines.';
  const updated = await listingsCollection.findOneAndUpdate(
    { _id },
    {
      $set: {
        status: 'rejected',
        rejectionReason: reason.slice(0, 500),
        isFeatured: false,
        updatedAt: new Date(),
      },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  await notificationService.create({
    userId: existing.sellerId,
    type: 'listing',
    title: 'Listing needs changes',
    message: `Your listing "${existing.title}" was not approved: ${reason}`,
    link: '/dashboard/seller/listings',
  });
  // The rejected listing is intentionally non-public; moderation responses may still read it back.
  return getListingById(_id.toHexString(), undefined, true);
}

export async function setListingFeatured(listingId: string, featured: boolean): Promise<PublicListing> {
  const _id = requireObjectId(listingId, 'listing id');
  const existing = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!existing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  if (featured && !PUBLIC_LISTING_STATUSES.includes(existing.status)) {
    throw new ApiError(400, 'Only approved listings can be featured.', 'INVALID_OPERATION');
  }
  await listingsCollection.updateOne(
    { _id },
    { $set: { isFeatured: featured, updatedAt: new Date() } },
  );
  return getListingById(_id.toHexString());
}

export async function removeListingByAdmin(listingId: string): Promise<{ id: string; deleted: true }> {
  const _id = requireObjectId(listingId, 'listing id');
  const existing = await listingsCollection.findOne({ _id, isDeleted: { $ne: true } });
  if (!existing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  await listingsCollection.updateOne(
    { _id },
    {
      $set: {
        isDeleted: true,
        status: 'rejected',
        isFeatured: false,
        rejectionReason: 'Removed by administrator',
        updatedAt: new Date(),
      },
    },
  );
  await notificationService.create({
    userId: existing.sellerId,
    type: 'listing',
    title: 'Listing removed',
    message: `Your listing "${existing.title}" was removed by an administrator.`,
    link: '/dashboard/seller/listings',
  });
  return { id: _id.toHexString(), deleted: true };
}

export const listingService = {
  searchListings,
  getFeaturedListings,
  getListingById,
  createListing,
  updateListing,
  deleteListing,
  listSellerListings,
  listAdminListings,
  approveListing,
  rejectListing,
  setListingFeatured,
  removeListingByAdmin,
};

export default listingService;
