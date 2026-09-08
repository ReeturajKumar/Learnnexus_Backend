import express, { NextFunction, Request, Response } from "express";
export const app = express();
import path from "path";
import cors from "cors";
import cookieParser from "cookie-parser";
import { clerkMiddleware } from "@clerk/express";
import { ErrorMiddelware } from "./middelware/error";
import userRouter from "./routes/userRoute";
import courseRouter from "./routes/courseRoute";
import orderRouter from "./routes/orderRoute";
import notificationRouter from "./routes/notificationRoute";
import analyticsRouter from "./routes/analyticsRoute";
import layoutRouter from "./routes/layoutRoute";
import { rateLimit } from "express-rate-limit";

//body parser
app.use(express.json({ limit: "50mb" }));

//cookie parser
app.use(cookieParser());

//cors
app.use(
  cors({
    origin: [
      "http://localhost:3000",
      "https://localhost:3000",
      "https://learnnexus.vercel.app",
    ],
    credentials: true,
  })
);

// Reads the Clerk session (Authorization: Bearer <token> for this
// cross-origin frontend) and attaches it to req; getAuth(req) in
// middelware/auth.ts reads what this puts there.
app.use(clerkMiddleware());

//api request limit
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

app.use(limiter);

// Locally-stored uploads (STORAGE_DRIVER=local, the dev default). In
// production the "s3" driver serves files straight from the bucket, so this
// route is simply unused there.
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

//routes
app.use("/api/v1", userRouter);
app.use("/api/v1", courseRouter);
app.use("/api/v1", orderRouter);
app.use("/api/v1", notificationRouter);
app.use("/api/v1", analyticsRouter);
app.use("/api/v1", layoutRouter);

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
