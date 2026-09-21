import { Request, Response, NextFunction } from "express";
import ErroHandler from "../utils/ErrorHandler";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import { generateAnalyticsDataByRange, AnalyticsRange } from "../utils/analyticsGenrator";
import userModel from "../models/userModel";
import CourseModel from "../models/courseModel";
import OrderModel from "../models/orderModel";

// user data analytics -- admin
export const userDataAnalytics = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const range = (req.query.range as AnalyticsRange) || "last_year";
      const users = await generateAnalyticsDataByRange(userModel, range);

      res.status(200).json({
        success: true,
        users,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
);


// course data analytics -- admin
export const CourseDataAnalytics = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const range = (req.query.range as AnalyticsRange) || "last_year";
      const courses = await generateAnalyticsDataByRange(CourseModel, range);

      res.status(201).json({
        success: true,
        courses,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
);

// order data analytics -- admin
export const orderDataAnalytics = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const range = (req.query.range as AnalyticsRange) || "last_year";
      const orders = await generateAnalyticsDataByRange(OrderModel, range);

      res.status(200).json({
        success: true,
        orders,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
);
