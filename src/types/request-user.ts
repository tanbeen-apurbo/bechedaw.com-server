import type { ObjectId } from 'mongodb';
import type { PublicUser } from '../modules/users/user.model.ts';

export type RequestUser = PublicUser & { _id: ObjectId };
