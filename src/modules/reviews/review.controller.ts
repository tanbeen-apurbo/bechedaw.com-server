import type { Request, Response } from 'express';
import { pickString, sendSuccess } from '../../utils/http.ts';
import { reviewService } from './review.service.ts';

const create = async (req: Request, res: Response) => {
  const review = await reviewService.createReview(
    req.user!,
    (req.body ?? {}) as Record<string, unknown>,
  );
  sendSuccess(res, review, 201);
};

const listByListing = async (req: Request, res: Response) => {
  const data = await reviewService.listListingReviews(
    String(req.params.listingId),
    req.query as Record<string, unknown>,
  );
  sendSuccess(res, data.items, 200, data.pagination);
};

const listBySeller = async (req: Request, res: Response) => {
  const data = await reviewService.listSellerReviews(
    String(req.params.sellerId),
    req.query as Record<string, unknown>,
  );
  sendSuccess(res, data.items, 200, data.pagination);
};

const listingSummary = async (req: Request, res: Response) => {
  const data = await reviewService.getListingRatingSummary(String(req.params.listingId));
  sendSuccess(res, data);
};

const sellerSummary = async (req: Request, res: Response) => {
  const data = await reviewService.getSellerRatingSummary(String(req.params.sellerId));
  sendSuccess(res, data);
};

const mine = async (req: Request, res: Response) => {
  const data = await reviewService.listMyReviews(req.user!, req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const testimonials = async (req: Request, res: Response) => {
  const items = await reviewService.listTestimonials(req.query.limit);
  sendSuccess(res, items);
};

const adminList = async (req: Request, res: Response) => {
  const data = await reviewService.listAdminReviews(req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const remove = async (req: Request, res: Response) => {
  const data = await reviewService.deleteReviewAdmin(pickString(req.params.id));
  sendSuccess(res, data);
};

export const reviewController = {
  create,
  listByListing,
  listBySeller,
  listingSummary,
  sellerSummary,
  mine,
  testimonials,
  adminList,
  remove,
};

export default reviewController;
