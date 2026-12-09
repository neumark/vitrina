// Build a standalone demo or configured installation ([VIT-5](../tickets/VIT-5.md), [VIT-7](../tickets/VIT-7.md)).
import { build } from "esbuild";
import { mkdir, cp, readFile, writeFile, rm } from "node:fs/promises";
import { checkConfig } from "../src/core.mjs";
const args = process.argv.slice(2);
if (args.length && !(args.length === 2 && args[0] === "--config"))
  throw new Error("Usage: npm run build [-- --config config.json]");
const config = args.length
  ? checkConfig(JSON.parse(await readFile(args[1], "utf8")))
  : null;
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["web/app.mjs"],
  bundle: true,
  format: "esm",
  platform: "browser",
  outfile: "dist/app.js",
  minify: true,
});
await cp("web/index.html", "dist/index.html");
await cp("web/style.css", "dist/style.css");
await cp("schemas", "dist/schemas", { recursive: true });
if (config) {
  for (const name of ["welcome.wav", "files.json", "descriptions.json"])
    await rm("dist/" + name, { force: true });
  await writeFile("dist/config.json", JSON.stringify(config, null, 2) + "\n");
} else await cp("examples/demo", "dist", { recursive: true });
console.log(
  "Built dist/. Serve over HTTP; media stays in its configured library.",
);
