/**
 * R2 (S3-compatible) storage provider.
 *
 * Implements the same `StorageProvider` interface as the local-disk provider so
 * the media service is unaware of the backend. Cloudflare R2 speaks the S3 API,
 * so we use the AWS S3 client pointed at the R2 endpoint with `forcePathStyle`.
 *
 * `publicUrl` maps a key to the bucket's public domain (or a CDN in front of
 * it); the bucket serves its own objects, so the app does not proxy bytes.
 */

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import type { StorageProvider } from './storage-provider.js';

export interface R2StorageOptions {
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public base URL (no trailing slash) objects are served from. */
  publicBaseUrl: string;
}

/** Cloudflare R2 provider over the S3 API. */
export function createR2StorageProvider(
  options: R2StorageOptions,
): StorageProvider {
  const client = new S3Client({
    // R2 ignores region but the SDK requires a value.
    region: 'auto',
    endpoint: options.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
    },
  });
  const base = options.publicBaseUrl.replace(/\/+$/, '');

  return {
    async put(key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: options.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async remove(key) {
      // S3/R2 delete is idempotent — a missing object is not an error.
      await client.send(
        new DeleteObjectCommand({ Bucket: options.bucket, Key: key }),
      );
    },
    publicUrl(key) {
      return `${base}/${key}`;
    },
  };
}
