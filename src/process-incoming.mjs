// One-host cron runner and restartable publication ([VIT-52](../tickets/VIT-52.md), [VIT-54](../tickets/VIT-54.md)).
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, lstat, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, extname } from 'node:path';
import { readCommittedOKF } from './committed-okf.mjs';
import { loadOperatorConfig } from './operator.mjs';
import { atomicJSON } from './node-tools.mjs';
import { queueStore } from './queue-store.mjs';
import { folderBatch } from './import-folder.mjs';
import { digestPattern, fold, validateBatch } from './incoming.mjs';
import { convert, convertedName, fileDigest, transcribe, validateConversions } from './prepare-media.mjs';
import { concept, destination, indexEntry } from './upload.mjs';
import { buildIndex } from './indexer.mjs';
import { deploy, planDeploy } from './deploy.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const fingerprint = (data) => digest(JSON.stringify(data));
const encode = (value) => encodeURIComponent(value).replaceAll('(', '%28').replaceAll(')', '%29');
async function optional(file, fallback) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}
async function privateDir(path) {
  await mkdir(path, { mode: 0o700 }).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink() || info.mode & 0o022)
    throw new Error('Unsafe operator directory');
}
async function incomingPolicy(local) {
  const file = join(local, 'incoming.json');
  const info = await lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!info) return {};
  if (!info.isFile() || info.size > 64 * 1024) throw new Error('Unsafe .vitrina/incoming.json');
  const policy = JSON.parse(await readFile(file, 'utf8'));
  if (!policy || typeof policy !== 'object' || Array.isArray(policy))
    throw new Error('Expected object in .vitrina/incoming.json');
  validateConversions(policy.conversions);
  return policy;
}
function git(root, args, options = {}) {
  return execFileSync('git', args, {
    cwd: root,
    timeout: 30000,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    ...options,
  }).trim();
}

// Build the prospective tree in a private Git index, never the operator's staging area.
function makeCommit(root, dir, base, notes) {
  const temp = join(dir, 'index-' + randomUUID());
  const env = { ...process.env, GIT_INDEX_FILE: temp };
  git(root, ['read-tree', base], { env });
  for (const [path, body] of notes) {
    const blob = git(root, ['hash-object', '-w', '--stdin'], { input: body });
    git(root, ['update-index', '--add', '--cacheinfo', '100644', blob, 'library' + path], { env });
  }
  const tree = git(root, ['write-tree'], { env });
  return git(root, ['commit-tree', tree, '-p', base, '-m', 'Add incoming media']);
}

function payload(job, file) {
  return job.loose ? file.source : job.path + 'files/' + file.path + '.bin';
}

const originalPath = (dir, i, file) => join(dir, `original-${i}` + extname(file.path));

async function looseBatch(work, loose, store) {
  const pointer = join(work, 'loose.json');
  const pending = JSON.parse(await optional(pointer, 'null'));
  if (pending) return pending;
  if (!loose.length) return;
  const id = randomUUID(), path = 'loose:' + id;
  const dir = join(work, digest(path));
  await privateDir(dir);
  const files = [];
  for await (const staged of store.stage(loose.map(file => file.source))) {
    for (const [i, file] of loose.entries()) {
      const info = await store.snapshot(file.source, null, originalPath(dir, i, file), staged);
      files.push({ ...file, ...info });
    }
  }
  const marker = { version: 1, batchId: id, files };
  validateBatch(marker, id);
  return { parent: '/', path, id, loose: marker };
}

function planOutputs(files, job, config) {
  const outputs = new Set();
  return files.map((file) => {
    const path = convertedName(job.parent + file.path);
    destination(path, dirname(path), config);
    if (outputs.has(fold(path))) throw new Error('Converted output collision');
    outputs.add(fold(path));
    return { path, file };
  });
}

async function prepare({ files, job, dir, config, store, ledger, save, policy, activate }) {
  const plans = job.plans ?? planOutputs(files, job, config);
  if (!job.loose && !job.local) {
    await store.verifyTree(job.path, files);
    if (!ledger.prepared.length) {
      for await (const staged of store.stage(files.map(file => payload(job, file)))) {
        for (const [i, file] of files.entries())
          await store.snapshot(payload(job, file), file, originalPath(dir, i, file), staged);
      }
    }
  }
  const results = [];
  for (const [i, { path, file }] of plans.entries()) {
    const original = originalPath(dir, i, file);
    const saved = ledger.prepared[i];
    if (job.local) {
      if (!saved) await copyFile(join(job.local.source, file.path), original);
    } else if (activate) await store.snapshot(payload(job, file), file);
    if ((await fileDigest(original)) !== file.sha256) throw new Error('Archived original changed');
    const target = join(dir, `media-${i}-${randomUUID()}` + extname(path));
    const output = saved ? saved.output : await convert(original, file.path, target, policy.conversions);
    const sha256 = await fileDigest(output);
    if (saved && (saved.sha256 !== sha256 || saved.path !== path)) throw new Error('Prepared output changed');
    const transcript = join(dir, `transcript-${i}${policy.conversions ? '-' + sha256 : ''}.txt`);
    const needsTranscript = policy.whisper && /\.(?:mp4|wav|mp3|m4a|webm|ogg|flac)$/i.test(path);
    if (needsTranscript && (!saved || !saved.transcribed) && (await optional(transcript, null)) === null) {
      const text = await transcribe(output, join(dir, randomUUID()), policy.whisper);
      await writeFile(transcript, text, { flag: 'wx' });
    }
    const record = {
      path,
      output,
      sha256,
      bytes: (await stat(output)).size,
      transcribed: Boolean(needsTranscript),
    };
    ledger.prepared[i] = record;
    await save();
    if (needsTranscript && (await stat(transcript)).size > 4 * 2 ** 20) throw new Error('Review transcript size');
    results.push({ ...record, transcript: needsTranscript ? await readFile(transcript, 'utf8') : '' });
  }
  return results;
}

async function preflight(store, outputs) {
  const folders = new Map();
  for (const output of outputs) {
    let prefix = '/';
    const parts = output.path.slice(1).split('/');
    for (const [i, part] of parts.entries()) {
      if (!folders.has(prefix)) folders.set(prefix, await store.list(prefix));
      const matches = folders.get(prefix).filter((name) => fold(name.replace(/\/$/, '')) === fold(part));
      if (!matches.length) break;
      if (matches.length !== 1 || matches[0] !== part + '/' || i === parts.length - 1)
        throw new Error('Destination conflict: ' + output.path);
      prefix += part + '/';
    }
  }
}

function draftNotes(snapshot, outputs, config) {
  const edits = new Map();
  for (const { path, transcript } of outputs) {
    const sidecar = path + '.md';
    if (snapshot.read(sidecar)) throw new Error('Existing sidecar requires manual reconciliation');
    const title = basename(path, extname(path));
    edits.set(sidecar, concept(null, path, { title }, transcript));
    let folder = dirname(path),
      target = encode(basename(sidecar)),
      label = title;
    while (true) {
      const index = (folder === '/' ? '' : folder) + '/index.md';
      const before = edits.get(index) ?? snapshot.read(index)?.toString() ?? null;
      edits.set(index, indexEntry(before, index, target, label, config.site.name));
      if (folder === '/') break;
      label = basename(folder);
      target = encode(label) + '/';
      folder = dirname(folder);
    }
  }
  return [...edits];
}

function statusBytes(job, state, releaseId) {
  return Buffer.from(JSON.stringify({ version: 1, batchId: job.id, state, releaseId }));
}

async function retireQueue(ctx, job, files, markerText, ledger, save) {
  const { store, config, policy } = ctx;
  if (!store.prune || ledger.retired) return;
  if (ledger.policy !== fingerprint([config, policy])) throw new Error('Cleanup target changed');
  await store.refresh();
  await store.prune(files.map(file => payload(job, file)));
  if (!job.loose) {
    const entries = await store.list(job.path);
    if (entries.some(name => !['ready.json', 'status.json'].includes(name)))
      throw new Error('Unexpected contents in published batch; cleanup stopped');
    const removeMarker = async (name, bytes) => {
      const path = job.path + name;
      const etag = await store.snapshot(path, { bytes: bytes.length, sha256: digest(bytes) });
      await store.remote.removeOwned(path, etag);
    };
    if (entries.includes('status.json'))
      await removeMarker('status.json', statusBytes(job, 'published', ledger.release));
    // Keep the discovery marker until last. A lost response after this point
    // leaves only an empty UUID directory, recoverable via this receipt.
    ledger.retiring = true;
    await save();
    await removeMarker('ready.json', Buffer.from(markerText));
    await ctx.checkpoint('retire');
    await store.removeEmpty(job.path.slice(0, -1));
  }
  ledger.retired = true;
  delete ledger.retiring;
  await save();
}

async function resumeRetirement(work, store, partial, config, policy) {
  if (!store.removeEmpty) return;
  for (const path of [...partial]) {
    const file = join(work, digest(path), 'receipt.json');
    const ledger = JSON.parse(await optional(file, 'null'));
    if (!ledger?.retiring || !ledger.published || ledger.batchId !== basename(path) ||
        ledger.policy !== fingerprint([config, policy]) || (await store.list(path)).length) continue;
    await store.removeEmpty(path.slice(0, -1));
    ledger.retired = true;
    ledger.finished = true;
    delete ledger.retiring;
    await atomicJSON(file, ledger);
    partial.splice(partial.indexOf(path), 1);
  }
}

async function processJob(ctx, job) {
  const { root, work, config, store, policy, review, activate, configPath, operatorConfig, dist, checkpoint } =
    ctx;
  const { remote } = store;
  const dir = join(work, digest(job.path));
  await privateDir(dir);
  const file = join(dir, 'receipt.json');
  const browser = !job.loose && !job.local;
  const markerText = browser && await store.markerText(job.path + 'ready.json');
  const marker = job.local?.files ?? job.loose ?? JSON.parse(markerText);
  const files = job.local ? job.local.files : validateBatch(marker, job.id);
  const identity = fingerprint([job.path, marker]);
  const ledger = JSON.parse(await optional(file, 'null')) ?? {
    identity,
    parent: job.parent,
    batchId: job.id,
    files,
    prepared: [],
    sent: [],
  };
  if (ledger.identity !== identity) throw new Error('Batch identity changed');
  if (activate && !ctx.automatic && review !== ledger.review) return { state: 'not selected' };
  const save = () => atomicJSON(file, ledger);
  const status = (state, releaseId) =>
    browser && remote.writeMutable(job.path + 'status.json', statusBytes(job, state, releaseId));
  if (ledger.finished) {
    // Older automatic runs retained their manifests. Reviewed jobs retain
    // their payloads and have no removal record.
    if (!job.local && ctx.automatic && ledger.published && files.every(file =>
      ledger.removed?.includes(payload(job, file)) || ledger.removing === payload(job, file)))
      await retireQueue(ctx, job, files, markerText, ledger, save);
    return { state: 'published', releaseId: ledger.release, paths: ledger.prepared.map(item => item.path) };
  }
  if (!ledger.published) {
    if (ledger.approved && !activate) return { state: 'resume required', review: ledger.approved, receipt: file };
    const conversions = fingerprint(policy.conversions ?? {});
    if ((ledger.conversions ?? fingerprint({})) !== conversions) {
      if (ledger.approved) throw new Error('Approved conversion policy changed; restore it to resume');
      ledger.prepared = [];
      delete ledger.review;
    }
    ledger.conversions = conversions;
    await save();
    await status('processing');
    const outputs = await prepare({ ...ctx, files, job, dir, ledger, save });
    const prior = await remote.read(config.site.basePath + 'index.html');
    const priorHash = prior && digest(prior);
    const snapshot = readCommittedOKF(root);
    if (snapshot.dirty || git(root, ['diff', '--cached', '--name-only']))
      throw new Error('Clean library and Git index required');
    if (!ledger.approved) {
      await preflight(store, outputs);
      ledger.base = snapshot.okfCommit;
      ledger.previous = priorHash;
      ledger.notes = draftNotes(snapshot, outputs, config);
      ledger.policy = fingerprint([config, policy]);
      ledger.review = fingerprint([identity, ledger.base, priorHash, outputs, ledger.notes, ledger.policy]);
      await save();
      if (!activate || (!ctx.automatic && review !== ledger.review)) {
        await status('awaiting review');
        if (activate) throw new Error('Review expired: Git, release, policy or prepared data changed');
        return { state: 'awaiting review', review: ledger.review, receipt: file };
      }
      ledger.approved = ledger.review;
      ledger.commit = makeCommit(root, dir, ledger.base, ledger.notes);
      await save();
      // Pin the exact loose inputs only once publication can start. Before
      // this point operators can fix invalid files and rescan the queue.
      if (job.loose) await atomicJSON(join(work, 'loose.json'), job);
    }
    if (!activate || (!ctx.automatic && ledger.approved !== review))
      return { state: 'awaiting review', review: ledger.approved, receipt: file };
    if (
      ledger.approved !==
      fingerprint([identity, ledger.base, ledger.previous, outputs, ledger.notes, fingerprint([config, policy])])
    )
      throw new Error('Approved inputs changed');
    if (![ledger.base, ledger.commit].includes(snapshot.okfCommit)) throw new Error('Git base changed');
    if (priorHash !== ledger.previous && priorHash !== ledger.target) throw new Error('Active release changed');
    for (const output of outputs) {
      if (!ledger.sent.includes(output.path)) {
        if (ledger.writing !== output.path) {
          await preflight(store, [output]);
          ledger.writing = output.path;
          await save();
        }
        if (remote.upload) await remote.upload(output.path, output.output, output.sha256);
        else
          await remote.writeImmutable(output.path, output.output).catch((error) => {
            // A lost write acknowledgement is reconciled by the digest check below.
            if (error.code !== 'EEXIST') throw error;
          });
      }
      await store.snapshot(output.path, output);
      if (!ledger.sent.includes(output.path)) {
        ledger.sent.push(output.path);
        await save();
        await checkpoint('transfer');
      }
    }
    if (snapshot.okfCommit === ledger.base) {
      if (git(root, ['rev-parse', 'HEAD']) !== ledger.base) throw new Error('Git moved');
      git(root, ['merge', '--ff-only', ledger.commit]);
      await checkpoint('commit');
    }
    if (!ledger.release) {
      const result = await buildIndex(configPath, join(dist, 'data'), {
        operatorConfig, committedOKF: true, requiredPaths: outputs.map(output => output.path),
      });
      if (result.okfCommit !== ledger.commit || result.dirtyOKF) throw new Error('Index input changed');
      const plan = await planDeploy(configPath, dist, { operatorConfig });
      ledger.release = result.release;
      ledger.target = digest(plan.bootstrap);
      await save();
      await checkpoint('index');
    }
    const plan = await planDeploy(configPath, dist, { operatorConfig });
    if (
      plan.dataId !== ledger.release ||
      digest(plan.bootstrap) !== ledger.target ||
      plan.okf.okfCommit !== ledger.commit
    )
      throw new Error('Release staging changed');
    const active = await remote.read(plan.entryPoint);
    if ((active && digest(active)) !== ledger.target) {
      if ((active && digest(active)) !== ledger.previous) throw new Error('Release base changed');
      await deploy(configPath, dist, {
        operatorConfig,
        apply: true,
        activate: true,
        expectedEntryHash: ledger.previous,
      });
      await checkpoint('activation');
    }
    const published = await remote.read(plan.entryPoint);
    if (!published || digest(published) !== ledger.target) throw new Error('Activation not verified');
    for (const item of plan.entries) {
      const bytes = await remote.read(item.remote);
      if (!bytes || digest(bytes) !== item.digest) throw new Error('Published release verification failed');
    }
    ledger.published = true;
    await save();
  }
  // The reviewed worker retains payloads. Automatic processing keeps the local archive.
  if (ctx.automatic && !job.local) {
    if (ledger.policy !== fingerprint([config, policy])) throw new Error('Cleanup target changed');
    await store.refresh();
    for (const [i, input] of files.entries()) {
      const path = payload(job, input);
      if (ledger.removed?.includes(path)) continue;
      const folder = dirname(path) + '/';
      if (ledger.removing === path && !(await store.list(folder)).includes(basename(path))) {
        (ledger.removed ??= []).push(path);
        await save();
        continue;
      }
      if (await fileDigest(originalPath(dir, i, input)) !== input.sha256) throw new Error('Archived original changed');
      await store.snapshot(ledger.prepared[i].path, ledger.prepared[i]);
      ledger.removing = path;
      await save();
      const etag = await store.snapshot(path, input);
      await remote.removeOwned(path, etag);
      (ledger.removed ??= []).push(path);
      await save();
    }
  }
  await status('published', ledger.release);
  await checkpoint('cleanup');
  if (ctx.automatic && !job.local) await retireQueue(ctx, job, files, markerText, ledger, save);
  ledger.finished = true;
  await save();
  return { state: 'published', releaseId: ledger.release, paths: ledger.prepared.map(item => item.path) };
}

// The subaccount is already jailed to the library. Don't append the parent
// account's remote path or offer its SSH identities to the subaccount.
async function withQueueSource(root, storage, base, run) {
  const identity = join(root, 'storagebox-subvolume-key');
  const info = await lstat(identity).catch(error => {
    if (error.code === 'ENOENT') throw new Error('Missing storagebox-subvolume-key beside config.json; refusing parent SSH access');
    throw error;
  });
  if (!info.isFile() || /[\r\n]|\$\{/.test(identity)) throw new Error('Unsafe Storage Box identity file');
  const { hostname, pathname } = new URL(storage.url);
  const account = /^(u\d+-sub\d+)\.your-storagebox\.de$/.exec(hostname);
  if (!account || pathname !== '/') throw new Error('Subvolume key requires a Storage Box subaccount root');

  // Keep the account out of argv and let OpenSSH read the private key directly.
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-ssh-'));
  try {
    const file = join(dir, 'config');
    const path = identity.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%');
    await writeFile(file, `Host vitrina-subvolume
  HostName ${hostname}
  User ${account[1]}
  Port ${base.sshPort}
  IdentityFile "${path}"
  IdentitiesOnly yes
  IdentityAgent none
  PreferredAuthentications publickey
  BatchMode yes
  ConnectTimeout 8
`, { mode: 0o600 });
    return await run({
      source: 'vitrina-subvolume:',
      ssh: `ssh -F "${file.replaceAll('"', '""')}"`,
      sshConfig: file,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function processIncoming({
  configPath = 'config.json',
  operatorConfig,
  apply = false,
  activate = false,
  review,
  automatic = false,
  importFolder,
  checkpoint = async () => {},
} = {}) {
  if (automatic) activate = apply;
  if (!automatic && activate && (!apply || !digestPattern.test(review)))
    throw new Error('Activation requires --apply --review DIGEST');
  const { root, config, baseStorage } = await loadOperatorConfig(configPath, operatorConfig);
  if (!config.site.basePath) throw new Error('Incoming requires site.basePath');
  const context = { root, config, configPath, operatorConfig, apply, activate, review, automatic, checkpoint };
  if (importFolder) {
    if (!automatic) throw new Error('Folder import requires automatic publication');
    context.job = await folderBatch(importFolder, config);
    context.job.plans = planOutputs(context.job.local.files, context.job, config);
  }
  const run = source => processQueue(context, source);
  if (automatic && config.operator?.storage?.type === 'webdav' && baseStorage?.type === 'rsync')
    return withQueueSource(root, config.operator.storage, baseStorage, run);
  return run();
}

async function processQueue(context, source) {
  const { root, config, apply, activate, review, automatic } = context;
  const store = await queueStore(config, root, source);
  if (!apply && !context.job) return store.discover(automatic);
  const local = join(root, '.vitrina'),
    work = join(local, 'incoming'),
    lock = join(work, 'lock');
  if (!apply) {
    const { job } = context;
    await incomingPolicy(local);
    const plans = job.plans;
    await store.refresh();
    await preflight(store, plans);
    return {
      state: 'dry-run', collection: job.parent, skipped: job.local.skipped,
      files: plans.map(({ file, path }) => ({ source: file.path, destination: path, bytes: file.bytes })),
    };
  }
  await privateDir(local);
  await privateDir(work);
  await mkdir(lock, { mode: 0o700 }).catch(() => {
    throw new Error('Incoming locked; verify prior run before removing stale lock');
  });
  try {
    const policy = await incomingPolicy(local);
    if (context.job) {
      const { job } = context;
      const dist = join(root, 'dist');
      const viewer = JSON.parse(await readFile(join(dist, 'config.json'), 'utf8'));
      if (viewer.site?.basePath !== config.site.basePath || viewer.site?.caseCollection !== config.site.caseCollection)
        throw new Error('Prepare the matching viewer in dist/ before importing');
      await store.refresh();
      const result = await processJob({ ...context, store, work, policy, dist }, job);
      return { ...result, collection: job.parent, skipped: job.local.skipped };
    }
    const { jobs, unmanaged, partial, loose } = await store.discover(automatic);
    if (automatic) {
      await resumeRetirement(work, store, partial, config, policy);
      const job = await looseBatch(work, loose, store);
      if (job) jobs.unshift(job);
    }
    const results = [];
    for (const job of jobs) {
      try {
        const result = await processJob(
          {
            ...context,
            work,
            store,
            policy,
            dist: join(root, 'dist'),
          },
          job,
        );
        results.push({ path: job.path, ...result });
        if (job.loose) await rm(join(work, 'loose.json'));
      } catch (error) {
        if (!job.loose && !automatic) await store.remote
          .writeMutable(
            job.path + 'status.json',
            Buffer.from(
              JSON.stringify({
                version: 1,
                batchId: job.id,
                state: 'failed',
                reason: 'operator-review',
              }),
            ),
          )
          .catch(() => {});
        results.push({ path: job.path, state: 'failed', error: error.message });
        if (activate) break;
      }
    }
    if (!automatic && activate && !results.some((job) => job.state !== 'not selected'))
      throw new Error('No matching batch; prepare and review again');
    return { results, partial, unmanaged };
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}
