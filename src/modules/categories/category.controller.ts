import type { Request, Response } from 'express';
import { pickString, sendSuccess } from '../../utils/http.ts';
import { categoryService } from './category.service.ts';

const list = async (req: Request, res: Response) => {
  const includeInactive = req.query.includeInactive === 'true' && req.user?.role === 'admin';
  const categories = await categoryService.listCategories(includeInactive);
  sendSuccess(res, categories);
};

const popular = async (req: Request, res: Response) => {
  const limit = Number(req.query.limit ?? 8);
  const categories = await categoryService.popularCategories(Number.isFinite(limit) ? limit : 8);
  sendSuccess(res, categories);
};

const getOne = async (req: Request, res: Response) => {
  const category = await categoryService.getCategory(String(req.params.id), req.user?.role === 'admin');
  sendSuccess(res, category);
};

const create = async (req: Request, res: Response) => {
  const category = await categoryService.createCategory(req.body ?? {});
  sendSuccess(res, category, 201);
};

const update = async (req: Request, res: Response) => {
  const category = await categoryService.updateCategory(String(req.params.id), req.body ?? {});
  sendSuccess(res, category);
};

const remove = async (req: Request, res: Response) => {
  const reassignTo = pickString(req.body?.reassignTo ?? req.query.reassignTo);
  const result = await categoryService.deleteCategory(String(req.params.id), reassignTo || undefined);
  sendSuccess(res, result);
};

export const categoryController = { list, popular, getOne, create, update, remove };
export default categoryController;
