#!/usr/bin/env node
// Operator CLI; never sources .env ([VIT-6](../tickets/VIT-6.md)).
import { readInstallation, snapshot, bake } from "../src/node-tools.mjs";
import { loadCatalog } from "../src/catalog.mjs";
const [command, ...args] = process.argv.slice(2),
  options = {};
try {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--allow-degraded") {
      options.allowDegraded = true;
      continue;
    }
    if (
      !["--config", "--env", "--source", "--out", "--public-url"].includes(
        args[i],
      ) ||
      !args[i + 1]
    )
      throw new Error("Invalid arguments");
    options[args[i].slice(2)] = args[++i];
  }
  if (!["check", "doctor", "snapshot", "bake"].includes(command)) {
    console.log(
      "Usage: npm run vitrina -- <check|doctor|snapshot|bake> --config config.json [--env .env] [--source ID] [--out PATH] [--public-url URL] [--allow-degraded]",
    );
    process.exitCode = command ? 1 : 0;
  } else {
    const { config, configURL, fetcher } = await readInstallation(
      options.config || "config.json",
      options.env,
    );
    if (command === "check")
      console.log(
        JSON.stringify({
          ok: true,
          message:
            "Config and credential-file structure are valid. No requests made.",
        }),
      );
    else if (command === "doctor") {
      const c = await loadCatalog(config, configURL, { fetcher, strict: true });
      console.log(
        JSON.stringify({
          ok: true,
          items: c.items.length,
          diagnostics: c.diagnostics,
        }),
      );
    } else if (command === "snapshot") {
      if (!options.source || !options.out)
        throw new Error("snapshot requires --source and --out");
      const s = await snapshot(config, configURL, options.source, options.out, {
        fetcher,
      });
      console.log(JSON.stringify({ ok: true, records: s.records.length }));
    } else
      console.log(
        JSON.stringify({
          ok: true,
          ...(await bake(config, configURL, options.out || "dist/data", {
            fetcher,
            allowDegraded: options.allowDegraded,
            publicURL: options["public-url"],
          })),
        }),
      );
  }
} catch (e) {
  console.error(JSON.stringify({ ok: false, error: e.message }));
  process.exitCode = 1;
}
