import type { Request, Response } from 'express';
import { ApiError, pickString, sendSuccess } from '../../utils/http.ts';
import { listingService, type ListingQuery } from './listing.service.ts';

const list = async (req: Request, res: Response) => {
  const data = await listingService.searchListings(req.query as ListingQuery);
  sendSuccess(res, data.items, 200, data.pagination);
};

const featured = async (req: Request, res: Response) => {
  const limit = Number(req.query.limit ?? 8);
  const items = await listingService.getFeaturedListings(Number.isFinite(limit) ? limit : 8);
  sendSuccess(res, items);
};

const getOne = async (req: Request, res: Response) => {
  const listing = await listingService.getListingById(String(req.params.id), req.user);
  sendSuccess(res, listing);
};

const create = async (req: Request, res: Response) => {
  const files = Array.isArray(req.files) ? req.files : [];
  const listing = await listingService.createListing(
    req.user!,
    (req.body ?? {}) as Record<string, unknown>,
    req.files ? files : undefined,
  );
  sendSuccess(res, listing, 201);
};

const update = async (req: Request, res: Response) => {
  const files = Array.isArray(req.files) ? req.files : [];
  const listing = await listingService.updateListing(
    req.user!,
    String(req.params.id),
    (req.body ?? {}) as Record<string, unknown>,
    req.files ? files : undefined,
  );
  sendSuccess(res, listing);
};

const remove = async (req: Request, res: Response) => {
  const asAdmin = req.user!.role === 'admin';
  const result = await listingService.deleteListing(req.user!, String(req.params.id), asAdmin);
  sendSuccess(res, result);
};

const listMine = async (req: Request, res: Response) => {
  const data = await listingService.listSellerListings(req.user!._id, req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const listAdmin = async (req: Request, res: Response) => {
  const data = await listingService.listAdminListings(req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const adminAction = async (req: Request, res: Response) => {
  const action = pickString(req.params.action);
  const id = String(req.params.id);
  if (action === 'approve') {
    sendSuccess(res, await listingService.approveListing(id));
    return;
  }
  if (action === 'reject') {
    sendSuccess(res, await listingService.rejectListing(id, req.body?.reason));
    return;
  }
  if (action === 'feature') {
    sendSuccess(res, await listingService.setListingFeatured(id, true));
    return;
  }
  if (action === 'unfeature') {
    sendSuccess(res, await listingService.setListingFeatured(id, false));
    return;
  }
  if (action === 'remove') {
    sendSuccess(res, await listingService.removeListingByAdmin(id));
    return;
  }
  throw new ApiError(404, 'Unknown listing action.', 'NOT_FOUND');
};

export const listingController = {
  list,
  featured,
  getOne,
  create,
  update,
  remove,
  listMine,
  listAdmin,
  adminAction,
};

export default listingController;
