#!/usr/bin/env node
// Upload finds-*.json to s3://BUCKET/prod-inbox/, verify the size round-trips, then move the file to --sent.
//   node push-finds.mjs --dir DIR --sent DIR --bucket B [--prefix prod-inbox/] [--dry-run] [--keep]
// A file that already exists in the bucket under the same name is not overwritten (names carry the date).
import { createRequire } from "node:module";
import { readdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const dir = opt("--dir"), sent = opt("--sent"), bucket = opt("--bucket"), prefix = opt("--prefix") ?? "prod-inbox/";
const dry = argv.includes("--dry-run");
const keep = argv.includes("--keep"); // leave the local file where it is (pull-inbox still imports it locally)
if (!dir || !sent || !bucket) { console.error("usage: push-finds.mjs --dir D --sent D --bucket B"); process.exit(2); }
const require = createRequire(new URL("../../package.json", import.meta.url));
const { S3Client, PutObjectCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
const s3 = new S3Client({ region: process.env.AWS_REGION || "us-west-2" });
const exists = (Key) => s3.send(new HeadObjectCommand({ Bucket: bucket, Key })).then(() => true, () => false);
for (const name of readdirSync(dir).filter((n) => /^finds-[\w.-]+\.json$/.test(n)).sort()) {
  const path = join(dir, name), Key = prefix + name;
  JSON.parse(readFileSync(path, "utf8")); // refuse to ship a file the importer could not read
  if (dry) { console.log(`would upload ${name}`); continue; }
  if (!(await exists(Key))) {
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: readFileSync(path), ServerSideEncryption: "AES256" }));
  }
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key }));
  if (head.ContentLength !== statSync(path).size) { console.error(`${name}: size mismatch, left in place`); continue; }
  if (!keep) renameSync(path, join(sent, name));
  console.log(`uploaded ${name}`);
}
