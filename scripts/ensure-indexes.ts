import type { IndexDescription } from 'mongodb';
import { connectToMongoDB, db, disconnectFromMongoDB } from '../src/config/db.ts';

interface IndexPlan {
  collection: string;
  indexes: IndexDescription[];
}

const plans: IndexPlan[] = [
  {
    collection: 'user',
    indexes: [
      { key: { email: 1 }, name: 'email_unique', unique: true },
      { key: { role: 1, sellerStatus: 1 }, name: 'role_seller_status' },
      { key: { createdAt: -1 }, name: 'created_at_desc' },
    ],
  },
  {
    collection: 'categories',
    indexes: [
      { key: { slug: 1 }, name: 'slug_unique', unique: true },
      { key: { name: 1 }, name: 'name_unique', unique: true },
      { key: { isActive: 1 }, name: 'is_active' },
    ],
  },
  {
    collection: 'listings',
    indexes: [
      { key: { status: 1, createdAt: -1 }, name: 'status_created_at' },
      { key: { categoryId: 1, status: 1 }, name: 'category_status' },
      { key: { sellerId: 1, status: 1 }, name: 'seller_status' },
      { key: { price: 1 }, name: 'price_asc' },
      { key: { isFeatured: 1, status: 1 }, name: 'featured_status' },
      { key: { seedKey: 1 }, name: 'seed_key_sparse', sparse: true },
    ],
  },
  {
    collection: 'orders',
    indexes: [
      { key: { orderNumber: 1 }, name: 'order_number_unique', unique: true },
      { key: { buyerId: 1, createdAt: -1 }, name: 'buyer_created_at' },
      { key: { sellerId: 1, createdAt: -1 }, name: 'seller_created_at' },
      { key: { listingId: 1, status: 1 }, name: 'listing_status' },
      { key: { status: 1, paymentStatus: 1 }, name: 'status_payment_status' },
      {
        key: { stripeSessionId: 1 },
        name: 'stripe_session_id',
        partialFilterExpression: { stripeSessionId: { $type: 'string' } },
      },
      {
        key: { paidAt: -1 },
        name: 'paid_at',
        partialFilterExpression: { paidAt: { $type: 'date' } },
      },
    ],
  },
  {
    collection: 'payments',
    indexes: [
      { key: { transactionId: 1 }, name: 'transaction_id_unique', unique: true },
      {
        key: { stripeSessionId: 1 },
        name: 'stripe_session_id_unique',
        unique: true,
        partialFilterExpression: { stripeSessionId: { $type: 'string' } },
      },
      {
        key: { stripePaymentIntentId: 1 },
        name: 'stripe_payment_intent_id_unique',
        unique: true,
        partialFilterExpression: { stripePaymentIntentId: { $type: 'string' } },
      },
      { key: { orderId: 1, createdAt: -1 }, name: 'order_created_at' },
      { key: { status: 1, createdAt: -1 }, name: 'status_created_at' },
    ],
  },
  {
    collection: 'reviews',
    indexes: [
      { key: { orderId: 1 }, name: 'order_unique', unique: true },
      { key: { listingId: 1, createdAt: -1 }, name: 'listing_created_at' },
      { key: { sellerId: 1, createdAt: -1 }, name: 'seller_created_at' },
      { key: { reviewerId: 1, createdAt: -1 }, name: 'reviewer_created_at' },
      { key: { rating: -1, createdAt: -1 }, name: 'rating_created_at' },
    ],
  },
  {
    collection: 'notifications',
    indexes: [
      { key: { userId: 1, read: 1, createdAt: -1 }, name: 'user_read_created_at' },
      {
        key: { createdAt: 1 },
        name: 'created_at_ttl',
        expireAfterSeconds: 60 * 60 * 24 * 180,
      },
    ],
  },
  {
    collection: 'sellerApplications',
    indexes: [
      { key: { userId: 1, createdAt: -1 }, name: 'user_created_at' },
      {
        key: { userId: 1 },
        name: 'one_pending_application_per_user',
        unique: true,
        partialFilterExpression: { status: 'pending' },
      },
      { key: { status: 1, createdAt: -1 }, name: 'status_created_at' },
    ],
  },
  {
    collection: 'newsletterSubscribers',
    indexes: [{ key: { email: 1 }, name: 'email_unique', unique: true }],
  },
];

function keyPattern(key: IndexDescription['key']): string {
  return JSON.stringify(Object.entries(key).sort(([a], [b]) => a.localeCompare(b)));
}

async function ensureCollectionIndexes(plan: IndexPlan) {
  const collection = db.collection(plan.collection);
  let existingKeys = new Set<string>();
  try {
    const existing = await collection.listIndexes().toArray();
    existingKeys = new Set(existing.map((index) => keyPattern(index.key as Record<string, 1 | -1>)));
  } catch {
    // Collection does not exist yet; createIndexes will create it.
    await db.createCollection(plan.collection).catch(() => undefined);
  }

  let created = 0;
  for (const index of plan.indexes) {
    if (existingKeys.has(keyPattern(index.key))) {
      console.log(`  = ${plan.collection}.${String(index.name)} (already present)`);
      continue;
    }
    await collection.createIndexes([index]);
    created += 1;
    console.log(`  + ${plan.collection}.${String(index.name)}`);
  }
  return created;
}

async function main() {
  await connectToMongoDB();
  console.log(`Ensuring Bechedaw indexes on database "${db.databaseName}"...`);
  let total = 0;
  for (const plan of plans) {
    total += await ensureCollectionIndexes(plan);
  }
  console.log(`Index check complete. ${total} new index(es) created.`);
}

main()
  .catch((error: unknown) => {
    console.error('Index creation failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectFromMongoDB();
  });
