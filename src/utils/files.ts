import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { config } from '../config/env.ts';
import { ApiError } from './http.ts';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const DOCUMENT_TYPES = new Set([...IMAGE_TYPES, 'application/pdf']);

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
};

// Files are kept in memory so they can be streamed to ImgBB (serverless-safe,
// no writable filesystem required). Local disk is used only as a dev fallback.
const memoryStorage = multer.memoryStorage();

export const uploadSingleImage = multer({
  storage: memoryStorage,
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) cb(null, true);
    else cb(new ApiError(400, 'Only JPEG, PNG, WEBP, or GIF images are allowed.', 'INVALID_FILE'));
  },
}).single('profileImage');

export const uploadListingImages = multer({
  storage: memoryStorage,
  limits: { fileSize: config.maxUploadBytes, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.has(file.mimetype)) cb(null, true);
    else cb(new ApiError(400, 'Only JPEG, PNG, WEBP, or GIF images are allowed.', 'INVALID_FILE'));
  },
}).array('images', 5);

export const uploadDocument = multer({
  storage: memoryStorage,
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (DOCUMENT_TYPES.has(file.mimetype)) cb(null, true);
    else cb(new ApiError(400, 'Only image or PDF documents are allowed.', 'INVALID_FILE'));
  },
}).single('nidOrDocument');

interface ImgbbResponse {
  success?: boolean;
  data?: {
    url?: string;
    display_url?: string;
  };
  error?: {
    code?: number;
    message?: string;
  };
}

async function uploadToImgbb(file: Express.Multer.File): Promise<string> {
  const form = new FormData();
  form.append('key', config.imgbbApiKey);
  const extension = MIME_EXTENSIONS[file.mimetype] ?? '.jpg';
  const filename = file.originalname?.trim() || `bechedaw-${Date.now()}${extension}`;
  form.append('image', new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), filename);
  form.append('name', `bechedaw-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);

  let response: Response;
  try {
    response = await fetch(config.imgbbUploadUrl, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ApiError(502, 'Image hosting service is unreachable. Please try again.', 'IMAGE_UPLOAD_FAILED');
  }

  let payload: ImgbbResponse | null = null;
  try {
    payload = (await response.json()) as ImgbbResponse;
  } catch {
    payload = null;
  }

  const url = payload?.data?.url || payload?.data?.display_url;
  if (!response.ok || !payload?.success || typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    const detail = payload?.error?.message;
    console.error('[imgbb] upload failed:', response.status, payload?.error?.code ?? '', detail ?? 'unknown error');
    const message =
      payload?.error?.code === 103
        ? 'Image hosting rejected the upload. The ImgBB account/API key may need activation, or the request was blocked.'
        : detail
          ? `Image upload failed: ${detail}`
          : 'Image upload failed. Please try again.';
    throw new ApiError(502, message, 'IMAGE_UPLOAD_FAILED');
  }
  return url;
}

async function saveLocally(file: Express.Multer.File): Promise<string> {
  if (config.nodeEnv === 'production') {
    throw new ApiError(
      503,
      'Image hosting is not configured. Please set IMGBB_API_KEY on the server.',
      'UPLOAD_NOT_CONFIGURED',
    );
  }
  await fs.mkdir(config.uploadDir, { recursive: true });
  const extension =
    path.extname(file.originalname || '').toLowerCase().slice(0, 10) ||
    MIME_EXTENSIONS[file.mimetype] ||
    '.bin';
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${extension}`;
  await fs.writeFile(path.join(config.uploadDir, filename), file.buffer);
  return `/uploads/${filename}`;
}

/**
 * Uploads an image buffer to ImgBB and returns the public CDN URL.
 * Falls back to local `/uploads/*` storage during local development when
 * IMGBB_API_KEY is not configured. PDFs cannot be hosted by ImgBB.
 */
export async function uploadedFileUrl(file: Express.Multer.File): Promise<string> {
  const isImage = IMAGE_TYPES.has(file.mimetype);
  if (isImage && config.imgbbApiKey) {
    return uploadToImgbb(file);
  }
  if (!isImage && config.imgbbApiKey) {
    throw new ApiError(
      400,
      'Please upload an image file (JPG, PNG, WebP or GIF). PDF documents cannot be hosted.',
      'UNSUPPORTED_DOCUMENT',
    );
  }
  return saveLocally(file);
}

export async function filesToUrls(files: Express.Multer.File[] | undefined): Promise<string[]> {
  const list = files ?? [];
  return Promise.all(list.map((file) => uploadedFileUrl(file)));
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
