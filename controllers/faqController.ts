import { Request, Response, NextFunction } from "express";
import ErroHandler from "../utils/ErrorHandler";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import FaqModel from "../models/faqModel";

// get all FAQs -- public, newest first
export const getFaqs = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const faqs = await FaqModel.find().sort({ createdAt: -1 });
      res.status(200).json({
        success: true,
        faqs,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// create FAQ -- admin
export const createFaq = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const question = req.body?.question?.trim();
      const answer = req.body?.answer?.trim();
      if (!question || !answer) {
        return next(new ErroHandler("Question and answer cannot be empty", 400));
      }

      const faq = await FaqModel.create({ question, answer });
      res.status(201).json({
        success: true,
        faq,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// update FAQ -- admin
export const updateFaq = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const question = req.body?.question?.trim();
      const answer = req.body?.answer?.trim();
      if (!question || !answer) {
        return next(new ErroHandler("Question and answer cannot be empty", 400));
      }

      const faq = await FaqModel.findByIdAndUpdate(id, { question, answer }, { new: true });
      if (!faq) {
        return next(new ErroHandler("FAQ not found", 404));
      }

      res.status(200).json({
        success: true,
        faq,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// delete FAQ -- admin
export const deleteFaq = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const faq = await FaqModel.findById(id);
      if (!faq) {
        return next(new ErroHandler("FAQ not found", 404));
      }

      await faq.deleteOne();

      res.status(200).json({
        success: true,
        message: "FAQ deleted successfully",
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);
