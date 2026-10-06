import express from "express";
import { authorizeRoles, isAuthenticated } from "../middelware/auth";
import {
  createPlatformReview,
  deleteMyPlatformReview,
  deletePlatformReview,
  getMyPlatformReview,
  getPlatformReviews,
  updateMyPlatformReview,
} from "../controllers/platformReviewController";

const platformReviewRoute = express.Router();

// public -- anyone can read what people say about the platform
platformReviewRoute.get("/platform-reviews", getPlatformReviews);

// authenticated -- only a signed-in user can leave or manage a rating
platformReviewRoute.get("/platform-reviews/me", isAuthenticated, getMyPlatformReview);

platformReviewRoute.post("/platform-reviews", isAuthenticated, createPlatformReview);

platformReviewRoute.put("/platform-reviews/me", isAuthenticated, updateMyPlatformReview);

platformReviewRoute.delete("/platform-reviews/me", isAuthenticated, deleteMyPlatformReview);

// admin -- moderation
platformReviewRoute.delete(
  "/platform-reviews/:id",
  isAuthenticated,
  authorizeRoles("admin"),
  deletePlatformReview
);

export default platformReviewRoute;
