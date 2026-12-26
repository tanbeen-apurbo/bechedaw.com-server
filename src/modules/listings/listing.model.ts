import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export const LISTING_CONDITIONS = ['new', 'like-new', 'used', 'refurbished'] as const;
export type ListingCondition = (typeof LISTING_CONDITIONS)[number];

export const LISTING_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'sold',
  'active',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** Both `approved` and `active` mean approved, publicly visible and purchasable. */
export const PUBLIC_LISTING_STATUSES: ListingStatus[] = ['approved', 'active'];

export interface ListingDocument {
  _id: ObjectId;
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: ObjectId;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  rejectionReason?: string | null;
  isDeleted?: boolean;
  soldAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicListing {
  id: string;
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: string;
  category: { id: string; name: string; slug: string } | null;
  condition: ListingCondition;
  location: string;
  sellerId: string;
  seller: {
    id: string;
    name: string;
    profileImage: string | null;
    businessName: string;
    createdAt: Date | null;
  } | null;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  rejectionReason: string | null;
  soldAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  salesCount?: number;
}

export function isListingCondition(value: unknown): value is ListingCondition {
  return typeof value === 'string' && (LISTING_CONDITIONS as readonly string[]).includes(value);
}

export function isListingStatus(value: unknown): value is ListingStatus {
  return typeof value === 'string' && (LISTING_STATUSES as readonly string[]).includes(value);
}

export const listingsCollection = db.collection<ListingDocument>('listings');
