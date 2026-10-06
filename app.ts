import express, { NextFunction, Request, Response } from "express";
export const app = express();
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import { ErrorMiddelware } from "./middelware/error";
import userRouter from "./routes/userRoute";
import courseRouter from "./routes/courseRoute";
import orderRouter from "./routes/orderRoute";
import notificationRouter from "./routes/notificationRoute";
import analyticsRouter from "./routes/analyticsRoute";
import categoryRouter from "./routes/categoryRoute";
import faqRouter from "./routes/faqRoute";
import platformReviewRouter from "./routes/platformReviewRoute";
import { rateLimit } from "express-rate-limit";

app.use(express.json({ limit: "50mb" }));

app.use(
  cors({
    origin: process.env.CLIENT_URL?.replace(/\/+$/, "") || false,
    credentials: true,
  })
);

app.use(clerkMiddleware());

//api request limit
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

app.use(limiter);

//routes
app.use("/api/v1", userRouter);
app.use("/api/v1", courseRouter);
app.use("/api/v1", orderRouter);
app.use("/api/v1", notificationRouter);
app.use("/api/v1", analyticsRouter);
app.use("/api/v1", categoryRouter);
app.use("/api/v1", faqRouter);
app.use("/api/v1", platformReviewRouter);

//test route
app.get("/test", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "API is working",
  });
});

//unknown route
app.all("*", (req: Request, _res: Response, next: NextFunction) => {
  const err = new Error(`Route ${req.originalUrl} not found`) as any;
  err.statusCode = 404;
  next(err);
});

app.use(ErrorMiddelware);
