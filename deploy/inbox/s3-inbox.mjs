#!/usr/bin/env node
// Copy new daily finds files into the local inbox. Used by pull-inbox.sh.
//   node s3-inbox.mjs --dest DIR --skip DIR [--skip DIR] (--bucket B [--prefix inbox/] | --from-dir DIR)
// Lists the source once and copies only finds-*.json names not already in
// --dest or any --skip folder. Prints one line per file copied, nothing else.
// AWS credentials come from the usual chain (AWS_PROFILE, ~/.aws); none are printed.
import { createRequire } from "node:module";
import { existsSync, readdirSync, copyFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const skips = argv.flatMap((a, i) => (a === "--skip" ? [argv[i + 1]] : []));
const dest = opt("--dest");
const fromDir = opt("--from-dir");
const bucket = opt("--bucket");
const prefix = opt("--prefix") ?? "inbox/";
if (!dest || (!fromDir && !bucket)) {
  console.error("usage: s3-inbox.mjs --dest DIR [--skip DIR]... (--bucket B | --from-dir DIR)");
  process.exit(2);
}

const NAME = /^finds-[\w.-]+\.json$/;
const have = new Set(
  [dest, ...skips].filter((d) => d && existsSync(d)).flatMap((d) => readdirSync(d)),
);

if (fromDir) {
  for (const name of readdirSync(fromDir).sort()) {
    if (!NAME.test(name) || have.has(name)) continue;
    copyFileSync(join(fromDir, name), join(dest, `.${name}.part`));
    renameSync(join(dest, `.${name}.part`), join(dest, name));
    console.log(name);
  }
} else {
  // The app already ships the S3 client; reuse it rather than install the AWS CLI.
  const require = createRequire(new URL("../../package.json", import.meta.url));
  const { S3Client, ListObjectsV2Command, GetObjectCommand } = require("@aws-sdk/client-s3");
  const s3 = new S3Client({ region: process.env.AWS_REGION || "us-west-2" });
  const fresh = [];
  let token;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
    );
    for (const o of page.Contents ?? []) {
      const name = o.Key.slice(prefix.length);
      if (NAME.test(name) && !have.has(name)) fresh.push(o.Key);
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  for (const key of fresh.sort()) {
    const name = key.slice(prefix.length);
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    writeFileSync(join(dest, `.${name}.part`), await res.Body.transformToString());
    renameSync(join(dest, `.${name}.part`), join(dest, name));
    console.log(name);
  }
}
