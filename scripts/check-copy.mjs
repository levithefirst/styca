// Fails if any tracked text file has an em dash or en dash, or if user-facing
// copy uses words Styca does not use. Run: npm run check:copy
import { execSync } from "node:child_process";
import fs from "node:fs";

const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter(Boolean)
  .filter((f) => !/\.(png|jpg|ico|woff2?)$/.test(f) && f !== "package-lock.json");
const DASHES = /[\u2013\u2014]/;
// user-facing copy: the web app, README, docs and drafts
const COPY = /^(web\/src\/|README\.md|docs\/|drafts\/)/;
const BANNED = /\b(stream|streams|streaming|streamed|escrow|locked funds)\b/i;
const problems = [];
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    if (DASHES.test(line)) problems.push(`${f}:${i + 1}: em or en dash`);
    if (COPY.test(f) && BANNED.test(line)) problems.push(`${f}:${i + 1}: banned word "${line.match(BANNED)[0]}"`);
  });
}
const msgs = execSync("git log --format=%B", { encoding: "utf8" });
if (DASHES.test(msgs)) problems.push("a commit message has an em or en dash");
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`copy check passed: ${files.length} files, no em or en dashes, no banned words`);
