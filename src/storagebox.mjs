// One verified subvolume identity for both OpenSSH SFTP and rsync.
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { key } from './core.mjs';
import { sftp } from './sftp.mjs';
import { fileDigest } from './prepare-media.mjs';

const exec = promisify(execFile);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function boxIdentity(storage, root) {
  const identity = resolve(root, storage.identityFile);
  if (/[\r\n]|\$\{/.test(identity)) throw new Error('Unsafe Storage Box identity path');
  const info = await lstat(identity).catch(() => {
    throw new Error('Missing storagebox-subvolume-key or configured Storage Box identity file');
  });
  if (!info.isFile() || (info.mode & 0o077)) throw new Error('Storage Box key must be a private regular file (chmod 600)');
  return identity;
}

export async function withBoxConnection(storage, root, run) {
  const account = /^(u\d+-sub\d+)\.your-storagebox\.de$/.exec(storage.host);
  if (!account || !Number.isInteger(storage.sshPort) || storage.sshPort < 1 || storage.sshPort > 65535)
    throw new Error('Storage Box requires a subaccount host and valid SSH port');
  const identity = await boxIdentity(storage, root);
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-ssh-'));
  try {
    const file = join(dir, 'config');
    const path = identity.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%');
    await writeFile(file, `Host vitrina-subvolume
  HostName ${storage.host}
  User ${account[1]}
  Port ${storage.sshPort}
  IdentityFile "${path}"
  IdentitiesOnly yes
  IdentityAgent none
  PreferredAuthentications publickey
  StrictHostKeyChecking yes
  BatchMode yes
  ConnectTimeout 8
  ServerAliveInterval 15
  ServerAliveCountMax 3
`, { mode: 0o600 });
    return await run({
      source: 'vitrina-subvolume:',
      ssh: `ssh -F "${file.replaceAll('"', '""')}"`,
      sshConfig: file,
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// A literal file list keeps contributor filenames out of the remote shell.
export async function* download(connection, paths, limit) {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-incoming-'));
  try {
    const list = join(dir, 'paths'), dest = join(dir, 'data');
    await mkdir(dest);
    await writeFile(list, paths.map(path => '.' + key(path)).join('\n') + '\n');
    await exec('rsync', [
      '-t', '--files-from=' + list, '--max-size=' + limit, '-e',
      connection.ssh, '--', connection.source, dest + '/',
    ], { timeout: 1800000 }).catch(() => { throw new Error('Rsync download failed'); });
    for (const path of paths) {
      if (!(await lstat(join(dest, path))).isFile()) throw new Error('Missing or unsafe rsync payload');
    }
    yield dest;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export function withStorageBox(storage, root, run) {
  return withBoxConnection(storage, root, async connection => {
    const client = await sftp(connection.sshConfig);
    try { return await run(boxTransport(connection, client)); }
    finally { client.close(); }
  });
}

function boxTransport(connection, client) {
  async function info(path, create = false) {
    let parent = '';
    for (const segment of key(path).slice(1).split('/').slice(0, -1)) {
      parent += '/' + segment;
      const entry = await client.info(parent);
      if (!entry && create) await client.mkdir(parent);
      else if (!entry) return null;
      else if (!entry.directory) throw new Error('Not a Storage Box directory: ' + parent);
    }
    return client.info(path);
  }
  async function read(path) {
    const entry = await info(path);
    if (!entry) return null;
    if (entry.directory) throw new Error('Expected a file: ' + path);
    return client.read(path, entry.size);
  }
  async function hash(path) {
    const entry = await info(path);
    if (!entry) return null;
    if (entry.directory) throw new Error('Expected a file: ' + path);
    if (entry.size <= 1024 * 1024) return digest(await client.read(path, entry.size));
    for await (const dir of download(connection, [path], entry.size)) return await fileDigest(join(dir, path));
  }
  async function publish(path, source, replace, expected) {
    const before = await info(path, true);
    if (before?.directory || (before && !replace)) throw new Error('Storage Box destination exists: ' + path);
    // Only the random ASCII staging name enters rsync's remote argument.
    const temp = '/.vitrina-' + randomUUID() + '.uploading';
    const bytes = Buffer.isBuffer(source);
    const wanted = expected ?? (bytes ? digest(source) : await fileDigest(source));
    let staged = false;
    try {
      if (bytes) await client.create(temp, source);
      else await exec('rsync', ['-t', '--ignore-existing', '-e', connection.ssh, '--',
        resolve(source), connection.source + temp.slice(1)], { timeout: 1800000 })
        .catch(() => { throw new Error('Storage Box rsync upload failed'); });
      staged = true;
      if (await hash(temp) !== wanted) throw new Error('Storage Box staging verification failed');
      await client.promote(temp, path, replace);
      if (replace) staged = false;
    } finally { if (staged) await client.remove(temp); }
  }
  return {
    connection, read, hash,
    writeImmutable: (path, source) => publish(path, source, false),
    writeMutable: (path, bytes) => publish(path, bytes, true),
    async upload(path, file, expected) {
      const existing = await hash(path);
      if (existing === null) await publish(path, file, false, expected);
      else if (existing !== expected) throw new Error('Existing media differs');
    },
    async removeOwned(path, expected) {
      if (expected && await hash(path) !== expected) throw new Error('Storage Box file changed before cleanup');
      if (!(await info(path))) return;
      await client.remove(path);
    },
    async removeEmpty(path) {
      if (!(await info(path))?.directory) throw new Error('Expected an empty Storage Box directory');
      await client.rmdir(path);
    },
  };
}
