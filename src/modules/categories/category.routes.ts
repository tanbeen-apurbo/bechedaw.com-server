import { Router } from 'express';
import { authenticate, optionalAuth, requireAdmin } from '../../middleware/auth.ts';
import categoryController from './category.controller.ts';

export const categoryRouter = Router();

categoryRouter.get('/', optionalAuth, categoryController.list);
categoryRouter.get('/popular', categoryController.popular);
categoryRouter.get('/:id', optionalAuth, categoryController.getOne);
categoryRouter.post('/', authenticate, requireAdmin, categoryController.create);
categoryRouter.patch('/:id', authenticate, requireAdmin, categoryController.update);
categoryRouter.delete('/:id', authenticate, requireAdmin, categoryController.remove);

export default categoryRouter;
