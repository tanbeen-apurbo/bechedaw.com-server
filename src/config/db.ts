import {
  MongoClient,
  type ClientSession,
  type Db,
  type MongoClientOptions,
} from 'mongodb';
import { config } from './env.ts';

const options: MongoClientOptions = {
  maxPoolSize: 15,
  serverSelectionTimeoutMS: 12_000,
};

export const mongoClient = new MongoClient(config.mongoUri || 'mongodb://127.0.0.1:27017', options);
export const db: Db = mongoClient.db(config.mongoDb);

let connectPromise: Promise<MongoClient> | null = null;
let isConnected = false;

export async function connectToMongoDB(): Promise<MongoClient> {
  if (isConnected) return mongoClient;
  if (!connectPromise) {
    connectPromise = (async () => {
      await mongoClient.connect();
      await db.command({ ping: 1 });
      isConnected = true;
      return mongoClient;
    })().catch((error) => {
      connectPromise = null;
      throw error;
    });
  }
  return connectPromise;
}

export function isMongoConnected(): boolean {
  return isConnected;
}

export async function disconnectFromMongoDB(): Promise<void> {
  if (!isConnected) return;
  await mongoClient.close();
  isConnected = false;
  connectPromise = null;
}

export type DbSession = ClientSession | undefined;

/**
 * Runs a multi-document transaction on replica sets. When the deployment does
 * not support transactions, the callback still runs with safe conditional
 * updates and idempotent service checks (session is undefined).
 */
export async function withTransaction<T>(
  work: (session: DbSession) => Promise<T>,
): Promise<T> {
  const session = mongoClient.startSession();
  try {
    let result: T | undefined;
    try {
      await session.withTransaction(
        async () => {
          result = await work(session);
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        },
      );
      return result as T;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as { code?: number })?.code;
      const unsupported =
        code === 20 ||
        /Transaction numbers are only allowed|transactions are not supported|not a replica set/i.test(message);
      if (unsupported) {
        return await work(undefined);
      }
      throw error;
    }
  } finally {
    await session.endSession();
  }
}

export function sessionOption(session: DbSession): { session?: ClientSession } {
  return session ? { session } : {};
}
