import { ObjectId } from 'mongodb';
import { db, withTransaction } from '../../config/db.ts';
import { ApiError, escapeRegex, pickString } from '../../utils/http.ts';
import { requireObjectId, toObjectId } from '../../utils/ids.ts';
import { isSafeImageUrl } from '../../utils/files.ts';
import { listingsCollection } from '../listings/listing.model.ts';
import {
  categoriesCollection,
  slugify,
  toPublicCategory,
  type PublicCategory,
} from './category.model.ts';

async function listingCounts(): Promise<Map<string, number>> {
  const rows = await listingsCollection
    .aggregate<{ _id: ObjectId; count: number }>([
      {
        $match: {
          isDeleted: { $ne: true },
          status: { $in: ['approved', 'active', 'sold', 'pending'] },
        },
      },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((row) => [row._id.toHexString(), row.count]));
}

export async function listCategories(includeInactive = false): Promise<PublicCategory[]> {
  const filter = includeInactive ? {} : { isActive: true };
  const [docs, counts] = await Promise.all([
    categoriesCollection.find(filter).sort({ name: 1 }).toArray(),
    listingCounts(),
  ]);
  return docs.map((doc) => toPublicCategory(doc, counts.get(doc._id.toHexString()) ?? 0));
}

export async function popularCategories(limit = 8): Promise<PublicCategory[]> {
  const rows = await categoriesCollection
    .aggregate<{
      category: import('./category.model.ts').CategoryDocument;
      listingCount: number;
    }>([
      { $match: { isActive: true } },
      {
        $lookup: {
          from: 'listings',
          let: { categoryId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$categoryId', '$$categoryId'] },
                    { $ne: ['$isDeleted', true] },
                    { $in: ['$status', ['approved', 'active']] },
                  ],
                },
              },
            },
            { $count: 'count' },
          ],
          as: 'listingStats',
        },
      },
      {
        $addFields: {
          listingCount: {
            $ifNull: [{ $arrayElemAt: ['$listingStats.count', 0] }, 0],
          },
        },
      },
      { $sort: { listingCount: -1, name: 1 } },
      { $limit: Math.min(Math.max(limit, 1), 24) },
      { $project: { listingStats: 0 } },
    ])
    .toArray();
  return rows.map((row) => toPublicCategory(row as never, row.listingCount));
}

export async function getCategory(idOrSlug: string, includeInactive = false): Promise<PublicCategory> {
  const _id = toObjectId(idOrSlug);
  const doc = await categoriesCollection.findOne(
    _id ? { _id } : { slug: idOrSlug.toLowerCase() },
  );
  if (!doc || (!includeInactive && !doc.isActive)) {
    throw new ApiError(404, 'Category not found.', 'NOT_FOUND');
  }
  const count = await listingsCollection.countDocuments({
    categoryId: doc._id,
    isDeleted: { $ne: true },
    status: { $in: ['approved', 'active', 'sold', 'pending'] },
  });
  return toPublicCategory(doc, count);
}

interface CategoryInput {
  name?: string;
  description?: string;
  image?: string | null;
  isActive?: boolean;
}

export async function createCategory(input: CategoryInput): Promise<PublicCategory> {
  const name = pickString(input.name);
  if (name.length < 2 || name.length > 60) {
    throw new ApiError(400, 'Category name must be between 2 and 60 characters.', 'VALIDATION_ERROR');
  }
  const description = pickString(input.description);
  if (description.length > 500) {
    throw new ApiError(400, 'Description must be 500 characters or fewer.', 'VALIDATION_ERROR');
  }
  const image = pickString(input.image);
  if (image && !isSafeImageUrl(image)) {
    throw new ApiError(400, 'Category image must be a valid URL.', 'VALIDATION_ERROR');
  }
  const existing = await categoriesCollection.findOne({
    name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
  });
  if (existing) throw new ApiError(409, 'A category with this name already exists.', 'DUPLICATE_CATEGORY');

  const baseSlug = slugify(name) || `category-${Date.now()}`;
  let slug = baseSlug;
  let suffix = 2;
  while (await categoriesCollection.findOne({ slug })) {
    slug = `${baseSlug}-${suffix++}`;
  }

  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    name,
    slug,
    description,
    image: image || null,
    isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    createdAt: now,
    updatedAt: now,
  };
  await categoriesCollection.insertOne(doc);
  return toPublicCategory(doc, 0);
}

export async function updateCategory(id: string, input: CategoryInput): Promise<PublicCategory> {
  const _id = requireObjectId(id, 'category id');
  const existing = await categoriesCollection.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Category not found.', 'NOT_FOUND');

  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    const name = pickString(input.name);
    if (name.length < 2 || name.length > 60) {
      throw new ApiError(400, 'Category name must be between 2 and 60 characters.', 'VALIDATION_ERROR');
    }
    const duplicate = await categoriesCollection.findOne({
      _id: { $ne: _id },
      name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
    });
    if (duplicate) throw new ApiError(409, 'A category with this name already exists.', 'DUPLICATE_CATEGORY');
    set.name = name;
  }
  if (input.description !== undefined) {
    const description = pickString(input.description);
    if (description.length > 500) {
      throw new ApiError(400, 'Description must be 500 characters or fewer.', 'VALIDATION_ERROR');
    }
    set.description = description;
  }
  if (input.image !== undefined) {
    const image = pickString(input.image);
    if (image && !isSafeImageUrl(image)) {
      throw new ApiError(400, 'Category image must be a valid URL.', 'VALIDATION_ERROR');
    }
    set.image = image || null;
  }
  if (input.isActive !== undefined) set.isActive = Boolean(input.isActive);

  const updated = await categoriesCollection.findOneAndUpdate(
    { _id },
    { $set: set },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'Category not found.', 'NOT_FOUND');
  const count = await listingsCollection.countDocuments({
    categoryId: _id,
    isDeleted: { $ne: true },
    status: { $in: ['approved', 'active', 'sold', 'pending'] },
  });
  return toPublicCategory(updated, count);
}

export async function deleteCategory(id: string, reassignToRaw?: string) {
  const _id = requireObjectId(id, 'category id');
  const existing = await categoriesCollection.findOne({ _id });
  if (!existing) throw new ApiError(404, 'Category not found.', 'NOT_FOUND');

  const referenced = await listingsCollection.countDocuments({
    categoryId: _id,
    isDeleted: { $ne: true },
  });
  const reassignTo = toObjectId(reassignToRaw);

  if (referenced > 0 && !reassignTo) {
    throw new ApiError(
      409,
      `This category is used by ${referenced} listing(s). Reassign them to another category before deleting.`,
      'CATEGORY_IN_USE',
      { listingCount: referenced },
    );
  }
  if (reassignTo) {
    if (reassignTo.equals(_id)) {
      throw new ApiError(400, 'Cannot reassign listings to the category being deleted.', 'INVALID_OPERATION');
    }
    const target = await categoriesCollection.findOne({ _id: reassignTo });
    if (!target) throw new ApiError(404, 'Reassignment target category not found.', 'NOT_FOUND');
  }

  let reassigned = 0;
  await withTransaction(async (session) => {
    if (referenced > 0 && reassignTo) {
      const result = await listingsCollection.updateMany(
        { categoryId: _id },
        { $set: { categoryId: reassignTo, updatedAt: new Date() } },
        session ? { session } : {},
      );
      reassigned = result.modifiedCount;
    }
    await categoriesCollection.deleteOne({ _id }, session ? { session } : {});
  });

  return { id: _id.toHexString(), reassigned };
}

export const categoryService = {
  listCategories,
  popularCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
};

export default categoryService;
