import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export interface ReviewDocument {
  _id: ObjectId;
  orderId: ObjectId;
  reviewerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
}

export const reviewsCollection = db.collection<ReviewDocument>('reviews');
