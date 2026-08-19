import ErroHandler from "../utils/ErrorHandler";
import { NextFunction, Request, Response } from "express";

export const ErrorMiddelware = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  let error = err;

  if (error.name === "CastError") {
    error = new ErroHandler(`Resource not found. Invalid: ${error.path}`, 400);
  }

  if (error.code === 11000) {
    error = new ErroHandler(
      `Duplicate ${Object.keys(error.keyValue)} entered`,
      400
    );
  }

  if (error.name === "JsonWebTokenError") {
    error = new ErroHandler("Json web token is invalid, try again", 401);
  }

  if (error.name === "TokenExpiredError") {
    error = new ErroHandler("Json web token is expired, try again", 401);
  }

  const statusCode = error.statusCode || 500;
  const message = error.message || "Internal server error";

  res.status(statusCode).json({
    success: false,
    message,
  });
};
