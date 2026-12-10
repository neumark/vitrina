#!/usr/bin/env node
// Packaged operator CLI; never sources .env ([VIT-6](../tickets/VIT-6.md), [VIT-8](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-8.md)).
import { readInstallation, snapshot, bake } from "../src/node-tools.mjs";
import { loadCatalog } from "../src/catalog.mjs";
import { buildInstallation } from '../src/build.mjs';
import { generateMetadata } from '../src/metadata.mjs';
const [command, ...args] = process.argv.slice(2),
  options = { tags: [] };
try {
  if (args.includes('--help') || command === 'help') {
    console.log("Usage: vitrina <check|doctor|snapshot|bake|build|metadata> --config config.json\nmetadata: --file PATH [--message TEXT] [--title TITLE] [--summary TEXT] [--tag TAG]... [--transcript PATH] [--analyze] [--out PATH]\nMetadata only prepares a proposal: review it before publishing. Text/PDF or supplied-transcript analysis sends the attached content to the configured agent/model; --transcript does not transcribe video. No upload or deployment command is implemented yet.");
    process.exit(0);
  }
  for (let i = 0; i < args.length; i++) {
    if (["--allow-degraded", "--analyze"].includes(args[i])) {
      options[args[i].slice(2)] = true;
      continue;
    }
    if (args[i] === '--tag' && args[i + 1]) {
      options.tags.push(args[++i]);
      continue;
    }
    if (
      !["--config", "--env", "--source", "--out", "--public-url", "--file", "--message", "--title", "--summary", "--transcript"].includes(
        args[i],
      ) ||
      !args[i + 1]
    )
      throw new Error("Invalid arguments");
    options[args[i].slice(2)] = args[++i];
  }
  if (!["check", "doctor", "snapshot", "bake", "build", "metadata"].includes(command)) {
    console.log(
      "Usage: vitrina <check|doctor|snapshot|bake|build|metadata> --config config.json [--env .env] [--source ID] [--out PATH] [--public-url URL] [--allow-degraded]\nmetadata: --file PATH [--message TEXT] [--title TITLE] [--summary TEXT] [--tag TAG]... [--transcript PATH] [--analyze] [--out PATH]",
    );
    process.exitCode = command && command !== 'help' ? 1 : 0;
  } else if (command === 'build') {
    if (options.source || options.env || options['public-url'] || options.allowDegraded || options.file || options.tags.length || options.analyze)
      throw new Error('Unsupported build option');
    console.log(JSON.stringify({ ok: true, ...(await buildInstallation({
      configPath: options.config || 'config.json',
      out: options.out || 'dist',
    })) }));
  } else if (command === 'metadata') {
    if (options.source || options.env || options['public-url'] || options.allowDegraded)
      throw new Error('Unsupported metadata option');
    console.log(JSON.stringify({ ok: true, ...(await generateMetadata({
      configPath: options.config || 'config.json', file: options.file,
      message: options.message, title: options.title, summary: options.summary,
      tags: options.tags, transcript: options.transcript, analyze: options.analyze,
      out: options.out,
    })) }));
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
