import express from "express";
import { authorizeRoles, isAuthenticated } from "../middelware/auth";
import {
  createCategory,
  deleteCategory,
  getCategories,
  updateCategory,
} from "../controllers/categoryController";

const categoryRoute = express.Router();

categoryRoute.get("/categories", getCategories);

categoryRoute.post(
  "/categories",
  isAuthenticated,
  authorizeRoles("admin"),
  createCategory
);

categoryRoute.put(
  "/categories/:id",
  isAuthenticated,
  authorizeRoles("admin"),
  updateCategory
);

categoryRoute.delete(
  "/categories/:id",
  isAuthenticated,
  authorizeRoles("admin"),
  deleteCategory
);

export default categoryRoute;
