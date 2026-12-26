import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config/env.ts';
import { ApiError } from './http.ts';

fs.mkdirSync(config.uploadDir, { recursive: true });

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const DOCUMENT_TYPES = new Set([...IMAGE_TYPES, 'application/pdf']);

function storage() {
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10) || '.bin';
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  });
}

export const uploadSingleImage = multer({
  storage: storage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) cb(null, true);
    else cb(new ApiError(400, 'Only JPEG, PNG, WEBP, or GIF images are allowed.', 'INVALID_FILE'));
  },
}).single('profileImage');

export const uploadListingImages = multer({
  storage: storage(),
  limits: { fileSize: config.maxUploadBytes, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) cb(null, true);
    else cb(new ApiError(400, 'Only JPEG, PNG, WEBP, or GIF images are allowed.', 'INVALID_FILE'));
  },
}).array('images', 5);

export const uploadDocument = multer({
  storage: storage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (DOCUMENT_TYPES.has(file.mimetype)) cb(null, true);
    else cb(new ApiError(400, 'Only image or PDF documents are allowed.', 'INVALID_FILE'));
  },
}).single('nidOrDocument');

export function uploadedFileUrl(file: Express.Multer.File): string {
  return `/uploads/${file.filename}`;
}

export function filesToUrls(files: Express.Multer.File[] | undefined): string[] {
  return (files ?? []).map((file) => uploadedFileUrl(file));
}

export function isSafeImageUrl(value: string): boolean {
  if (value.startsWith('/uploads/')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
