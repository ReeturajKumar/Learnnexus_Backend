import { Request, Response, NextFunction } from "express";
import ErroHandler from "../utils/ErrorHandler";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import PlatformReviewModel, {
  PLATFORM_REVIEW_COMMENT_MAX,
  PLATFORM_REVIEW_MAX_RATING,
  PLATFORM_REVIEW_MIN_RATING,
} from "../models/platformReviewModel";
import NotificationModel from "../models/notificationModel";

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;

interface IPlatformReviewBody {
  rating: number;
  comment?: string;
}

// Shared validation for create/update -- returns the cleaned values or an
// error message describing what was wrong.
const parseReviewBody = (body: IPlatformReviewBody) => {
  const rating = Number(body?.rating);

  if (!Number.isInteger(rating)) {
    return { error: "Rating must be a whole number between 1 and 5" };
  }

  if (rating < PLATFORM_REVIEW_MIN_RATING || rating > PLATFORM_REVIEW_MAX_RATING) {
    return {
      error: `Rating must be between ${PLATFORM_REVIEW_MIN_RATING} and ${PLATFORM_REVIEW_MAX_RATING}`,
    };
  }

  const comment = typeof body?.comment === "string" ? body.comment.trim() : "";

  if (comment.length > PLATFORM_REVIEW_COMMENT_MAX) {
    return {
      error: `Comment cannot exceed ${PLATFORM_REVIEW_COMMENT_MAX} characters`,
    };
  }

  return { rating, comment };
};

// get all platform reviews -- public, newest first, paginated.
// Also returns a summary (average + how many reviews gave each star) so a
// landing page can render the whole ratings block from one request.
export const getPlatformReviews = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, Number(req.query.limit) || DEFAULT_PAGE_SIZE)
      );

      const [reviews, total, breakdown] = await Promise.all([
        PlatformReviewModel.find()
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .select("name avatar role rating comment createdAt updatedAt"),
        PlatformReviewModel.countDocuments(),
        PlatformReviewModel.aggregate<{ _id: number; count: number }>([
          { $group: { _id: "$rating", count: { $sum: 1 } } },
        ]),
      ]);

      // Always report all five buckets, zero-filled, so the client never
      // has to guess at a missing star.
      const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let ratingSum = 0;
      breakdown.forEach(({ _id, count }) => {
        distribution[_id] = count;
        ratingSum += _id * count;
      });

      res.status(200).json({
        success: true,
        reviews,
        summary: {
          total,
          // Rounded to one decimal -- what the UI displays ("4.6").
          averageRating: total ? Math.round((ratingSum / total) * 10) / 10 : 0,
          distribution,
        },
        pagination: {
          page,
          limit,
          totalPages: Math.ceil(total / limit),
          hasMore: page * limit < total,
        },
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// get the logged-in user's own review -- so the UI can prefill the form
// (or show "edit your review" instead of "write a review").
export const getMyPlatformReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const review = await PlatformReviewModel.findOne({ user: req.user?._id });

      res.status(200).json({
        success: true,
        review: review || null,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// create a platform review -- authenticated users only.
// One review per user: a repeat submission is rejected, pointing the
// caller at the update route.
export const createPlatformReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rating, comment, error } = parseReviewBody(req.body);
      if (error) {
        return next(new ErroHandler(error, 400));
      }

      const alreadyReviewed = await PlatformReviewModel.findOne({
        user: req.user?._id,
      });
      if (alreadyReviewed) {
        return next(
          new ErroHandler(
            "You have already reviewed this platform. Update your existing review instead",
            400
          )
        );
      }

      const review = await PlatformReviewModel.create({
        user: req.user?._id,
        name: req.user?.name,
        avatar: req.user?.avatar?.url || "",
        role: req.user?.role,
        rating,
        comment,
      });

      await NotificationModel.create({
        user: req.user?._id,
        title: "New Platform Review",
        message: `${req.user?.name} rated the platform ${rating} out of 5`,
      });

      res.status(201).json({
        success: true,
        message: "Review added successfully",
        review,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// update your own platform review -- authenticated users only.
export const updateMyPlatformReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rating, comment, error } = parseReviewBody(req.body);
      if (error) {
        return next(new ErroHandler(error, 400));
      }

      const review = await PlatformReviewModel.findOne({ user: req.user?._id });
      if (!review) {
        return next(new ErroHandler("You have not reviewed this platform yet", 404));
      }

      review.rating = rating as number;
      review.comment = comment as string;
      // Refresh the display snapshot in case the profile changed since.
      review.name = req.user?.name as string;
      review.avatar = req.user?.avatar?.url || "";
      review.role = req.user?.role as string;
      await review.save();

      res.status(200).json({
        success: true,
        message: "Review updated successfully",
        review,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// delete your own platform review -- authenticated users only.
export const deleteMyPlatformReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const review = await PlatformReviewModel.findOne({ user: req.user?._id });
      if (!review) {
        return next(new ErroHandler("You have not reviewed this platform yet", 404));
      }

      await review.deleteOne();

      res.status(200).json({
        success: true,
        message: "Review deleted successfully",
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// delete any platform review -- admin, for moderating abusive feedback.
export const deletePlatformReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const review = await PlatformReviewModel.findById(id);
      if (!review) {
        return next(new ErroHandler("Review not found", 404));
      }

      await review.deleteOne();

      res.status(200).json({
        success: true,
        message: "Review deleted successfully",
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);
