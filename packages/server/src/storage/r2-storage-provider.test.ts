/**
 * R2 storage provider unit tests.
 *
 * The S3 client is mocked so these run without network/credentials: we assert
 * the provider maps keys to public URLs and issues the right S3 commands.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const sendMock = vi.fn();

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn(() => ({ send: sendMock })),
  PutObjectCommand: vi.fn((input) => ({ __type: 'put', input })),
  DeleteObjectCommand: vi.fn((input) => ({ __type: 'delete', input })),
}));

import { createR2StorageProvider } from './r2-storage-provider.js';

const opts = {
  bucket: 'media',
  endpoint: 'https://acct.r2.cloudflarestorage.com',
  accessKeyId: 'ak',
  secretAccessKey: 'sk',
  publicBaseUrl: 'https://cdn.example.com/',
};

describe('createR2StorageProvider', () => {
  beforeEach(() => sendMock.mockReset());

  it('maps key to public url and trims trailing slash from base', () => {
    const provider = createR2StorageProvider(opts);
    expect(provider.publicUrl('tenant/abc.png')).toBe(
      'https://cdn.example.com/tenant/abc.png',
    );
  });

  it('put sends a PutObjectCommand with key, body, content type', async () => {
    const provider = createR2StorageProvider(opts);
    const body = Buffer.from('bytes');
    await provider.put('t/x.png', body, 'image/png');
    expect(sendMock).toHaveBeenCalledTimes(1);
    const cmd = sendMock.mock.calls[0][0];
    expect(cmd.input).toMatchObject({
      Bucket: 'media',
      Key: 't/x.png',
      Body: body,
      ContentType: 'image/png',
    });
  });

  it('remove sends a DeleteObjectCommand', async () => {
    const provider = createR2StorageProvider(opts);
    await provider.remove('t/x.png');
    const cmd = sendMock.mock.calls[0][0];
    expect(cmd.__type).toBe('delete');
    expect(cmd.input).toMatchObject({ Bucket: 'media', Key: 't/x.png' });
  });
});
