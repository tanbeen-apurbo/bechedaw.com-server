import { ObjectId, type Document } from 'mongodb';
import { categoriesCollection } from '../categories/category.model.ts';
import { listingsCollection } from '../listings/listing.model.ts';
import { notificationsCollection } from '../notifications/notification.model.ts';
import { ordersCollection } from '../orders/order.model.ts';
import { reviewsCollection } from '../reviews/review.model.ts';
import { sellerApplicationsCollection } from '../sellerApplications/sellerApplication.model.ts';
import { usersCollection } from '../users/user.model.ts';

const PAID_ORDER_STATUSES = ['confirmed', 'shipped', 'delivered'];
const PAID_MATCH = {
  paymentStatus: 'paid',
  status: { $in: PAID_ORDER_STATUSES },
};

const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

interface MonthBucket {
  key: string;
  label: string;
  year: number;
  month: number;
}

function lastTwelveMonths(now = new Date()): MonthBucket[] {
  const buckets: MonthBucket[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    buckets.push({
      key: `${year}-${String(month).padStart(2, '0')}`,
      label: `${MONTH_LABELS[month - 1]} ${year}`,
      year,
      month,
    });
  }
  return buckets;
}

function startOfTwelveMonthWindow(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
}

function startOfMonth(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function monthlyKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** Monthly revenue and order counts using $match + $group + $project on orders. */
async function monthlyOrderStats(match: Record<string, unknown>, since: Date) {
  return ordersCollection
    .aggregate<{
      year: number;
      month: number;
      orders: number;
      paidOrders: number;
      revenue: number;
    }>([
      {
        $match: {
          ...match,
          createdAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          orders: { $sum: 1 },
          paidOrders: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$paymentStatus', 'paid'] },
                    { $in: ['$status', PAID_ORDER_STATUSES] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          revenue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$paymentStatus', 'paid'] },
                    { $in: ['$status', PAID_ORDER_STATUSES] },
                  ],
                },
                '$amount',
                0,
              ],
            },
          },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          orders: 1,
          paidOrders: 1,
          revenue: { $round: ['$revenue', 2] },
        },
      },
    ])
    .toArray();
}

async function monthlyRevenueFromPaidAt(match: Record<string, unknown>, since: Date) {
  return ordersCollection
    .aggregate<{ year: number; month: number; revenue: number; paidOrders: number }>([
      {
        $match: {
          ...match,
          paymentStatus: 'paid',
          status: { $in: PAID_ORDER_STATUSES },
          paidAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: { year: { $year: '$paidAt' }, month: { $month: '$paidAt' } },
          revenue: { $sum: '$amount' },
          paidOrders: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          revenue: { $round: ['$revenue', 2] },
          paidOrders: 1,
        },
      },
    ])
    .toArray();
}

async function monthlyUserSignups(since: Date) {
  return usersCollection
    .aggregate<{ year: number; month: number; users: number; sellers: number }>([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          users: { $sum: 1 },
          sellers: { $sum: { $cond: [{ $eq: ['$role', 'seller'] }, 1, 0] } },
        },
      },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          users: 1,
          sellers: 1,
        },
      },
    ])
    .toArray();
}

async function monthlyListingCounts(since: Date) {
  return listingsCollection
    .aggregate<{ year: number; month: number; listings: number; approved: number }>([
      { $match: { createdAt: { $gte: since }, isDeleted: { $ne: true } } },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          listings: { $sum: 1 },
          approved: {
            $sum: { $cond: [{ $in: ['$status', ['approved', 'active']] }, 1, 0] },
          },
        },
      },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          listings: 1,
          approved: 1,
        },
      },
    ])
    .toArray();
}

export async function getAdminOverview() {
  const now = new Date();
  const since = startOfTwelveMonthWindow(now);
  const monthStart = startOfMonth(now);

  const [
    userRows,
    listingRows,
    orderRows,
    categoryCount,
    applicationRows,
    reviewRows,
    statusDistribution,
    monthlyOrderRows,
    monthlyPaidRows,
    monthlySignupRows,
    monthlyListingRows,
    topCategories,
    topSellers,
    recentOrders,
  ] = await Promise.all([
    usersCollection
      .aggregate<Record<string, number>>([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            admins: { $sum: { $cond: [{ $eq: ['$role', 'admin'] }, 1, 0] } },
            buyers: { $sum: { $cond: [{ $eq: ['$role', 'user'] }, 1, 0] } },
            sellers: { $sum: { $cond: [{ $eq: ['$role', 'seller'] }, 1, 0] } },
            approvedSellers: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$role', 'seller'] }, { $eq: ['$sellerStatus', 'approved'] }] },
                  1,
                  0,
                ],
              },
            },
            pendingSellers: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$role', 'seller'] }, { $eq: ['$sellerStatus', 'pending'] }] },
                  1,
                  0,
                ],
              },
            },
            rejectedSellers: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$role', 'seller'] }, { $eq: ['$sellerStatus', 'rejected'] }] },
                  1,
                  0,
                ],
              },
            },
            bannedUsers: { $sum: { $cond: [{ $eq: ['$isBanned', true] }, 1, 0] } },
            newUsersThisMonth: { $sum: { $cond: [{ $gte: ['$createdAt', monthStart] }, 1, 0] } },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    listingsCollection
      .aggregate<Record<string, number>>([
        { $match: { isDeleted: { $ne: true } } },
        {
          $group: {
            _id: null,
            totalListings: { $sum: 1 },
            activeListings: {
              $sum: { $cond: [{ $in: ['$status', ['approved', 'active']] }, 1, 0] },
            },
            pendingListings: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
            soldListings: { $sum: { $cond: [{ $eq: ['$status', 'sold'] }, 1, 0] } },
            rejectedListings: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } },
            featuredListings: { $sum: { $cond: [{ $eq: ['$isFeatured', true] }, 1, 0] } },
            totalViews: { $sum: { $ifNull: ['$views', 0] } },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    ordersCollection
      .aggregate<Record<string, number>>([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$paymentStatus', 'paid'] },
                      { $in: ['$status', PAID_ORDER_STATUSES] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            revenue: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$paymentStatus', 'paid'] },
                      { $in: ['$status', PAID_ORDER_STATUSES] },
                    ],
                  },
                  '$amount',
                  0,
                ],
              },
            },
            pendingOrders: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
            shippedOrders: { $sum: { $cond: [{ $eq: ['$status', 'shipped'] }, 1, 0] } },
            deliveredOrders: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
            cancelledOrders: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
            refundedOrders: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 1, 0] } },
            refundedAmount: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', 'refunded'] }, '$amount', 0] },
            },
          },
        },
        {
          $project: {
            _id: 0,
            totalOrders: 1,
            paidOrders: 1,
            revenue: { $round: ['$revenue', 2] },
            pendingOrders: 1,
            shippedOrders: 1,
            deliveredOrders: 1,
            cancelledOrders: 1,
            refundedOrders: 1,
            refundedAmount: { $round: ['$refundedAmount', 2] },
          },
        },
      ])
      .toArray(),
    categoriesCollection.countDocuments({}),
    sellerApplicationsCollection
      .aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ])
      .toArray(),
    reviewsCollection
      .aggregate<{ averageRating: number; totalReviews: number }>([
        {
          $group: {
            _id: null,
            averageRating: { $avg: '$rating' },
            totalReviews: { $sum: 1 },
          },
        },
        { $project: { _id: 0, averageRating: { $round: ['$averageRating', 2] }, totalReviews: 1 } },
      ])
      .toArray(),
    listingsCollection
      .aggregate<{ _id: string; count: number }>([
        { $match: { isDeleted: { $ne: true } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $project: { _id: 0, status: '$_id', count: 1 } },
        { $sort: { count: -1 } },
      ])
      .toArray(),
    monthlyOrderStats({}, since),
    monthlyRevenueFromPaidAt({}, since),
    monthlyUserSignups(since),
    monthlyListingCounts(since),
    // Top categories with revenue derived by joining paid orders to listings to categories.
    ordersCollection
      .aggregate<{
        categoryId: string;
        name: string;
        slug: string;
        revenue: number;
        sold: number;
        listings: number;
      }>([
        { $match: PAID_MATCH },
        {
          $lookup: {
            from: 'listings',
            localField: 'listingId',
            foreignField: '_id',
            as: 'listing',
            pipeline: [{ $project: { categoryId: 1 } }],
          },
        },
        { $unwind: { path: '$listing', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: '$listing.categoryId',
            revenue: { $sum: '$amount' },
            sold: { $sum: 1 },
          },
        },
        {
          $lookup: {
            from: 'categories',
            localField: '_id',
            foreignField: '_id',
            as: 'category',
            pipeline: [{ $project: { name: 1, slug: 1 } }],
          },
        },
        { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
        {
          $lookup: {
            from: 'listings',
            let: { categoryId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$categoryId', '$$categoryId'] },
                  isDeleted: { $ne: true },
                },
              },
              { $count: 'count' },
            ],
            as: 'listingStats',
          },
        },
        {
          $project: {
            _id: 0,
            categoryId: { $toString: { $ifNull: ['$_id', 'uncategorized'] } },
            name: { $ifNull: ['$category.name', 'Uncategorized'] },
            slug: { $ifNull: ['$category.slug', ''] },
            revenue: { $round: ['$revenue', 2] },
            sold: 1,
            listings: { $ifNull: [{ $arrayElemAt: ['$listingStats.count', 0] }, 0] },
          },
        },
        { $sort: { revenue: -1, sold: -1 } },
        { $limit: 6 },
      ])
      .toArray(),
    // Top sellers by paid revenue with listing stats via $lookup.
    usersCollection
      .aggregate<{
        id: string;
        name: string;
        email: string;
        profileImage: string | null;
        businessName: string;
        sellerStatus: string | null;
        listings: number;
        views: number;
        sales: number;
        revenue: number;
      }>([
        { $match: { role: 'seller', sellerStatus: 'approved' } },
        {
          $lookup: {
            from: 'listings',
            let: { sellerId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$sellerId', '$$sellerId'] },
                  isDeleted: { $ne: true },
                },
              },
              {
                $group: {
                  _id: null,
                  listings: { $sum: 1 },
                  views: { $sum: { $ifNull: ['$views', 0] } },
                },
              },
            ],
            as: 'listingStats',
          },
        },
        {
          $lookup: {
            from: 'orders',
            let: { sellerId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$sellerId', '$$sellerId'] },
                  paymentStatus: 'paid',
                  status: { $in: PAID_ORDER_STATUSES },
                },
              },
              { $group: { _id: null, revenue: { $sum: '$amount' }, sales: { $sum: 1 } } },
            ],
            as: 'salesStats',
          },
        },
        {
          $addFields: {
            listings: { $ifNull: [{ $arrayElemAt: ['$listingStats.listings', 0] }, 0] },
            views: { $ifNull: [{ $arrayElemAt: ['$listingStats.views', 0] }, 0] },
            sales: { $ifNull: [{ $arrayElemAt: ['$salesStats.sales', 0] }, 0] },
            revenue: { $ifNull: [{ $arrayElemAt: ['$salesStats.revenue', 0] }, 0] },
          },
        },
        { $sort: { revenue: -1, sales: -1, listings: -1 } },
        { $limit: 5 },
        {
          $project: {
            _id: 0,
            id: { $toString: '$_id' },
            name: 1,
            email: 1,
            profileImage: '$image',
            businessName: { $ifNull: ['$businessName', ''] },
            sellerStatus: { $ifNull: ['$sellerStatus', null] },
            listings: 1,
            views: 1,
            sales: 1,
            revenue: { $round: ['$revenue', 2] },
          },
        },
      ])
      .toArray(),
    // Recent orders with buyer/seller names resolved through $lookup.
    ordersCollection
      .aggregate<Document>([
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: 6 },
        {
          $lookup: {
            from: 'user',
            localField: 'buyerId',
            foreignField: '_id',
            as: 'buyer',
            pipeline: [{ $project: { _id: 0, id: { $toString: '$_id' }, name: 1, email: 1 } }],
          },
        },
        {
          $lookup: {
            from: 'user',
            localField: 'sellerId',
            foreignField: '_id',
            as: 'seller',
            pipeline: [
              { $project: { _id: 0, id: { $toString: '$_id' }, name: 1, email: 1, businessName: 1 } },
            ],
          },
        },
        {
          $project: {
            _id: 0,
            id: { $toString: '$_id' },
            orderNumber: 1,
            amount: 1,
            currency: 1,
            status: 1,
            paymentStatus: 1,
            listingTitle: '$listingSnapshot.title',
            listingImage: '$listingSnapshot.image',
            buyer: { $arrayElemAt: ['$buyer', 0] },
            seller: { $arrayElemAt: ['$seller', 0] },
            createdAt: 1,
          },
        },
      ])
      .toArray(),
  ]);

  const emptyUser = {
    totalUsers: 0,
    admins: 0,
    buyers: 0,
    sellers: 0,
    approvedSellers: 0,
    pendingSellers: 0,
    rejectedSellers: 0,
    bannedUsers: 0,
    newUsersThisMonth: 0,
  };
  const emptyListing = {
    totalListings: 0,
    activeListings: 0,
    pendingListings: 0,
    soldListings: 0,
    rejectedListings: 0,
    featuredListings: 0,
    totalViews: 0,
  };
  const emptyOrder = {
    totalOrders: 0,
    paidOrders: 0,
    revenue: 0,
    pendingOrders: 0,
    shippedOrders: 0,
    deliveredOrders: 0,
    cancelledOrders: 0,
    refundedOrders: 0,
    refundedAmount: 0,
  };

  const months = lastTwelveMonths(now).map((bucket) => ({
    month: bucket.key,
    label: bucket.label,
    revenue: 0,
    paidOrders: 0,
    orders: 0,
    newUsers: 0,
    newSellers: 0,
    newListings: 0,
  }));
  const monthMap = new Map(months.map((row) => [row.month, row]));

  for (const row of monthlyOrderRows) {
    const key = monthlyKey(row.year, row.month);
    const entry = monthMap.get(key);
    if (entry) {
      entry.orders = row.orders;
      entry.paidOrders = row.paidOrders;
      entry.revenue = roundMoney(row.revenue);
    }
  }
  for (const row of monthlyPaidRows) {
    const key = monthlyKey(row.year, row.month);
    const entry = monthMap.get(key);
    if (entry) {
      entry.revenue = roundMoney(row.revenue);
      entry.paidOrders = row.paidOrders;
    }
  }
  for (const row of monthlySignupRows) {
    const key = monthlyKey(row.year, row.month);
    const entry = monthMap.get(key);
    if (entry) {
      entry.newUsers = row.users;
      entry.newSellers = row.sellers;
    }
  }
  for (const row of monthlyListingRows) {
    const key = monthlyKey(row.year, row.month);
    const entry = monthMap.get(key);
    if (entry) entry.newListings = row.listings;
  }

  const applicationCounts = { total: 0, pending: 0, approved: 0, rejected: 0 };
  for (const row of applicationRows) {
    const count = Number(row.count) || 0;
    applicationCounts.total += count;
    if (row._id === 'pending') applicationCounts.pending = count;
    if (row._id === 'approved') applicationCounts.approved = count;
    if (row._id === 'rejected') applicationCounts.rejected = count;
  }

  const reviews = reviewRows[0] ?? { averageRating: 0, totalReviews: 0 };

  return {
    generatedAt: new Date().toISOString(),
    users: { ...emptyUser, ...(userRows[0] ?? {}) },
    listings: { ...emptyListing, ...(listingRows[0] ?? {}) },
    orders: { ...emptyOrder, ...(orderRows[0] ?? {}) },
    reviews: {
      totalReviews: Number(reviews.totalReviews) || 0,
      averageRating: Number(reviews.averageRating) || 0,
    },
    sellerApplications: applicationCounts,
    categories: { total: categoryCount },
    monthlyPerformance: months,
    listingStatusDistribution: statusDistribution.map((row) => ({
      status: row._id,
      count: row.count,
    })),
    topCategories,
    topSellers,
    recentOrders,
  };
}

export async function getSellerOverview(sellerId: ObjectId) {
  const now = new Date();
  const since = startOfTwelveMonthWindow(now);
  const monthStart = startOfMonth(now);

  const [
    listingRows,
    orderRows,
    monthlyRows,
    topListings,
    recentOrders,
    reviewRows,
    unreadNotifications,
  ] = await Promise.all([
    listingsCollection
      .aggregate<Record<string, number>>([
        { $match: { sellerId, isDeleted: { $ne: true } } },
        {
          $group: {
            _id: null,
            totalListings: { $sum: 1 },
            activeListings: {
              $sum: { $cond: [{ $in: ['$status', ['approved', 'active']] }, 1, 0] },
            },
            pendingListings: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
            rejectedListings: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } },
            soldListings: { $sum: { $cond: [{ $eq: ['$status', 'sold'] }, 1, 0] } },
            featuredListings: { $sum: { $cond: [{ $eq: ['$isFeatured', true] }, 1, 0] } },
            totalViews: { $sum: { $ifNull: ['$views', 0] } },
            averagePrice: { $avg: '$price' },
          },
        },
        {
          $project: {
            _id: 0,
            totalListings: 1,
            activeListings: 1,
            pendingListings: 1,
            rejectedListings: 1,
            soldListings: 1,
            featuredListings: 1,
            totalViews: 1,
            averagePrice: { $round: [{ $ifNull: ['$averagePrice', 0] }, 2] },
          },
        },
      ])
      .toArray(),
    ordersCollection
      .aggregate<Record<string, number>>([
        { $match: { sellerId } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$paymentStatus', 'paid'] },
                      { $in: ['$status', PAID_ORDER_STATUSES] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            revenue: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$paymentStatus', 'paid'] },
                      { $in: ['$status', PAID_ORDER_STATUSES] },
                    ],
                  },
                  '$amount',
                  0,
                ],
              },
            },
            revenueThisMonth: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$paymentStatus', 'paid'] },
                      { $in: ['$status', PAID_ORDER_STATUSES] },
                      { $gte: ['$paidAt', monthStart] },
                    ],
                  },
                  '$amount',
                  0,
                ],
              },
            },
            pendingShipments: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$status', 'confirmed'] }, { $eq: ['$paymentStatus', 'paid'] }] },
                  1,
                  0,
                ],
              },
            },
            shippedOrders: { $sum: { $cond: [{ $eq: ['$status', 'shipped'] }, 1, 0] } },
            deliveredOrders: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
            refundedOrders: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 1, 0] } },
            pendingOrders: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          },
        },
        {
          $project: {
            _id: 0,
            totalOrders: 1,
            paidOrders: 1,
            revenue: { $round: ['$revenue', 2] },
            revenueThisMonth: { $round: ['$revenueThisMonth', 2] },
            pendingShipments: 1,
            shippedOrders: 1,
            deliveredOrders: 1,
            refundedOrders: 1,
            pendingOrders: 1,
          },
        },
      ])
      .toArray(),
    monthlyOrderStats({ sellerId }, since),
    listingsCollection
      .aggregate<{
        id: string;
        title: string;
        image: string | null;
        price: number;
        status: string;
        condition: string;
        views: number;
        createdAt: Date;
        salesCount: number;
        revenue: number;
      }>([
        { $match: { sellerId, isDeleted: { $ne: true } } },
        { $sort: { views: -1, createdAt: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: 'orders',
            let: { listingId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$listingId', '$$listingId'] },
                  paymentStatus: 'paid',
                  status: { $in: PAID_ORDER_STATUSES },
                },
              },
              { $group: { _id: null, sales: { $sum: 1 }, revenue: { $sum: '$amount' } } },
            ],
            as: 'salesStats',
          },
        },
        {
          $project: {
            _id: 0,
            id: { $toString: '$_id' },
            title: 1,
            image: { $ifNull: [{ $arrayElemAt: ['$images', 0] }, null] },
            price: 1,
            status: 1,
            condition: 1,
            views: { $ifNull: ['$views', 0] },
            createdAt: 1,
            salesCount: { $ifNull: [{ $arrayElemAt: ['$salesStats.sales', 0] }, 0] },
            revenue: {
              $round: [{ $ifNull: [{ $arrayElemAt: ['$salesStats.revenue', 0] }, 0] }, 2],
            },
          },
        },
      ])
      .toArray(),
    ordersCollection
      .aggregate<Document>([
        { $match: { sellerId } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: 'user',
            localField: 'buyerId',
            foreignField: '_id',
            as: 'buyer',
            pipeline: [{ $project: { _id: 0, id: { $toString: '$_id' }, name: 1 } }],
          },
        },
        {
          $project: {
            _id: 0,
            id: { $toString: '$_id' },
            orderNumber: 1,
            amount: 1,
            status: 1,
            paymentStatus: 1,
            listingTitle: '$listingSnapshot.title',
            listingImage: '$listingSnapshot.image',
            buyer: { $arrayElemAt: ['$buyer', 0] },
            createdAt: 1,
          },
        },
      ])
      .toArray(),
    reviewsCollection
      .aggregate<{ averageRating: number; totalReviews: number }>([
        { $match: { sellerId } },
        { $group: { _id: null, averageRating: { $avg: '$rating' }, totalReviews: { $sum: 1 } } },
        { $project: { _id: 0, averageRating: { $round: ['$averageRating', 2] }, totalReviews: 1 } },
      ])
      .toArray(),
    notificationsCollection.countDocuments({ userId: sellerId, read: false }),
  ]);

  const months = lastTwelveMonths(now).map((bucket) => ({
    month: bucket.key,
    label: bucket.label,
    revenue: 0,
    paidOrders: 0,
    orders: 0,
  }));
  const monthMap = new Map(months.map((row) => [row.month, row]));
  for (const row of monthlyRows) {
    const entry = monthMap.get(monthlyKey(row.year, row.month));
    if (entry) {
      entry.revenue = roundMoney(row.revenue);
      entry.paidOrders = row.paidOrders;
      entry.orders = row.orders;
    }
  }

  const listingDefaults = {
    totalListings: 0,
    activeListings: 0,
    pendingListings: 0,
    rejectedListings: 0,
    soldListings: 0,
    featuredListings: 0,
    totalViews: 0,
    averagePrice: 0,
  };
  const orderDefaults = {
    totalOrders: 0,
    paidOrders: 0,
    revenue: 0,
    revenueThisMonth: 0,
    pendingShipments: 0,
    shippedOrders: 0,
    deliveredOrders: 0,
    refundedOrders: 0,
    pendingOrders: 0,
  };
  const reviewRow = reviewRows[0];

  return {
    generatedAt: new Date().toISOString(),
    listings: { ...listingDefaults, ...(listingRows[0] ?? {}) },
    orders: { ...orderDefaults, ...(orderRows[0] ?? {}) },
    reviews: {
      totalReviews: Number(reviewRow?.totalReviews) || 0,
      averageRating: Number(reviewRow?.averageRating) || 0,
    },
    unreadNotifications,
    monthlySales: months,
    topListings,
    recentOrders,
  };
}

export async function getUserOverview(userId: ObjectId) {
  const [orderRows, wishlistDoc, recentOrders, recentReviews, unreadNotifications] =
    await Promise.all([
      ordersCollection
        .aggregate<Record<string, number>>([
          { $match: { buyerId: userId } },
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              paidOrders: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ['$paymentStatus', 'paid'] },
                        { $in: ['$status', PAID_ORDER_STATUSES] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              totalSpent: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ['$paymentStatus', 'paid'] },
                        { $in: ['$status', PAID_ORDER_STATUSES] },
                      ],
                    },
                    '$amount',
                    0,
                  ],
                },
              },
              activeOrders: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $in: ['$status', ['confirmed', 'shipped']] },
                        { $eq: ['$paymentStatus', 'paid'] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              pendingOrders: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
              deliveredOrders: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
              shippedOrders: { $sum: { $cond: [{ $eq: ['$status', 'shipped'] }, 1, 0] } },
              cancelledOrders: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
              refundedOrders: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 1, 0] } },
            },
          },
          {
            $project: {
              _id: 0,
              totalOrders: 1,
              paidOrders: 1,
              totalSpent: { $round: ['$totalSpent', 2] },
              activeOrders: 1,
              pendingOrders: 1,
              deliveredOrders: 1,
              shippedOrders: 1,
              cancelledOrders: 1,
              refundedOrders: 1,
            },
          },
        ])
        .toArray(),
      usersCollection.findOne(
        { _id: userId },
        { projection: { wishlist: 1 } },
      ),
      ordersCollection
        .aggregate<Document>([
          { $match: { buyerId: userId } },
          { $sort: { createdAt: -1, _id: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: 'user',
              localField: 'sellerId',
              foreignField: '_id',
              as: 'seller',
              pipeline: [
                { $project: { _id: 0, id: { $toString: '$_id' }, name: 1, businessName: 1 } },
              ],
            },
          },
          {
            $project: {
              _id: 0,
              id: { $toString: '$_id' },
              orderNumber: 1,
              amount: 1,
              status: 1,
              paymentStatus: 1,
              listingTitle: '$listingSnapshot.title',
              listingImage: '$listingSnapshot.image',
              seller: { $arrayElemAt: ['$seller', 0] },
              createdAt: 1,
            },
          },
        ])
        .toArray(),
      reviewsCollection
        .aggregate<Document>([
          { $match: { reviewerId: userId } },
          { $sort: { createdAt: -1, _id: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: 'listings',
              localField: 'listingId',
              foreignField: '_id',
              as: 'listing',
              pipeline: [{ $project: { title: 1, images: { $slice: ['$images', 1] } } }],
            },
          },
          {
            $project: {
              _id: 0,
              id: { $toString: '$_id' },
              rating: 1,
              comment: 1,
              createdAt: 1,
              listingId: { $toString: '$listingId' },
              listingTitle: { $ifNull: [{ $arrayElemAt: ['$listing.title', 0] }, ''] },
              listingImage: {
                $ifNull: [{ $arrayElemAt: [{ $arrayElemAt: ['$listing.images', 0] }, 0] }, null],
              },
            },
          },
        ])
        .toArray(),
      notificationsCollection.countDocuments({ userId, read: false }),
    ]);

  const defaults = {
    totalOrders: 0,
    paidOrders: 0,
    totalSpent: 0,
    activeOrders: 0,
    pendingOrders: 0,
    deliveredOrders: 0,
    shippedOrders: 0,
    cancelledOrders: 0,
    refundedOrders: 0,
  };

  return {
    generatedAt: new Date().toISOString(),
    orders: { ...defaults, ...(orderRows[0] ?? {}) },
    wishlistCount: Array.isArray(wishlistDoc?.wishlist) ? wishlistDoc.wishlist.length : 0,
    unreadNotifications,
    recentOrders,
    recentReviews,
  };
}

export const dashboardService = {
  getAdminOverview,
  getSellerOverview,
  getUserOverview,
};

export default dashboardService;
