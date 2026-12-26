import type { ObjectId, WithId } from 'mongodb';
import { db } from '../../config/db.ts';

export const USER_ROLES = ['admin', 'user', 'seller'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const SELLER_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type SellerStatus = (typeof SELLER_STATUSES)[number];

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

export function isSellerStatus(value: unknown): value is SellerStatus {
  return typeof value === 'string' && (SELLER_STATUSES as readonly string[]).includes(value);
}

export interface UserDocument {
  _id: ObjectId;
  id?: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  image?: string | null;
  role?: UserRole;
  sellerStatus?: SellerStatus | null;
  phone?: string | null;
  address?: string | null;
  businessName?: string | null;
  businessDescription?: string | null;
  isBanned?: boolean;
  wishlist?: ObjectId[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  profileImage: string | null;
  phone: string;
  address: string;
  role: UserRole;
  sellerStatus: SellerStatus | null;
  businessName: string;
  businessDescription: string;
  isBanned: boolean;
  wishlistCount: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export function toPublicUser(doc: WithId<UserDocument>): PublicUser {
  return {
    id: doc._id.toHexString(),
    name: doc.name ?? '',
    email: doc.email ?? '',
    profileImage: doc.image ?? null,
    phone: typeof doc.phone === 'string' ? doc.phone : '',
    address: typeof doc.address === 'string' ? doc.address : '',
    role: isUserRole(doc.role) ? doc.role : 'user',
    sellerStatus: isSellerStatus(doc.sellerStatus) ? doc.sellerStatus : null,
    businessName: typeof doc.businessName === 'string' ? doc.businessName : '',
    businessDescription:
      typeof doc.businessDescription === 'string' ? doc.businessDescription : '',
    isBanned: Boolean(doc.isBanned),
    wishlistCount: Array.isArray(doc.wishlist) ? doc.wishlist.length : 0,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null,
  };
}

export const usersCollection = db.collection<UserDocument>('user');
