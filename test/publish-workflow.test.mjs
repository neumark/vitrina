import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';

test('npm trusted-publishing workflow is gated, tokenless and limited to the publish job', async () => {
  const source = await readFile(new URL('../.github/workflows/publish-npm.yml', import.meta.url), 'utf8');
  const workflow = parse(source);
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(workflow.on, { release: { types: ['published'] } });
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.permissions['id-token'], undefined);
  assert.match(workflow.jobs.verify.if, /github\.repository == 'neumark\/vitrina'/);
  assert.match(workflow.jobs.verify.if, /!github\.event\.release\.prerelease/);
  assert.equal(workflow.jobs.verify.permissions?.['id-token'], undefined);
  assert.equal(workflow.jobs.publish.needs, 'verify');
  assert.equal(workflow.jobs.publish.environment, 'npm');
  assert.equal(workflow.jobs.publish.permissions['id-token'], 'write');
  assert.equal(workflow.jobs.publish.permissions.contents, 'read');
  for (const job of Object.values(workflow.jobs)) {
    assert.equal(job['runs-on'], 'ubuntu-24.04');
    assert.ok(job.steps.every(step => !step.uses || /@[a-f0-9]{40}$/.test(step.uses.split(' ')[0])));
    assert.ok(job.steps.some(step => step.with?.['node-version'] === '24' && step.with?.['package-manager-cache'] === false));
  }
  assert.match(source, /npm run test:browser/);
  assert.match(source, /Reject local links in the release lockfile/);
  assert.match(source, /npm publish --access public --ignore-scripts/);
  assert.doesNotMatch(source, /secrets\.|NODE_AUTH_TOKEN:|NPM_TOKEN:/);
  assert.equal(pkg.name, '@neumark/vitrina');
  assert.equal(pkg.repository.url, 'git+https://github.com/neumark/vitrina.git');
});

test('manual browser verification cannot publish or request OIDC credentials', async () => {
  const source = await readFile(new URL('../.github/workflows/verify-browser.yml', import.meta.url), 'utf8');
  const workflow = parse(source);
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'));
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow.jobs.browser['runs-on'], 'ubuntu-24.04');
  const commands = workflow.jobs.browser.steps.map(step => step.run).filter(Boolean);
  assert.ok(commands.includes('npm run build'));
  assert.ok(commands.includes('npm run check'));
  assert.ok(commands.indexOf('npm run build') < commands.indexOf('npm run check'));
  assert.match(source, /npm run test:browser/);
  assert.doesNotMatch(source, /id-token:|npm publish|secrets\./);
});
