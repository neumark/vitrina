#!/usr/bin/env node
// Packaged operator CLI; never sources .env ([VIT-6](../tickets/VIT-6.md), [VIT-8](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-8.md)).
import { readInstallation, snapshot, bake } from "../src/node-tools.mjs";
import { loadCatalog } from "../src/catalog.mjs";
import { buildInstallation } from '../src/build.mjs';
import { generateMetadata } from '../src/metadata.mjs';
import { planUpload, applyUpload } from '../src/upload.mjs';
import { buildIndex, physicalInventory } from '../src/indexer.mjs';
import { loadOperatorConfig } from '../src/operator.mjs';
import { boxIdentity, withStorageBox } from '../src/storagebox.mjs';
import { deleteCollection } from '../src/delete-collection.mjs';
import { reviewedApply } from '../src/cli-review.mjs';
import { processIncoming } from '../src/process-incoming.mjs';
import { deploy, rollback } from '../src/deploy.mjs';
import { prepareViewer } from '../src/viewer-release.mjs';
import { installSkills } from '../src/install-skills.mjs';
import { inspectInstance, scaffoldInstance, refreshInstance } from '../src/instance.mjs';
import { readFile } from 'node:fs/promises';
import { upgradeInstance } from '../src/upgrade.mjs';
import { launchAdmin } from '../src/admin-server.mjs';
const [command, ...args] = process.argv.slice(2),
  options = { tags: [] };
try {
  if (args.includes('--help') || command === 'help') {
    console.log("delete-collection --directory /collection [--dry-run | --apply [--review DIGEST]]: preview or archive and remove a collection, commit OKF and publish the updated catalog.");
    console.log("Deletion and deploy/rollback with --require-review: --apply prompts in a terminal. For automation, pass --apply --review DIGEST from the preview.");
    console.log("import-folder FOLDER --directory /parent [--name COLLECTION] [--dry-run | --apply] [--config config.json] [--operator-config PATH]: preview a local collection; --apply converts, commits, indexes and publishes it live.");
    console.log("process-uploads (alias: process-incoming) [--dry-run] [--config config.json] [--operator-config PATH]: publish ready batches and loose uploads, then remove verified queue payloads.");
    console.log("incoming [--apply [--activate --review DIGEST]]: scan, prepare for review, or publish one approved incoming batch.");
    console.log("Usage: vitrina <check|doctor|snapshot|bake|build|metadata|upload|index|deploy|rollback> --config config.json [--base-url URL] [--operator-config PATH for operator commands]\nmetadata: --file PATH [--message TEXT] [--title TITLE] [--summary TEXT] [--tag TAG]... [--transcript PATH] [--analyze|--no-agent] [--out PATH]\nupload: --proposal PATH --directory /collection/path [--apply]. Dry run by default; --apply transfers media and stages local OKF, not remote metadata.\nindex: [--out dist/data] [--dry-run]. Inventories physical storage and builds local release assets only.\ndeploy: [--out dist] [--app-path /vitrina/] [--apply] [--activate]. Dry run by default; --apply stages immutable assets, and --apply --activate also switches the live entry point last.\nrollback: --app-id HEX24 [--apply]. Verifies a retained release before explicitly switching the live entry back.\nOperator commands read ignored .vitrina/operator.json when present, or an explicit --operator-config file. Review metadata before publishing; --transcript does not transcribe video.");
    console.log("index --committed-okf: read from the committed library tree and record the commit, tree and scan time in SQLite.\nprepare-viewer --config config.json --out NEW_DIR: stage the checksum-pinned viewer archive without compiling.");
    console.log("install-skills [--config config.json] [--dry-run]: install the packaged instance skills.");
    console.log("init --directory PATH --settings FILE [--apply]: preview or create an instance.\nadopt --directory PATH: inspect an instance without changing it.\nrefresh [--config config.json] [--out dist]: prepare a committed SQLite catalog.");
    console.log("upgrade [--to X.Y.Z] [--config config.json] [--out dist] [--operator-config PATH] [--dry-run]: install a published release, prepare its viewer and index, and preview the deployment. Never uploads or activates.");
    console.log("install|admin [--directory PATH] [--bundle-ref COMMIT] [--base-url URL] [--origin HOST] [--read-only]: open the immediately.run wizard.");
    process.exit(0);
  }
  for (let i = 0; i < args.length; i++) {
    if (command === 'delete-collection' && args[i].startsWith('/') && !options.directory) {
      options.directory = args[i];
      continue;
    }
    if (command === 'import-folder') {
      if (!args[i].startsWith('-') && !options.folder) {
        options.folder = args[i];
        continue;
      }
      if (['--directory', '--name', '--config', '--operator-config'].includes(args[i])) {
        const key = args[i].slice(2);
        if (options[key] || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Invalid ${args[i]}`);
        options[key] = args[++i];
        continue;
      }
      if (!['--dry-run', '--apply'].includes(args[i])) throw new Error('Unsupported import-folder option');
    }
    if (args[i] === '--read-only' && command === 'admin') {
      options['read-only'] = true;
      continue;
    }
    if (args[i] === '--require-review' && ['deploy', 'rollback'].includes(command)) {
      options['require-review'] = true;
      continue;
    }
    if (args[i] === '--committed-okf' && command === 'index') {
      options['committed-okf'] = true;
      continue;
    }
    if (["--allow-degraded", "--analyze", "--no-agent", "--apply", "--dry-run", "--activate"].includes(args[i])) {
      options[args[i].slice(2)] = true;
      continue;
    }
    if (args[i] === '--tag' && args[i + 1]) {
      options.tags.push(args[++i]);
      continue;
    }
    if (
      !["--config", "--env", "--source", "--out", "--public-url", "--base-url", "--file", "--message", "--title", "--summary", "--transcript", "--proposal", "--directory", "--app-path", "--operator-config", "--app-id",
        ...(command === 'init' ? ['--settings', '--package'] : []),
        ...(command === 'upgrade' ? ['--to', '--package'] : []),
        ...(['install', 'admin'].includes(command) ? ['--bundle-ref', '--package', '--origin'] : []),
        ...(['deploy', 'rollback', 'incoming', 'delete-collection'].includes(command) ? ['--review'] : [])].includes(
        args[i],
      ) ||
      !args[i + 1]
    )
      throw new Error("Invalid arguments");
    options[args[i].slice(2)] = args[++i];
  }
  if (command === 'delete-collection') {
    if (!options.directory || (options.apply && options['dry-run']) || options.tags.length ||
        Object.keys(options).some(key => !['config', 'operator-config', 'directory', 'apply', 'review', 'dry-run', 'tags'].includes(key)))
      throw new Error('Usage: vitrina delete-collection --directory /collection [--apply [--review DIGEST]]');
    const result = await reviewedApply(command, options, (apply, review) => deleteCollection({
      configPath: options.config, operatorConfig: options['operator-config'], directory: options.directory,
      apply, review,
    }));
    console.log(JSON.stringify(result, null, 2));
  } else if (command === 'import-folder') {
    if (!options.folder || !options.directory || (options.apply && options['dry-run']))
      throw new Error('Usage: vitrina import-folder FOLDER --directory /parent [--name COLLECTION] [--dry-run | --apply]');
    const result = await processIncoming({
      configPath: options.config, operatorConfig: options['operator-config'], automatic: true, apply: options.apply,
      importFolder: { folder: options.folder, directory: options.directory, name: options.name },
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === 'process-incoming' || command === 'process-uploads') {
    if (Object.keys(options).some(key => !['config', 'operator-config', 'dry-run', 'tags'].includes(key)) || options.tags.length)
      throw new Error(`Unsupported ${command} option`);
    const result = await processIncoming({ configPath: options.config, operatorConfig: options['operator-config'],
      automatic: true, apply: !options['dry-run'] });
    console.log(JSON.stringify(result, null, 2));
    if (result.results?.some(job => job.state === 'failed')) process.exitCode = 1;
  } else if (command === 'incoming') {
    if (Object.keys(options).some(key=>!['config','operator-config','apply','activate','review','dry-run','tags'].includes(key)) ||
        options.tags.length || (options.apply && options['dry-run'])) throw new Error('Unsupported incoming option');
    const result = await processIncoming({configPath:options.config,operatorConfig:options['operator-config'],
      apply:options.apply,activate:options.activate,review:options.review});
    console.log(JSON.stringify(result));
    if (result.results?.some(job=>job.state==='failed')) process.exitCode=1;
  } else if (!["check", "doctor", "snapshot", "bake", "build", "prepare-viewer", "install-skills", "init", "adopt", "refresh", "upgrade", "install", "admin", "metadata", "upload", "index", "deploy", "rollback"].includes(command)) {
    console.log(
      "Usage: vitrina <check|doctor|snapshot|bake|build|metadata|upload|index|deploy|rollback> --config config.json\nmetadata: --file PATH [--message TEXT] [--tag TAG]... [--transcript PATH] [--out PATH]\nupload: --proposal PATH --directory /collection/path [--apply] (media and local OKF staging)\nindex: [--out dist/data] [--dry-run] (local release)\ndeploy: [--out dist] [--app-path /vitrina/] [--apply] [--activate] (stage immutable assets; activation requires explicit flags)\nrollback: --app-id HEX24 [--apply] (verified previous entry)",
    );
    process.exitCode = command && command !== 'help' ? 1 : 0;
  } else if (command === 'install' || command === 'admin') {
    if (options.tags.length || Object.keys(options).some(key => !['directory', 'bundle-ref', 'base-url', 'package', 'read-only', 'origin', 'tags'].includes(key)))
      throw new Error('Unsupported wizard option');
    await launchAdmin({
      mode: command, directory: options.directory || (command === 'install' ? 'vitrina-instance' : process.cwd()),
      revision: options['bundle-ref'] || process.env.VITRINA_ADMIN_BUNDLE_REF,
      host: options.origin,
      baseURL: options['base-url'], packageArchive: options.package, readOnly: Boolean(options['read-only']),
    });
  } else if (command === 'init') {
    if (!options.directory || !options.settings || options.tags.length ||
      Object.keys(options).some(key => !['directory', 'settings', 'package', 'apply', 'tags'].includes(key)))
      throw new Error('init requires --directory and --settings; add --apply to create the instance');
    const settings = JSON.parse(await readFile(options.settings, 'utf8'));
    console.log(JSON.stringify({ ok: true, ...(await scaffoldInstance(options.directory, settings, { apply: Boolean(options.apply), packageArchive: options.package })) }));
  } else if (command === 'adopt') {
    if (!options.directory || options.tags.length || Object.keys(options).some(key => !['directory', 'tags'].includes(key)))
      throw new Error('adopt requires --directory');
    console.log(JSON.stringify({ ok: true, ...(await inspectInstance(options.directory)) }));
  } else if (command === 'refresh') {
    if (Object.keys(options).some(key => !['config', 'out', 'tags'].includes(key)) || options.tags.length)
      throw new Error('refresh accepts only --config and --out');
    console.log(JSON.stringify({ ok: true, ...(await refreshInstance(process.cwd(), { configPath: options.config, out: options.out })) }));
  } else if (command === 'upgrade') {
    if (Object.keys(options).some(key => !['config', 'out', 'operator-config', 'to', 'package', 'dry-run', 'tags'].includes(key)) || options.tags.length || (options.to && options.package))
      throw new Error('upgrade accepts only --to or --package, --config, --out, --operator-config and --dry-run');
    console.log(JSON.stringify({ ok: true, ...(await upgradeInstance({
      configPath: options.config, out: options.out, operatorConfig: options['operator-config'],
      to: options.to, packageArchive: options.package, dryRun: Boolean(options['dry-run']),
      progress: message => console.error(message + '…'),
    })) }));
  } else if (command === 'install-skills') {
    if (Object.keys(options).some(key => !['config', 'dry-run', 'tags'].includes(key)) || options.tags.length)
      throw new Error('install-skills accepts only --config and --dry-run');
    console.log(JSON.stringify({ ok: true, ...(await installSkills({ configPath: options.config, dryRun: Boolean(options['dry-run']) })) }));
  } else if (command === 'prepare-viewer') {
    if (Object.keys(options).some(key => !['config', 'out', 'tags'].includes(key)) || options.tags.length)
      throw new Error('prepare-viewer accepts only --config and --out');
    console.log(JSON.stringify({ ok: true, ...(await prepareViewer({ configPath: options.config, out: options.out })) }));
  } else if (command === 'build') {
    if (options.source || options.env || options['public-url'] || options.allowDegraded || options.file || options.tags.length || options.analyze || options['operator-config'])
      throw new Error('Unsupported build option');
    console.log(JSON.stringify({ ok: true, ...(await buildInstallation({
      configPath: options.config || 'config.json',
      out: options.out || 'dist',
    })) }));
  } else if (command === 'metadata') {
    if (options.source || options.env || options['public-url'] || options.allowDegraded)
      throw new Error('Unsupported metadata option');
    console.log(JSON.stringify({ ok: true, ...(await generateMetadata({
      configPath: options.config || 'config.json', operatorConfig: options['operator-config'], file: options.file,
      message: options.message, title: options.title, summary: options.summary,
      tags: options.tags, transcript: options.transcript, analyze: options.analyze, noAgent: options['no-agent'],
      out: options.out,
    })) }));
  } else if (command === 'upload') {
    if (!options.proposal || !options.directory || options.source || options.env || options['public-url'] || options.allowDegraded || options.out || options.tags.length || options.analyze)
      throw new Error('upload requires --proposal and --directory');
    const input = { configPath: options.config || 'config.json', operatorConfig: options['operator-config'], proposalPath: options.proposal, directory: options.directory, file: options.file, transcript: options.transcript };
    if (options.apply) console.log(JSON.stringify({ ok: true, ...(await applyUpload(input)) }));
    else {
      const plan = await planUpload(input);
      console.log(JSON.stringify({ ok: true, dryRun: true, media: plan.path, bytes: plan.bytes, localNotes: plan.edits.filter(e => e.before !== e.after).map(e => e.path), storage: plan.storage?.type || 'unconfigured', metadataPublished: false }));
    }
  } else if (command === 'index') {
    if (options.source || options.env || options['public-url'] || options['base-url'] || options.apply || options.file || options.proposal || options.directory || options.tags.length || options.analyze || options['no-agent'])
      throw new Error('Unsupported index option');
    console.log(JSON.stringify({ ok: true, ...(await buildIndex(options.config || 'config.json', options.out || 'dist/data', { dryRun: Boolean(options['dry-run']), operatorConfig: options['operator-config'], committedOKF: true })) }));
  } else if (command === 'deploy') {
    if (options.source || options.env || options['public-url'] || options['base-url'] || options.file || options.proposal || options.directory || options.tags.length || options.analyze || options['no-agent'] || (options.apply && options['dry-run']))
      throw new Error('Unsupported deploy option');
    const result = await reviewedApply(command, options, (apply, expectedReview) => deploy(options.config || 'config.json', options.out || 'dist', {
      appPath: options['app-path'], apply, activate: Boolean(options.activate),
      operatorConfig: options['operator-config'], expectedReview, requireReview: options['require-review'],
    }));
    console.log(JSON.stringify({ ok: true, ...result }));
  } else if (command === 'rollback') {
    if (!options['app-id'] || options.env || options.source || options.out || options.file || options.proposal || options.directory || options['app-path'] || options.activate || options.tags.length || (options.apply && options['dry-run']))
      throw new Error('rollback requires --app-id and optional --apply');
    const result = await reviewedApply(command, options, (apply, expectedReview) => rollback(options.config || 'config.json', options['app-id'], {
      apply, operatorConfig: options['operator-config'], expectedReview, requireReview: options['require-review'],
    }));
    console.log(JSON.stringify({ ok: true, ...result }));
  } else {
    const operator = await loadOperatorConfig(options.config || 'config.json', options['operator-config']);
    const storage = operator.config.operator?.storage;
    if (storage?.type === 'storagebox') {
      if (command === 'check') {
        await boxIdentity(storage, operator.root);
        console.log(JSON.stringify({ ok: true, message: 'Valid configuration and private key file. No requests made.' }));
      } else if (command === 'doctor') {
        const files = await withStorageBox(storage, operator.root, async remote => {
          await remote.read((operator.config.site.basePath ?? '/') + 'index.html');
          return physicalInventory(operator.config, operator.root);
        });
        console.log(JSON.stringify({ ok: true, items: files.length, diagnostics: [] }));
      } else throw new Error('For Storage Box, use index instead of legacy HTTP snapshot or bake');
    } else await httpCommand();
  }
} catch (e) {
  console.error(JSON.stringify({ ok: false, error: e.message }));
  process.exitCode = 1;
}

async function httpCommand() {
    const { config, configURL, fetcher } = await readInstallation(
      options.config || "config.json",
      options.env,
      options['base-url'] || (command === 'check' ? 'https://offline.invalid/' : undefined),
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
