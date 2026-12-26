import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/http.ts';
import { wishlistService } from './wishlist.service.ts';

const list = async (req: Request, res: Response) => {
  const data = await wishlistService.getWishlist(req.user!._id);
  sendSuccess(res, data);
};

const add = async (req: Request, res: Response) => {
  const data = await wishlistService.addToWishlist(req.user!, req.params.listingId);
  sendSuccess(res, data, 201);
};

const remove = async (req: Request, res: Response) => {
  const data = await wishlistService.removeFromWishlist(req.user!, req.params.listingId);
  sendSuccess(res, data);
};

export const wishlistController = { list, add, remove };
export default wishlistController;
