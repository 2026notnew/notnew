/**
 * Sends through Amazon SES (v2). No keys are read here: the SDK's default credential chain finds
 * them, so it works unchanged with IAM-user keys in the environment (Lightsail) and with an
 * instance role (EC2). The region and the configuration set (which routes bounce and complaint
 * events to our webhook) come from the environment.
 */
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { SITE_NAME } from "@/lib/site";
import { mailCredentials } from "./aws";
import type { MailProvider, OutboundMail } from "@/lib/messaging/mail";

const quote = (s: string) => `"${s.replace(/["\\]/g, "")}"`;

/** `"NotNew" <hello@notnew.com>`; a bare address stays bare when no name is wanted. */
export function formatFrom(address: string, name: string | null = SITE_NAME): string {
  return name ? `${quote(name)} <${address}>` : address;
}

/** The SES request for one mail; separate so it can be checked without calling AWS. */
export function buildSendCommand(mail: OutboundMail, configurationSet?: string): SendEmailCommand {
  const headers = Object.entries(mail.headers ?? {}).map(([Name, Value]) => ({ Name, Value }));
  return new SendEmailCommand({
    FromEmailAddress: formatFrom(mail.from),
    Destination: { ToAddresses: [mail.to] },
    ReplyToAddresses: mail.replyTo ? [mail.replyTo] : undefined,
    ConfigurationSetName: configurationSet,
    Content: {
      Simple: {
        Subject: { Data: mail.subject, Charset: "UTF-8" },
        Body: {
          Text: { Data: mail.text, Charset: "UTF-8" },
          ...(mail.html ? { Html: { Data: mail.html, Charset: "UTF-8" } } : {}),
        },
        Headers: headers.length ? headers : undefined,
      },
    },
  });
}

export class SesMailProvider implements MailProvider {
  readonly name = "ses";
  private client: SESv2Client;
  private configurationSet: string | undefined;
  constructor(client?: SESv2Client, configurationSet?: string) {
    this.client = client ?? new SESv2Client({ region: process.env.AWS_REGION || "us-west-2", credentials: mailCredentials() });
    this.configurationSet = configurationSet ?? (process.env.SES_CONFIGURATION_SET || undefined);
  }

  async send(mail: OutboundMail): Promise<{ id: string }> {
    const r = await this.client.send(buildSendCommand(mail, this.configurationSet));
    return { id: r.MessageId ?? "" };
  }
}
