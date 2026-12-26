import { Router } from 'express';
import { authenticate } from '../../middleware/auth.ts';
import wishlistController from './wishlist.controller.ts';

export const wishlistRouter = Router();

wishlistRouter.get('/', authenticate, wishlistController.list);
wishlistRouter.post('/:listingId', authenticate, wishlistController.add);
wishlistRouter.delete('/:listingId', authenticate, wishlistController.remove);

export default wishlistRouter;
