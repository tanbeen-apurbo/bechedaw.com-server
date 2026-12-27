import { ObjectId, type Document } from 'mongodb';
import { withTransaction } from '../../config/db.ts';
import { ApiError, buildPagination, escapeRegex, pickString } from '../../utils/http.ts';
import { requireObjectId, toObjectId } from '../../utils/ids.ts';
import { uploadedFileUrl } from '../../utils/files.ts';
import type { RequestUser } from '../../types/request-user.ts';
import { notificationService } from '../notifications/notification.service.ts';
import { usersCollection, type UserDocument } from '../users/user.model.ts';
import {
  isApplicationStatus,
  sellerApplicationsCollection,
  type SellerApplicationDocument,
} from './sellerApplication.model.ts';

function isSafeDocumentUrl(value: string): boolean {
  if (value.startsWith('/uploads/')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function toPublicApplication(doc: SellerApplicationDocument, user?: Document | null) {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    businessName: doc.businessName,
    businessDescription: doc.businessDescription,
    nidOrDocument: doc.nidOrDocument,
    status: doc.status,
    reviewedBy: doc.reviewedBy ? doc.reviewedBy.toHexString() : null,
    reviewedAt: doc.reviewedAt ?? null,
    rejectionReason: doc.rejectionReason ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(user
      ? {
          user: {
            id: (user._id as ObjectId).toHexString(),
            name: (user.name as string) ?? '',
            email: (user.email as string) ?? '',
            profileImage: (user.image as string | null) ?? null,
            role: (user.role as string) ?? 'user',
            sellerStatus: (user.sellerStatus as string | null) ?? null,
            isBanned: Boolean(user.isBanned),
          },
        }
      : {}),
  };
}

export async function applyForSeller(
  user: RequestUser,
  body: Record<string, unknown>,
  file?: Express.Multer.File,
) {
  if (user.role === 'admin') {
    throw new ApiError(400, 'Admin accounts do not need seller applications.', 'INVALID_OPERATION');
  }
  if (user.role === 'seller' && user.sellerStatus === 'approved') {
    throw new ApiError(409, 'Your account is already an approved seller.', 'ALREADY_SELLER');
  }
  const pending = await sellerApplicationsCollection.findOne({
    userId: user._id,
    status: 'pending',
  });
  if (pending) {
    throw new ApiError(409, 'You already have a seller application awaiting review.', 'APPLICATION_PENDING');
  }

  const businessName = pickString(body.businessName);
  if (businessName.length < 2 || businessName.length > 100) {
    throw new ApiError(400, 'Business name must be between 2 and 100 characters.', 'VALIDATION_ERROR');
  }
  const businessDescription = pickString(body.businessDescription);
  if (businessDescription.length < 10 || businessDescription.length > 1200) {
    throw new ApiError(400, 'Business description must be between 10 and 1200 characters.', 'VALIDATION_ERROR');
  }
  let nidOrDocument = '';
  if (file) nidOrDocument = await uploadedFileUrl(file);
  else {
    nidOrDocument = pickString(body.nidOrDocument ?? body.document);
    if (!nidOrDocument) {
      throw new ApiError(400, 'Upload an NID or supporting document.', 'VALIDATION_ERROR');
    }
    if (!isSafeDocumentUrl(nidOrDocument)) {
      throw new ApiError(400, 'Document must be a valid uploaded file or URL.', 'VALIDATION_ERROR');
    }
  }

  const now = new Date();
  const doc: SellerApplicationDocument = {
    _id: new ObjectId(),
    userId: user._id,
    businessName,
    businessDescription,
    nidOrDocument,
    status: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
    createdAt: now,
    updatedAt: now,
  };
  await sellerApplicationsCollection.insertOne(doc);

  const admins = await usersCollection.find({ role: 'admin' }).project({ _id: 1 }).toArray();
  await Promise.all(
    admins.map((admin) =>
      notificationService.create({
        userId: admin._id,
        type: 'seller_application',
        title: 'New seller application',
        message: `${user.name} (${user.email}) applied to become a seller as "${businessName}".`,
        link: '/dashboard/admin/seller-applications',
      }),
    ),
  );

  return toPublicApplication(doc);
}

export async function getMyApplications(userId: ObjectId) {
  const applications = await sellerApplicationsCollection
    .find({ userId })
    .sort({ createdAt: -1 })
    .toArray();
  return {
    applications: applications.map((doc) => toPublicApplication(doc)),
    latest: applications[0] ? toPublicApplication(applications[0]) : null,
  };
}

export async function listApplicationsAdmin(query: Record<string, unknown>) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 10));
  const match: Record<string, unknown> = {};
  const status = pickString(query.status);
  if (isApplicationStatus(status)) match.status = status;
  const search = pickString(query.search);
  if (search) {
    match.businessName = { $regex: escapeRegex(search), $options: 'i' };
  }

  const pipeline: Document[] = [
    { $match: match },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    {
      $lookup: {
        from: 'user',
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
        pipeline: [
          {
            $project: {
              name: 1,
              email: 1,
              image: 1,
              role: 1,
              sellerStatus: 1,
              isBanned: 1,
            },
          },
        ],
      },
    },
    { $addFields: { user: { $arrayElemAt: ['$user', 0] } } },
  ];
  const [docs, total] = await Promise.all([
    sellerApplicationsCollection.aggregate(pipeline).toArray(),
    sellerApplicationsCollection.countDocuments(match),
  ]);
  return {
    items: docs.map((doc) => toPublicApplication(doc as never, doc.user as Document | null)),
    pagination: buildPagination(page, limit, total),
  };
}

export async function reviewApplication(
  adminId: string,
  applicationId: string,
  decision: 'approved' | 'rejected',
  reasonInput?: unknown,
) {
  const _id = requireObjectId(applicationId, 'application id');
  const adminObjectId = requireObjectId(adminId, 'admin id');
  const application = await sellerApplicationsCollection.findOne({ _id });
  if (!application) throw new ApiError(404, 'Seller application not found.', 'NOT_FOUND');
  if (application.status !== 'pending') {
    throw new ApiError(409, 'This application has already been reviewed.', 'ALREADY_REVIEWED');
  }
  const applicant = await usersCollection.findOne({ _id: application.userId });
  if (!applicant) throw new ApiError(404, 'Applicant account not found.', 'NOT_FOUND');

  const now = new Date();
  const reason = pickString(reasonInput) || 'Application did not meet seller requirements.';

  await withTransaction(async (session) => {
    const opts = session ? { session } : {};
    const updatedApp = await sellerApplicationsCollection.findOneAndUpdate(
      { _id, status: 'pending' },
      {
        $set: {
          status: decision,
          reviewedBy: adminObjectId,
          reviewedAt: now,
          rejectionReason: decision === 'rejected' ? reason.slice(0, 500) : null,
          updatedAt: now,
        },
      },
      { returnDocument: 'after', ...opts },
    );
    if (!updatedApp) {
      throw new ApiError(409, 'This application has already been reviewed.', 'ALREADY_REVIEWED');
    }
    if (decision === 'approved') {
      await usersCollection.updateOne(
        { _id: application.userId },
        {
          $set: {
            role: 'seller',
            sellerStatus: 'approved',
            businessName: application.businessName,
            businessDescription: application.businessDescription,
            updatedAt: now,
          },
        },
        opts,
      );
    } else {
      const set: Partial<UserDocument> = {
        // Approved sellers keep their status; pending/rejected sellers and buyers become "rejected" so they can reapply.
        sellerStatus:
          applicant.role === 'seller' && applicant.sellerStatus === 'approved' ? 'approved' : 'rejected',
        updatedAt: now,
      };
      await usersCollection.updateOne({ _id: application.userId }, { $set: set }, opts);
    }
  });

  if (decision === 'approved') {
    await notificationService.create({
      userId: application.userId,
      type: 'seller_application',
      title: 'Seller application approved',
      message: `Congratulations! "${application.businessName}" is approved. You can now create listings.`,
      link: '/dashboard/seller',
    });
  } else {
    await notificationService.create({
      userId: application.userId,
      type: 'seller_application',
      title: 'Seller application not approved',
      message: `Your seller application was not approved: ${reason}`,
      link: '/become-seller',
    });
  }

  const updated = await sellerApplicationsCollection.findOne({ _id });
  return toPublicApplication(updated ?? { ...application, status: decision });
}

export const sellerApplicationService = {
  applyForSeller,
  getMyApplications,
  listApplicationsAdmin,
  reviewApplication,
};

export default sellerApplicationService;
