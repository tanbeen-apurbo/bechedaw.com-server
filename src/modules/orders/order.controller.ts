import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/http.ts';
import { orderService } from './order.service.ts';

const checkout = async (req: Request, res: Response) => {
  const data = await orderService.createOrderCheckout(req.user!, (req.body ?? {}) as Record<string, unknown>);
  sendSuccess(res, data, 201);
};

const pay = async (req: Request, res: Response) => {
  const data = await orderService.payExistingOrder(req.user!, String(req.params.id));
  sendSuccess(res, data);
};

const myOrders = async (req: Request, res: Response) => {
  const data = await orderService.listMyOrders(req.user!, req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const sales = async (req: Request, res: Response) => {
  const data = await orderService.listSellerSales(req.user!, req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const adminOrders = async (req: Request, res: Response) => {
  const data = await orderService.listAdminOrders(req.query as Record<string, unknown>);
  sendSuccess(res, data.items, 200, data.pagination);
};

const details = async (req: Request, res: Response) => {
  const data = await orderService.getOrderDetails(req.user!, String(req.params.id));
  sendSuccess(res, data);
};

const ship = async (req: Request, res: Response) => {
  sendSuccess(res, await orderService.shipOrder(req.user!, String(req.params.id)));
};

const deliver = async (req: Request, res: Response) => {
  sendSuccess(res, await orderService.deliverOrder(req.user!, String(req.params.id)));
};

const cancel = async (req: Request, res: Response) => {
  sendSuccess(res, await orderService.cancelOrder(req.user!, String(req.params.id)));
};

const refund = async (req: Request, res: Response) => {
  sendSuccess(res, await orderService.refundOrder(req.user!, String(req.params.id), req.body?.reason));
};

export const orderController = {
  checkout,
  pay,
  myOrders,
  sales,
  adminOrders,
  details,
  ship,
  deliver,
  cancel,
  refund,
};

export default orderController;
