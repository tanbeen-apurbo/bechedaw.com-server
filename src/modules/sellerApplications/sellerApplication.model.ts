import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export const APPLICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface SellerApplicationDocument {
  _id: ObjectId;
  userId: ObjectId;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
  status: ApplicationStatus;
  reviewedBy?: ObjectId | null;
  reviewedAt?: Date | null;
  rejectionReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function isApplicationStatus(value: unknown): value is ApplicationStatus {
  return typeof value === 'string' && (APPLICATION_STATUSES as readonly string[]).includes(value);
}

export const sellerApplicationsCollection =
  db.collection<SellerApplicationDocument>('sellerApplications');
