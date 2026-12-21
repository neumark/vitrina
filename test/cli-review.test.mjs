import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { reviewedApply } from '../src/cli-review.mjs';

const preview = {
  review: 'a'.repeat(64), collection: '/Trips/Day 1',
  files: [{ path: '/a.jpg', bytes: 1900 }, { path: '/a.jpg.md', bytes: 100 }],
  removeNotes: ['/a.jpg.md'], updateNotes: ['/Trips/index.md'],
  appId: 'b'.repeat(24), dataId: 'release', paths: ['/asset'], entryPoint: '/index.html',
};

function terminal(answer) {
  const input = new PassThrough(), output = new PassThrough();
  input.isTTY = output.isTTY = true;
  let prompt = '';
  output.on('data', chunk => { prompt += chunk; });
  setImmediate(() => input.end(answer));
  return { input, output, prompt: () => prompt };
}

test('interactive approval shows the collection scope and passes the preview digest internally', async () => {
  const tty = terminal('yes\n');
  const calls = [];
  const result = await reviewedApply('delete-collection', { apply: true }, (apply, review) => {
    calls.push([apply, review]);
    return apply ? { activated: true } : preview;
  }, tty);
  assert.equal(result.activated, true);
  assert.deepEqual(calls, [[false, undefined], [true, preview.review]]);
  for (const text of ['/Trips/Day 1', 'Media files: 1', 'Metadata files: 1', '2,000 bytes', 'Local backup', '[y/N]'])
    assert.ok(tty.prompt().includes(text));
  assert.ok(!tty.prompt().includes(preview.review));
});

test('blank, negative, unexpected, interrupted and closed terminal input all cancel', async () => {
  for (const answer of ['\n', 'n\n', 'maybe\n', '\x03', '']) {
    const result = await reviewedApply('delete-collection', { apply: true }, apply => {
      assert.equal(apply, false);
      return preview;
    }, terminal(answer));
    assert.equal(result.cancelled, true);
  }
});

test('guarded operations reject pipes, preserve explicit reviews and propagate stale-plan failures', async () => {
  for (const command of ['delete-collection', 'deploy', 'rollback']) {
    const options = { apply: true, 'require-review': true };
    const pipe = { input: { isTTY: false }, output: { isTTY: true } };
    await assert.rejects(reviewedApply(command, options, assert.fail, pipe), /--review digest/);
    const args = (...args) => args;
    assert.deepEqual(await reviewedApply(command, { ...options, review: 'explicit' }, args, pipe), [true, 'explicit']);
    assert.deepEqual(await reviewedApply(command, {}, args, pipe), [false, undefined]);
    await assert.rejects(reviewedApply(command, options, (apply, digest) => {
      if (!apply) return preview;
      assert.equal(digest, preview.review);
      throw new Error('Plan changed');
    }, terminal('Y\n')), /Plan changed/);
  }
});
