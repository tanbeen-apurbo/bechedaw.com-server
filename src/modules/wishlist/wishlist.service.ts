import type { ObjectId } from 'mongodb';
import { ApiError, pickString } from '../../utils/http.ts';
import { requireObjectId, toObjectId } from '../../utils/ids.ts';
import type { RequestUser } from '../../types/request-user.ts';
import { listingsCollection, PUBLIC_LISTING_STATUSES } from '../listings/listing.model.ts';
import { getListingsByIds } from '../listings/listing.service.ts';
import { usersCollection } from '../users/user.model.ts';

export async function getWishlist(userId: ObjectId) {
  const user = await usersCollection.findOne({ _id: userId }, { projection: { wishlist: 1 } });
  if (!user) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
  const ids = Array.isArray(user.wishlist) ? user.wishlist : [];
  const items = await getListingsByIds(ids);
  return {
    items: items.map((listing) => ({
      ...listing,
      purchasable: PUBLIC_LISTING_STATUSES.includes(listing.status),
    })),
    count: items.length,
  };
}

export async function addToWishlist(user: RequestUser, listingIdRaw: unknown) {
  const listingId = toObjectId(pickString(listingIdRaw));
  if (!listingId) throw new ApiError(400, 'Invalid listing id.', 'INVALID_ID');

  const listing = await listingsCollection.findOne({ _id: listingId, isDeleted: { $ne: true } });
  if (!listing) throw new ApiError(404, 'Listing not found.', 'NOT_FOUND');
  if (!PUBLIC_LISTING_STATUSES.includes(listing.status)) {
    throw new ApiError(400, 'Only available listings can be added to your wishlist.', 'LISTING_UNAVAILABLE');
  }

  const before = await usersCollection.findOne(
    { _id: user._id },
    { projection: { wishlist: 1 } },
  );
  const already = Array.isArray(before?.wishlist)
    ? before.wishlist.some((id) => id.equals(listingId))
    : false;

  if (!already) {
    await usersCollection.updateOne(
      { _id: user._id },
      { $addToSet: { wishlist: listingId }, $set: { updatedAt: new Date() } },
    );
  }
  const after = await usersCollection.findOne(
    { _id: user._id },
    { projection: { wishlist: 1 } },
  );
  return {
    listingId: listingId.toHexString(),
    alreadyWishlisted: already,
    wishlistCount: Array.isArray(after?.wishlist) ? after.wishlist.length : 0,
  };
}

export async function removeFromWishlist(user: RequestUser, listingIdRaw: unknown) {
  const listingId = toObjectId(pickString(listingIdRaw));
  if (!listingId) throw new ApiError(400, 'Invalid listing id.', 'INVALID_ID');
  const updated = await usersCollection.findOneAndUpdate(
    { _id: user._id },
    { $pull: { wishlist: listingId }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after', projection: { wishlist: 1 } },
  );
  return {
    listingId: listingId.toHexString(),
    wishlistCount: Array.isArray(updated?.wishlist) ? updated.wishlist.length : 0,
  };
}

export const wishlistService = { getWishlist, addToWishlist, removeFromWishlist };
export default wishlistService;
