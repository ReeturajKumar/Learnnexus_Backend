import express from "express";
import { authorizeRoles, isAuthenticated } from "../middelware/auth";
import { createFaq, deleteFaq, getFaqs, updateFaq } from "../controllers/faqController";

const faqRoute = express.Router();

faqRoute.get("/faqs", getFaqs);

faqRoute.post(
  "/faqs",
  isAuthenticated,
  authorizeRoles("admin"),
  createFaq
);

faqRoute.put(
  "/faqs/:id",
  isAuthenticated,
  authorizeRoles("admin"),
  updateFaq
);

faqRoute.delete(
  "/faqs/:id",
  isAuthenticated,
  authorizeRoles("admin"),
  deleteFaq
);

export default faqRoute;
