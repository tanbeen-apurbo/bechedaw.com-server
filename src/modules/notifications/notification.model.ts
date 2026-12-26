import type { ObjectId } from 'mongodb';
import { db } from '../../config/db.ts';

export const NOTIFICATION_TYPES = [
  'seller_application',
  'listing',
  'order',
  'payment',
  'review',
  'account',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationDocument {
  _id: ObjectId;
  userId: ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  link?: string | null;
  read: boolean;
  createdAt: Date;
}

export interface PublicNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: Date;
}

export const notificationsCollection = db.collection<NotificationDocument>('notifications');

export function toPublicNotification(doc: NotificationDocument): PublicNotification {
  return {
    id: doc._id.toHexString(),
    type: doc.type,
    title: doc.title,
    message: doc.message,
    link: doc.link ?? null,
    read: Boolean(doc.read),
    createdAt: doc.createdAt,
  };
}
