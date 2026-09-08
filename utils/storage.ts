import fs from "fs";
import path from "path";
import crypto from "crypto";
import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

// ---------------------------------------------------------------------------
// Environment-aware file storage.
//
// Local dev  -> files are written under <server>/uploads and served back via
//               the /uploads static route mounted in app.ts.
// Production -> files are streamed to an S3 bucket instead, since a
//               production host's disk (Render, etc.) is ephemeral.
//
// The driver is picked automatically from NODE_ENV, but can be forced with
// STORAGE_DRIVER=local|s3 (handy for testing S3 from a local machine).
// ---------------------------------------------------------------------------

export type StorageDriver = "local" | "s3";

export const driver: StorageDriver =
  (process.env.STORAGE_DRIVER as StorageDriver) ||
  (process.env.NODE_ENV === "production" ? "s3" : "local");

export interface UploadResult {
  key: string; // stable identifier used to delete the file later
  url: string; // publicly reachable URL
}

const UPLOAD_ROOT = path.join(process.cwd(), "uploads");

const getBackendBaseUrl = () =>
  (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 8000}`).replace(/\/+$/, "");

let s3Client: S3Client | null = null;
const getS3Client = () => {
  if (!s3Client) {
    s3Client = new S3Client({
      region: process.env.AWS_REGION,
      credentials: process.env.AWS_ACCESS_KEY_ID
        ? {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID as string,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string,
          }
        : undefined,
    });
  }
  return s3Client;
};

const getBucketName = () => {
  const bucket = process.env.AWS_S3_BUCKET_NAME;
  if (!bucket) {
    throw new Error(
      "AWS_S3_BUCKET_NAME is not set. Required in production (STORAGE_DRIVER=s3)."
    );
  }
  return bucket;
};

const s3PublicUrl = (key: string) => {
  if (process.env.AWS_S3_PUBLIC_URL) {
    return `${process.env.AWS_S3_PUBLIC_URL.replace(/\/+$/, "")}/${key}`;
  }
  return `https://${getBucketName()}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;
};

const ensureDir = (dir: string) => fs.promises.mkdir(dir, { recursive: true });

// ---- local disk -------------------------------------------------------

const saveLocalBuffer = async (
  buffer: Buffer,
  folder: string,
  filename: string
): Promise<UploadResult> => {
  const dir = path.join(UPLOAD_ROOT, folder);
  await ensureDir(dir);
  await fs.promises.writeFile(path.join(dir, filename), buffer);
  const key = `${folder}/${filename}`;
  return { key, url: `${getBackendBaseUrl()}/uploads/${key}` };
};

const moveLocalFile = async (
  tempPath: string,
  folder: string,
  filename: string
): Promise<UploadResult> => {
  const dir = path.join(UPLOAD_ROOT, folder);
  await ensureDir(dir);
  const destPath = path.join(dir, filename);
  await fs.promises.rename(tempPath, destPath);
  const key = `${folder}/${filename}`;
  return { key, url: `${getBackendBaseUrl()}/uploads/${key}` };
};

const deleteLocalFile = async (key: string) => {
  const filePath = path.join(UPLOAD_ROOT, key);
  await fs.promises.unlink(filePath).catch(() => {
    // already gone / never existed - nothing to clean up
  });
};

// ---- S3 -----------------------------------------------------------------

const saveS3Buffer = async (
  buffer: Buffer,
  folder: string,
  filename: string,
  contentType?: string
): Promise<UploadResult> => {
  const key = `${folder}/${filename}`;
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: getBucketName(),
      Key: key,
      Body: buffer,
      ContentType: contentType,
    })
  );
  return { key, url: s3PublicUrl(key) };
};

const saveS3FromPath = async (
  tempPath: string,
  folder: string,
  filename: string,
  contentType?: string
): Promise<UploadResult> => {
  const key = `${folder}/${filename}`;
  const body = fs.createReadStream(tempPath);
  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: getBucketName(),
        Key: key,
        Body: body,
        ContentType: contentType,
      })
    );
  } finally {
    await fs.promises.unlink(tempPath).catch(() => {});
  }
  return { key, url: s3PublicUrl(key) };
};

const deleteS3File = async (key: string) => {
  await getS3Client().send(
    new DeleteObjectCommand({ Bucket: getBucketName(), Key: key })
  );
};

// ---- public API -----------------------------------------------------------

const extensionFromMime = (mime: string) => {
  const ext = mime.split("/")[1];
  return ext ? `.${ext.replace("+xml", "")}` : "";
};

/**
 * Upload a base64 data URI (e.g. `data:image/png;base64,...`) - used by the
 * existing thumbnail / avatar / banner flows, which send images this way.
 */
export const uploadBase64 = async (
  dataUri: string,
  folder: string
): Promise<UploadResult> => {
  const match = dataUri.match(/^data:(.+);base64,(.+)$/);
  if (!match) {
    throw new Error("Expected a base64 data URI");
  }
  const [, mimeType, base64Data] = match;
  const buffer = Buffer.from(base64Data, "base64");
  const filename = `${crypto.randomUUID()}${extensionFromMime(mimeType)}`;

  return driver === "s3"
    ? saveS3Buffer(buffer, folder, filename, mimeType)
    : saveLocalBuffer(buffer, folder, filename);
};

/**
 * Persist a file multer has already written to a temp path on disk (used for
 * large uploads, e.g. course videos, sent as multipart/form-data).
 * In the "local" driver the temp file is simply moved into place; in the
 * "s3" driver it is streamed up to the bucket and the temp file removed.
 */
export const uploadFromPath = async (
  tempPath: string,
  folder: string,
  filename: string,
  contentType?: string
): Promise<UploadResult> => {
  return driver === "s3"
    ? saveS3FromPath(tempPath, folder, filename, contentType)
    : moveLocalFile(tempPath, folder, filename);
};

/** Delete a previously uploaded file by its `key`. */
export const deleteFile = async (key?: string): Promise<void> => {
  if (!key) return;
  return driver === "s3" ? deleteS3File(key) : deleteLocalFile(key);
};
