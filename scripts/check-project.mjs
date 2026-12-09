// Repository and artifact acceptance checks ([VIT-7](../tickets/VIT-7.md)).
import { readFile, access } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { checkConfig, validate } from "../src/core.mjs";
for (const path of [
  "README.md",
  "LICENSE",
  ".env.example",
  "docs/setup.md",
  "docs/configuration.md",
  "docs/organization.md",
  "docs/verification.md",
])
  await access(path);
for (const path of [
  "examples/demo/config.json",
  "examples/storagebox.config.json",
])
  checkConfig(JSON.parse(await readFile(path, "utf8")));
validate(
  "directory",
  JSON.parse(await readFile("examples/demo/files.json", "utf8")),
);
validate(
  "descriptions",
  JSON.parse(await readFile("examples/demo/descriptions.json", "utf8")),
);
execFileSync("git", ["check-ignore", ".env"], { stdio: "pipe" });
const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split(
  "\n",
);
if (
  tracked.some(
    (p) => /(^|\/)\.env(?:$|\.)/.test(p) && !p.endsWith(".env.example"),
  )
)
  throw new Error("Tracked credential file");
const bundle = await readFile("dist/app.js", "utf8");
if (
  /VITRINA_STORAGEBOX_PASSWORD|VITRINA_STORAGEBOX_USER|u454970-sub4/.test(
    bundle,
  )
)
  throw new Error("Private configuration in browser bundle");
console.log(
  "Examples, required docs, ignored credentials and browser artifact checks passed.",
);
