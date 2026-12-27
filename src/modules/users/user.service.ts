import { ObjectId } from 'mongodb';
import { ApiError, buildPagination, escapeRegex, pickString } from '../../utils/http.ts';
import { isSafeImageUrl, uploadedFileUrl } from '../../utils/files.ts';
import { requireObjectId } from '../../utils/ids.ts';
import type { RequestUser } from '../../types/request-user.ts';
import { listingsCollection } from '../listings/listing.model.ts';
import { ordersCollection } from '../orders/order.model.ts';
import { notificationService } from '../notifications/notification.service.ts';
import {
  isUserRole,
  toPublicUser,
  usersCollection,
  type PublicUser,
  type UserDocument,
  type UserRole,
} from './user.model.ts';

function cleanString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export async function getFreshUser(userId: string): Promise<RequestUser> {
  const _id = requireObjectId(userId, 'user id');
  const doc = await usersCollection.findOne({ _id });
  if (!doc) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
  return { ...toPublicUser(doc), _id: doc._id };
}

export async function updateProfile(
  user: RequestUser,
  body: Record<string, unknown>,
  profileFile?: Express.Multer.File,
) {
  const set: Partial<UserDocument> = { updatedAt: new Date() };

  if (body.name !== undefined) {
    const name = cleanString(body.name, 80);
    if (name.length < 2) throw new ApiError(400, 'Name must be at least 2 characters.', 'VALIDATION_ERROR');
    set.name = name;
  }
  if (body.phone !== undefined) {
    const phone = cleanString(body.phone, 30);
    if (phone && !/^[+\d][\d\s-]{5,24}$/.test(phone)) {
      throw new ApiError(400, 'Enter a valid phone number.', 'VALIDATION_ERROR');
    }
    set.phone = phone;
  }
  if (body.address !== undefined) {
    set.address = cleanString(body.address, 300);
  }
  if (profileFile) {
    set.image = await uploadedFileUrl(profileFile);
  } else if (body.profileImage !== undefined) {
    const profileImage = cleanString(body.profileImage, 1000);
    if (profileImage && !isSafeImageUrl(profileImage)) {
      throw new ApiError(400, 'Profile image must be a valid URL.', 'VALIDATION_ERROR');
    }
    set.image = profileImage || null;
  }

  const wantsBusinessFields =
    body.businessName !== undefined || body.businessDescription !== undefined;
  if (wantsBusinessFields) {
    if (user.role !== 'seller') {
      throw new ApiError(
        403,
        'Only seller accounts can update business information.',
        'FORBIDDEN',
      );
    }
    if (body.businessName !== undefined) {
      const businessName = cleanString(body.businessName, 100);
      if (businessName.length < 2) {
        throw new ApiError(400, 'Business name must be at least 2 characters.', 'VALIDATION_ERROR');
      }
      set.businessName = businessName;
    }
    if (body.businessDescription !== undefined) {
      set.businessDescription = cleanString(body.businessDescription, 1200);
    }
  }

  const updated = await usersCollection.findOneAndUpdate(
    { _id: user._id },
    { $set: set },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
  return toPublicUser(updated);
}

export async function listUsersAdmin(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const filter: Record<string, unknown> = {};
  const search = pickString(query.search);
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }
  const role = pickString(query.role);
  if (isUserRole(role)) filter.role = role;
  const sellerStatus = pickString(query.sellerStatus);
  if (sellerStatus) filter.sellerStatus = sellerStatus;
  if (query.banned === 'true') filter.isBanned = true;

  const [docs, total] = await Promise.all([
    usersCollection
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    usersCollection.countDocuments(filter),
  ]);

  return {
    items: docs.map(toPublicUser),
    pagination: buildPagination(page, limit, total),
  };
}

export async function getUserDetails(adminId: string, targetId: string) {
  const _id = requireObjectId(targetId, 'user id');
  const doc = await usersCollection.findOne({ _id });
  if (!doc) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
  const isSeller = doc.role === 'seller';
  const [listingCount, orderCount, salesCount, recentListings] = await Promise.all([
    isSeller ? listingsCollection.countDocuments({ sellerId: _id, isDeleted: { $ne: true } }) : 0,
    ordersCollection.countDocuments({ buyerId: _id }),
    isSeller ? ordersCollection.countDocuments({ sellerId: _id }) : 0,
    isSeller
      ? listingsCollection
          .find({ sellerId: _id, isDeleted: { $ne: true } })
          .sort({ createdAt: -1 })
          .limit(5)
          .project({ title: 1, price: 1, status: 1, views: 1, createdAt: 1, images: 1 })
          .toArray()
      : Promise.resolve([]),
  ]);
  return {
    user: toPublicUser(doc),
    stats: { listingCount, orderCount, salesCount },
    recentListings: recentListings.map((item) => ({
      id: item._id.toHexString(),
      title: item.title,
      price: item.price,
      status: item.status,
      views: item.views,
      image: item.images?.[0] ?? null,
      createdAt: item.createdAt,
    })),
    requestedBy: adminId,
  };
}

async function getTargetUser(targetId: string) {
  const _id = requireObjectId(targetId, 'user id');
  const doc = await usersCollection.findOne({ _id });
  if (!doc) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
  return doc;
}

export async function setUserBanned(
  adminId: string,
  targetId: string,
  banned: boolean,
): Promise<PublicUser> {
  const target = await getTargetUser(targetId);
  if (target._id.toHexString() === adminId) {
    throw new ApiError(400, 'You cannot ban your own admin account.', 'INVALID_OPERATION');
  }
  if (banned && target.role === 'admin') {
    const otherAdmins = await usersCollection.countDocuments({
      role: 'admin',
      isBanned: { $ne: true },
      _id: { $ne: target._id },
    });
    if (otherAdmins < 1) {
      throw new ApiError(409, 'At least one active admin account is required.', 'LAST_ADMIN');
    }
  }
  const updated = await usersCollection.findOneAndUpdate(
    { _id: target._id },
    { $set: { isBanned: banned, updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'User not found.', 'NOT_FOUND');

  await notificationService.create({
    userId: target._id,
    type: 'account',
    title: banned ? 'Account suspended' : 'Account restored',
    message: banned
      ? 'Your account has been suspended by an administrator.'
      : 'Your account has been restored. You can use Bechedaw.com again.',
    link: '/dashboard/profile',
  });
  return toPublicUser(updated);
}

export async function promoteToSeller(targetId: string): Promise<PublicUser> {
  const target = await getTargetUser(targetId);
  if (target.isBanned) throw new ApiError(400, 'Banned users cannot be promoted.', 'INVALID_OPERATION');
  if (target.role === 'admin') throw new ApiError(400, 'Admins cannot be promoted to sellers.', 'INVALID_OPERATION');
  if (target.role === 'seller' && target.sellerStatus === 'approved') {
    throw new ApiError(409, 'This user is already an approved seller.', 'ALREADY_SELLER');
  }
  const updated = await usersCollection.findOneAndUpdate(
    { _id: target._id },
    {
      $set: {
        role: 'seller',
        sellerStatus: 'approved',
        businessName: target.businessName?.trim() || `${target.name}'s Shop`,
        updatedAt: new Date(),
      },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'User not found.', 'NOT_FOUND');

  await notificationService.create({
    userId: target._id,
    type: 'seller_application',
    title: 'You are now an approved seller',
    message: 'An administrator promoted your account to an approved seller. You can start listing items.',
    link: '/dashboard/seller',
  });
  return toPublicUser(updated);
}

export async function updateUserRole(adminId: string, targetId: string, role: UserRole): Promise<PublicUser> {
  const target = await getTargetUser(targetId);
  if (target._id.toHexString() === adminId && role !== 'admin') {
    throw new ApiError(400, 'You cannot change your own admin role.', 'INVALID_OPERATION');
  }
  if (target.role === 'admin' && role !== 'admin') {
    const otherAdmins = await usersCollection.countDocuments({
      role: 'admin',
      isBanned: { $ne: true },
      _id: { $ne: target._id },
    });
    if (otherAdmins < 1) {
      throw new ApiError(409, 'At least one active admin account is required.', 'LAST_ADMIN');
    }
  }
  const update: Partial<UserDocument> = { role, updatedAt: new Date() };
  if (role === 'seller') {
    update.sellerStatus = 'approved';
    update.businessName = target.businessName?.trim() || `${target.name}'s Shop`;
  } else {
    update.sellerStatus = null;
  }
  const updated = await usersCollection.findOneAndUpdate(
    { _id: target._id },
    { $set: update },
    { returnDocument: 'after' },
  );
  if (!updated) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
  return toPublicUser(updated);
}

export const userService = {
  getFreshUser,
  updateProfile,
  listUsersAdmin,
  getUserDetails,
  setUserBanned,
  promoteToSeller,
  updateUserRole,
};

export default userService;
