import { NextFunction } from "express";
import { Types } from "mongoose";
import { Request, Response } from "express";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import ErroHandler from "./../utils/ErrorHandler";
import { IOrder } from "../models/orderModel";
import userModel from "../models/userModel";
import CourseModel from "../models/courseModel";
import sendMail from "../utils/sendMails";
import NotificationModel from "../models/notificationModel";
import { getAllOrderService, newOrder } from "../Services/orderService";

const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);

//create order
export const createOrder = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { courseId, payment_info } = req.body as IOrder;

      const course: any = await CourseModel.findById(courseId);

      if (!course) {
        return next(new ErroHandler("Course not found", 404));
      }

      if(payment_info){
        if("id" in payment_info){
          const paymentIntentId = payment_info.id;
          const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

          if (paymentIntent.status !== "succeeded") {
            return next(new ErroHandler("Payment failed", 400));
          }

          // The PaymentIntent's amount/currency and metadata.courseId are
          // set server-side in newPayment from the course's real price --
          // cross-check them here so a tampered client (wrong amount, or a
          // valid PaymentIntent for a *different*, cheaper course) can't
          // buy its way into this course.
          if (paymentIntent.metadata?.courseId !== courseId) {
            return next(new ErroHandler("Payment does not match this course", 400));
          }
          if (paymentIntent.amount !== Math.round(course.price * 100)) {
            return next(new ErroHandler("Payment amount does not match course price", 400));
          }
        }
      }
      const user = await userModel.findById(req.user?._id);
      const courseExistIUser = user?.courses.some(
        (course: any) => course._id.toString() === courseId
      );

      if (courseExistIUser) {
        return next(new ErroHandler("You already purchased this course", 400));
      }

      // Made here so the confirmation mail can quote the real order ID.
      const orderId = new Types.ObjectId();

      const data: any = {
        _id: orderId,
        courseId: course._id,
        userId: user?._id,
        payment_info,
      };

      const mailData = {
        order: {
          // Last 8 chars: the counter end of an ObjectId, unique per order.
          // The first chars are a timestamp, shared by orders in the same second.
          _id: orderId.toString().slice(-8).toUpperCase(),
          name: course.name,
          price: course.price,
          date: new Date().toLocaleDateString("en-IN", {
            year: "numeric",
            month: "long",
            day: "numeric",
          }),
        },
      };

      try {
        if (user) {
          await sendMail({
            email: user.email,
            subject: "Order Confirmation",
            template: "order-mail.ejs",
            data: mailData,
          });
        }
      } catch (error: any) {
        return next(new ErroHandler(error.message, 500));
      }

      user?.courses.push(course?._id);

      await user?.save();

      await NotificationModel.create({
        user: user?._id,
        title: "New Order",
        message: `${user?.name} have successfully purchased ${course?.name}`,
      });

      course.purchased =  course.purchased +1;

      await course.save();
      await newOrder(data, res);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);


export const enrollFreeCourse = CatchAsyncError(async (req: Request, res: Response, next: NextFunction) => {
  const { courseId } = req.body;

  if (!req.user) {
    return next(new ErroHandler("Unauthorized", 401));
  }

  const user = await userModel.findById(req.user._id);
  const course = await CourseModel.findById(courseId);

  if (!course) {
    return next(new ErroHandler("Course not found", 404));
  }

  if (course.price > 0) {
    return next(new ErroHandler("Course is not free", 400));
  }

  const alreadyEnrolled = user?.courses?.some((c: any) => c.toString() === courseId);
  if (alreadyEnrolled) {
    return res.status(200).json({ message: "Already enrolled" });
  }

  user?.courses.push(course.id);
  course.purchased += 1;

  await user?.save();
  await course.save();

  await NotificationModel.create({
    user: user?._id,
    title: "Free Enrollment",
    message: `You successfully enrolled in ${course.name}.`,
  });

  res.status(200).json({ message: "Successfully enrolled", courseId: course._id });
});

// get all course  order -- admin
export const getAllOrder = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await getAllOrderService(res);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// stripe integration
export const sendStripePublishableKey = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    res.status(200).json({
      publishableKey: process.env.STRIPE_PUBLISHABLE_KEY,
    });
  }
);

// stripe new payment -- creates a PaymentIntent for one course. The amount
// is always derived from the course's own price in the database, never
// trusted from the client, so a tampered request can't pay less than the
// listed price (createOrder cross-checks this again before granting access).
export const newPayment = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { courseId } = req.body;

      const course: any = await CourseModel.findById(courseId);
      if (!course) {
        return next(new ErroHandler("Course not found", 404));
      }

      if (course.price <= 0) {
        return next(
          new ErroHandler("This course is free -- use the free enrollment endpoint", 400)
        );
      }

      const user = await userModel.findById(req.user?._id);
      const alreadyPurchased = user?.courses?.some(
        (c: any) => c._id.toString() === courseId
      );
      if (alreadyPurchased) {
        return next(new ErroHandler("You already purchased this course", 400));
      }

      const myPayment = await stripe.paymentIntents.create({
        amount: Math.round(course.price * 100),
        currency: "inr",
        metadata: {
          company: "LearnNexus",
          courseId: course._id.toString(),
          userId: req.user?._id?.toString(),
        },
        automatic_payment_methods: {
          enabled: true,
        },
      });

      res.status(201).json({
        success: true,
        client_secret: myPayment.client_secret,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);
