import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/http.ts';
import { aiService } from './ai.service.ts';

const assistant = async (req: Request, res: Response) => {
  const data = await aiService.askAssistant((req.body ?? {}) as Record<string, unknown>);
  sendSuccess(res, data);
};

export const aiController = { assistant };
export default aiController;
