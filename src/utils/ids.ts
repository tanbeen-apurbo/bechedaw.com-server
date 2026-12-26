import { ObjectId } from 'mongodb';
import { ApiError } from './http.ts';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export function isObjectIdString(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

export function toObjectId(value: unknown): ObjectId | null {
  return isObjectIdString(value) ? new ObjectId(value) : null;
}

export function requireObjectId(value: unknown, label = 'id'): ObjectId {
  const id = toObjectId(value);
  if (!id) throw new ApiError(400, `Invalid ${label}.`, 'INVALID_ID');
  return id;
}

export function idString(value: unknown): string {
  if (value instanceof ObjectId) return value.toHexString();
  if (typeof value === 'string') return value;
  return '';
}

export function optionalObjectId(value: unknown): ObjectId | null {
  return toObjectId(value);
}
