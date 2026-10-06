import mongoose, { Document, Model, Schema } from "mongoose";

// Ratings & written feedback about the platform itself -- not about any
// single course (course reviews live inside courseModel's reviews array).
// Anyone can read these; only a signed-in user can leave one, and each
// user gets exactly one review which they may edit or delete later.

export const PLATFORM_REVIEW_COMMENT_MAX = 1000;
export const PLATFORM_REVIEW_MIN_RATING = 1;
export const PLATFORM_REVIEW_MAX_RATING = 5;

export interface IPlatformReview extends Document {
  user: mongoose.Types.ObjectId;
  // Name/avatar are snapshotted at write time so the public list can be
  // served without joining (and keeps showing sensibly if the account
  // is later removed).
  name: string;
  avatar?: string;
  role: string;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
}

const platformReviewSchema = new Schema<IPlatformReview>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      // One review per user -- a second submission updates the first.
      unique: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    avatar: {
      type: String,
      default: "",
    },
    // Role at the time of writing -- shown on the public testimonial card
    // ("Student", "Educator"), snapshotted like name and avatar.
    role: {
      type: String,
      default: "learner",
    },
    rating: {
      type: Number,
      required: [true, "Please give a rating"],
      min: [PLATFORM_REVIEW_MIN_RATING, "Rating must be at least 1"],
      max: [PLATFORM_REVIEW_MAX_RATING, "Rating cannot be more than 5"],
    },
    comment: {
      type: String,
      default: "",
      trim: true,
      maxlength: [
        PLATFORM_REVIEW_COMMENT_MAX,
        `Comment cannot exceed ${PLATFORM_REVIEW_COMMENT_MAX} characters`,
      ],
    },
  },
  { timestamps: true }
);

const PlatformReviewModel: Model<IPlatformReview> = mongoose.model(
  "PlatformReview",
  platformReviewSchema
);
export default PlatformReviewModel;
