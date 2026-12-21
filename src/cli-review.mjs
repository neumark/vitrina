import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';

const label = value => JSON.stringify(stripVTControlCharacters(value)).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '');

function summary(command, plan) {
  if (command === 'delete-collection') {
    const notes = plan.files.filter(file => file.path.endsWith('.md')).length;
    const bytes = plan.files.reduce((sum, file) => sum + file.bytes, 0);
    return [
      `Collection: ${label(plan.collection)}`,
      `Media files: ${plan.files.length - notes}`,
      `Metadata files: ${notes}`,
      `Total size: ${bytes.toLocaleString('en-US')} bytes`,
      `Local backup: .vitrina/deleted/`,
      `Git: remove ${plan.removeNotes.length} notes and update ${plan.updateNotes.length} indexes.`,
      'Delete this collection and republish the website?',
    ];
  }
  const lines = [`Viewer release: ${plan.appId}`, `Catalog: ${plan.dataId}`];
  if (plan.entryPoint) lines.push(`Live entry point: ${label(plan.entryPoint)}`);
  if (command === 'rollback') return [...lines, 'Switch the live website to this retained release?'];
  return [...lines, `Assets to upload: ${plan.paths.length}`, `Metadata updates: ${plan.okfPaths?.length ?? 0}`,
    plan.entryPoint ? 'Publish and activate this release?' : 'Stage this release without activating it?'];
}

// Keep stdout machine-readable. Only the CLI collects approval; the underlying
// operation still recomputes and compares its digest before making changes.
export async function reviewedApply(command, options, execute, { input = process.stdin, output = process.stderr } = {}) {
  if (!options.apply || options.review || (command !== 'delete-collection' && !options['require-review']))
    return execute(Boolean(options.apply), options.review);
  if (!input.isTTY || !output.isTTY)
    throw new Error('Interactive confirmation requires a terminal. Preview first, then supply the --review digest with --apply.');
  const plan = await execute(false);
  const lines = summary(command, plan);
  const rl = createInterface({ input, output, terminal: true, historySize: 0 });
  const accepted = await new Promise(resolve => {
    rl.once('close', () => resolve(false));
    rl.once('SIGINT', () => rl.close());
    rl.question(lines.join('\n') + ' [y/N] ', answer => {
      resolve(/^(y|yes)$/i.test(answer.trim()));
      rl.close();
    });
  });
  if (!accepted) return { cancelled: true, applied: false };
  return execute(true, plan.review);
}
