import fs from "fs";
import crypto from "crypto";
import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

// ---------------------------------------------------------------------------
// File storage -- everything (course thumbnails, avatars, banners, course
// videos) goes straight to S3. There is no local-disk driver: a production
// host's disk is ephemeral, and serving uploads back from localhost broke as
// soon as a URL left the machine that wrote it, so S3 is the only backend now.
// ---------------------------------------------------------------------------

export interface UploadResult {
  key: string; // stable identifier used to delete the file later
  url: string; // publicly reachable URL
}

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
    throw new Error("AWS_S3_BUCKET_NAME is not set.");
  }
  return bucket;
};

const s3PublicUrl = (key: string) => {
  if (process.env.AWS_S3_PUBLIC_URL) {
    return `${process.env.AWS_S3_PUBLIC_URL.replace(/\/+$/, "")}/${key}`;
  }
  return `https://${getBucketName()}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;
};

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

  return saveS3Buffer(buffer, folder, filename, mimeType);
};

/**
 * Persist a file multer has already written to a temp path on disk (used for
 * large uploads, e.g. course videos, sent as multipart/form-data) by
 * streaming it up to S3 and removing the temp file. Disk is used only as a
 * scratch buffer during the upload -- nothing is ever served from it.
 */
export const uploadFromPath = async (
  tempPath: string,
  folder: string,
  filename: string,
  contentType?: string
): Promise<UploadResult> => {
  return saveS3FromPath(tempPath, folder, filename, contentType);
};

/** Delete a previously uploaded file by its `key`. */
export const deleteFile = async (key?: string): Promise<void> => {
  if (!key) return;
  await getS3Client().send(
    new DeleteObjectCommand({ Bucket: getBucketName(), Key: key })
  );
};
