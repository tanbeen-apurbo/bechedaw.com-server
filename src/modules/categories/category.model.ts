import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export interface CategoryDocument {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  image: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  image: string | null;
  isActive: boolean;
  listingCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

export function toPublicCategory(
  doc: CategoryDocument,
  listingCount?: number,
): PublicCategory {
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description,
    image: doc.image ?? null,
    isActive: Boolean(doc.isActive),
    ...(listingCount !== undefined ? { listingCount } : {}),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export const categoriesCollection = db.collection<CategoryDocument>('categories');
