/**
 * Credentials for the mail code only. With MAIL_AWS_ACCESS_KEY_ID and MAIL_AWS_SECRET_ACCESS_KEY set
 * (the notnew-mail IAM user on Lightsail), SES and the reply bucket use that pair and nothing else in the
 * app changes identity: the media client in src/lib/s3.ts keeps the generic AWS_* chain. With neither set the
 * SDK's default chain is used, which is what an EC2 instance role provides.
 */
export function mailCredentials(): { accessKeyId: string; secretAccessKey: string } | undefined {
  const accessKeyId = process.env.MAIL_AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.MAIL_AWS_SECRET_ACCESS_KEY?.trim();
  return accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined;
}
