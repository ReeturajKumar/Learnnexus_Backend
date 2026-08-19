import { Response } from "express";
import OrderModel from "../models/orderModel";

export const newOrder = async (data: any, res: Response) => {
  const order = await OrderModel.create(data);

  res.status(201).json({
    success: true,
    order,
  });
};

export const getAllOrderService = async (res: Response) => {
  const order = await OrderModel.find().sort({ createdAt: -1 });
  res.status(201).json({
    success: true,
    order,
  });
};
