// Selects the immutable OKF input used by index and publish ([VIT-41](../tickets/VIT-41.md)).
import { execFileSync } from 'node:child_process';
import { key } from './core.mjs';

const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const noteLimit = 8 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

export function readCommittedOKF(root, expected) {
  const git = (args, maxBuffer = 16 * 1024 * 1024) => execFileSync('git', args, {
    cwd: root, maxBuffer, timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const revision = spec => {
    const id = git(['rev-parse', '--verify', spec]).toString().trim();
    if (!objectId.test(id)) throw new Error('Invalid Git object ID for OKF');
    return id;
  };
  const prefix = git(['rev-parse', '--show-prefix']).toString().trimEnd();
  const head = revision('HEAD^{commit}'), headTree = revision(`${head}:${prefix}library`);
  const commit = expected?.okfCommit ?? head;
  if (!objectId.test(commit) || revision(`${commit}^{commit}`) !== commit) throw new Error('Invalid indexed OKF commit');
  const tree = revision(`${commit}:${prefix}library`);
  if (expected && (expected.okfTree !== tree || headTree !== tree))
    throw new Error('Committed OKF changed since indexing; prepare a new release');
  const files = new Map();
  for (const entry of utf8.decode(git(['ls-tree', '--full-tree', '-r', '-z', '-l', tree])).split('\0').filter(Boolean)) {
    const record = /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t([\s\S]+)$/.exec(entry);
    if (!record) throw new Error('Committed library must contain regular Markdown files only');
    const [, id, size, name] = record;
    const path = key('/' + name);
    if (path !== '/' + name || !name.endsWith('.md') || name.split('/').some(part => part === 'incoming' || part.startsWith('.')) || Number(size) > noteLimit)
      throw new Error('Invalid committed OKF Markdown path or size: ' + path);
    files.set(path, id);
  }
  if (!files.has('/index.md')) throw new Error('Commit library/index.md before indexing');

  const dirty = git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', 'library']).length > 0;
  return {
    okfCommit: commit, okfTree: tree, dirty, paths: [...files.keys()],
    read(path) {
      const id = files.get(path);
      return id ? git(['cat-file', 'blob', id], noteLimit) : null;
    },
  };
}
