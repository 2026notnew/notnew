/**
 * Reads replies that SES stored in S3 (bucket notnew-mail-152160818939, prefix reply/). Credentials: MAIL_AWS_* keys
 * when set, else the SDK's default chain. Stored emails are deleted once handled; the
 * bucket's 90-day expiry is the backstop for anything left behind.
 */
import { mailCredentials } from "@/lib/mail/aws";
import { S3Client, ListObjectsV2Command, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

const MAX_BYTES = 1_000_000; // a reply bigger than this (attachments) is refused, not read into memory

export class S3ReplyStore {
  private bucket: string;
  private prefix: string;
  private client: S3Client;
  constructor(bucket: string, prefix = "reply/", client?: S3Client) {
    this.bucket = bucket;
    this.prefix = prefix;
    this.client = client ?? new S3Client({ region: process.env.AWS_REGION || "us-west-2", credentials: mailCredentials() });
  }

  /** Keys waiting to be handled, oldest first. */
  async list(limit = 50): Promise<{ key: string; size: number }[]> {
    const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: this.prefix, MaxKeys: limit }));
    return (r.Contents ?? [])
      .filter((o) => o.Key && o.Key !== this.prefix)
      .sort((a, b) => (a.LastModified?.getTime() ?? 0) - (b.LastModified?.getTime() ?? 0))
      .map((o) => ({ key: o.Key!, size: o.Size ?? 0 }));
  }

  async read(key: string): Promise<Buffer | null> {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if ((r.ContentLength ?? 0) > MAX_BYTES) return null;
    return Buffer.from(await r.Body!.transformToByteArray());
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
