import fs from "fs";
import path from "path";
import crypto from "crypto";
import multer from "multer";

// Large files (course videos) come in as multipart/form-data and always land
// on local disk first (in a scratch folder), regardless of environment -
// storage.ts then either leaves them there (local driver) or streams them up
// to S3 and deletes the temp copy (s3 driver). This avoids buffering an
// entire video in memory.
const TMP_DIR = path.join(process.cwd(), "uploads", "tmp");
fs.mkdirSync(TMP_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, TMP_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const uploadVideo = multer({
  storage,
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1GB
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("video/")) {
      return cb(new Error("Only video files are allowed"));
    }
    cb(null, true);
  },
});
