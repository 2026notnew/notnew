// Nightly data-quality checks against a database (read-only: only SELECTs run).
//
//   DATABASE_URL=postgres://reader@host/notnew node --import ./scripts/ts-resolve.mjs tests/data/run.mjs [options]
//
//   --only a,b            run just these check ids
//   --update-baselines    write today's offenders as the known baseline (do this on purpose, then commit)
//   --out dir             write report.json and report.md there (default: none)
//   --state file          remember last run's new-offender count; with --email, mail only when it changed
//   --email to            mail the report via SES (needs ALERTS_FROM), only when there is something new or worse
//                         than last run; without ALERTS_FROM the mail is written next to the report instead
//
// Exit code 1 when a red check has an offender that is not in its baseline.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { CHECKS } from "./checks.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const only = opt("--only")?.split(",");
const update = args.includes("--update-baselines");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Use a read-only role.");
  process.exit(2);
}

const baselinePath = (id) => join(here, "baselines", `${id}.json`);
const readBaseline = (id) => (existsSync(baselinePath(id)) ? new Set(JSON.parse(readFileSync(baselinePath(id), "utf8"))) : new Set());

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
// Belt and braces: even with a writable role, this session cannot write.
await client.query("SET default_transaction_read_only = on");

const results = [];
for (const check of CHECKS) {
  if (only && !only.includes(check.id)) continue;
  let offenders;
  let error = null;
  try {
    offenders = await check.run(client);
  } catch (e) {
    offenders = [];
    error = String(e?.message ?? e);
  }
  const known = readBaseline(check.id);
  const fresh = offenders.filter((o) => !known.has(o.id));
  const fixed = [...known].filter((id) => !offenders.some((o) => o.id === id));
  results.push({ id: check.id, severity: check.severity, title: check.title, error, total: offenders.length, new: fresh, fixedSinceBaseline: fixed.length });
  if (update && !error) {
    mkdirSync(join(here, "baselines"), { recursive: true });
    writeFileSync(baselinePath(check.id), JSON.stringify(offenders.map((o) => o.id).sort(), null, 1) + "\n");
  }
}
await client.end();

const failed = results.filter((r) => r.error || (r.severity === "red" && r.new.length > 0));
const newCount = results.reduce((n, r) => n + (r.severity === "red" ? r.new.length : 0), 0);

const lines = [`# NotNew data checks, ${new Date().toISOString().slice(0, 10)}`, ""];
for (const r of results) {
  const mark = r.error ? "ERROR" : r.severity === "red" && r.new.length ? "FAIL" : "ok";
  lines.push(`## ${mark}: ${r.title}`, `\`${r.id}\` (${r.severity}): ${r.total} offenders, ${r.new.length} new vs baseline, ${r.fixedSinceBaseline} fixed since baseline`);
  if (r.error) lines.push(`Error: ${r.error}`);
  for (const o of r.new.slice(0, 25)) lines.push(`- ${o.label}: ${o.detail} ${o.href}`);
  if (r.new.length > 25) lines.push(`- ...and ${r.new.length - 25} more (see report.json)`);
  lines.push("");
}
const md = lines.join("\n");
console.log(md);

const outDir = opt("--out");
if (outDir) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "report.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
  writeFileSync(join(outDir, "report.md"), md);
}

// Mail only on change: something new that was not there last run.
const to = opt("--email");
const statePath = opt("--state");
if (to) {
  const last = statePath && existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { newCount: 0, ids: [] };
  const ids = results.flatMap((r) => (r.severity === "red" ? r.new.map((o) => `${r.id}:${o.id}`) : []));
  const worse = ids.filter((i) => !last.ids.includes(i));
  if (worse.length || results.some((r) => r.error)) {
    const subject = `NotNew data checks: ${worse.length} new problem${worse.length === 1 ? "" : "s"}`;
    if (process.env.ALERTS_FROM) {
      const { SESv2Client, SendEmailCommand } = await import("@aws-sdk/client-sesv2");
      await new SESv2Client({ region: process.env.AWS_REGION }).send(
        new SendEmailCommand({
          FromEmailAddress: process.env.ALERTS_FROM,
          Destination: { ToAddresses: [to] },
          Content: { Simple: { Subject: { Data: subject }, Body: { Text: { Data: md } } } },
        }),
      );
    } else {
      const dir = outDir ?? ".";
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "email-preview.txt"), `To: ${to}\nSubject: ${subject}\n\n${md}`);
    }
  }
  if (statePath) {
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify({ newCount, ids }));
  }
}

process.exit(failed.length && !update ? 1 : 0);
