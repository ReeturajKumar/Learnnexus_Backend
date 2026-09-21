import { Request, Response, NextFunction } from "express";
import ErroHandler from "../utils/ErrorHandler";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import CategoryModel from "../models/categoryModel";

// get all categories -- public, newest first
export const getCategories = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categories = await CategoryModel.find().sort({ createdAt: -1 });
      res.status(200).json({
        success: true,
        categories,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// create category -- admin
export const createCategory = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const title = req.body?.title?.trim();
      if (!title) {
        return next(new ErroHandler("Category title cannot be empty", 400));
      }

      const existing = await CategoryModel.findOne({ title: new RegExp(`^${title}$`, "i") });
      if (existing) {
        return next(new ErroHandler("This category already exists", 400));
      }

      const category = await CategoryModel.create({ title });
      res.status(201).json({
        success: true,
        category,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// update category -- admin
export const updateCategory = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const title = req.body?.title?.trim();
      if (!title) {
        return next(new ErroHandler("Category title cannot be empty", 400));
      }

      const existing = await CategoryModel.findOne({
        _id: { $ne: id },
        title: new RegExp(`^${title}$`, "i"),
      });
      if (existing) {
        return next(new ErroHandler("This category already exists", 400));
      }

      const category = await CategoryModel.findByIdAndUpdate(id, { title }, { new: true });
      if (!category) {
        return next(new ErroHandler("Category not found", 404));
      }

      res.status(200).json({
        success: true,
        category,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// delete category -- admin
export const deleteCategory = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const category = await CategoryModel.findById(id);
      if (!category) {
        return next(new ErroHandler("Category not found", 404));
      }

      await category.deleteOne();

      res.status(200).json({
        success: true,
        message: "Category deleted successfully",
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);
