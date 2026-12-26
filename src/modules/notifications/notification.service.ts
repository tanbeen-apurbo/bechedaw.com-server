import { ObjectId } from 'mongodb';
import { ApiError, buildPagination } from '../../utils/http.ts';
import { requireObjectId } from '../../utils/ids.ts';
import {
  notificationsCollection,
  toPublicNotification,
  type NotificationType,
} from './notification.model.ts';

interface CreateNotificationInput {
  userId: ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
}

export async function createNotification(input: CreateNotificationInput): Promise<void> {
  await notificationsCollection.insertOne({
    _id: new ObjectId(),
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    link: input.link ?? null,
    read: false,
    createdAt: new Date(),
  });
}

export async function createNotificationSafe(input: CreateNotificationInput): Promise<void> {
  try {
    await createNotification(input);
  } catch (error) {
    // Notifications must never break the primary business operation.
    console.error('Notification creation failed:', error instanceof Error ? error.message : error);
  }
}

export async function listNotifications(userId: ObjectId, pageInput: unknown, limitInput: unknown) {
  const page = Math.max(1, Number(pageInput) || 1);
  const limit = Math.min(50, Math.max(1, Number(limitInput) || 20));
  const filter = { userId };
  const [docs, total, unreadCount] = await Promise.all([
    notificationsCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    notificationsCollection.countDocuments(filter),
    notificationsCollection.countDocuments({ userId, read: false }),
  ]);
  return {
    items: docs.map(toPublicNotification),
    unreadCount,
    pagination: buildPagination(page, limit, total),
  };
}

export async function markNotificationRead(userId: ObjectId, notificationId: string) {
  const _id = requireObjectId(notificationId, 'notification id');
  const result = await notificationsCollection.findOneAndUpdate(
    { _id, userId },
    { $set: { read: true } },
    { returnDocument: 'after' },
  );
  if (!result) throw new ApiError(404, 'Notification not found.', 'NOT_FOUND');
  return toPublicNotification(result);
}

export async function markAllRead(userId: ObjectId) {
  await notificationsCollection.updateMany({ userId, read: false }, { $set: { read: true } });
}

export const notificationService = {
  create: createNotificationSafe,
  list: listNotifications,
  markRead: markNotificationRead,
  markAllRead,
};

export default notificationService;
