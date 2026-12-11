import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { generateMetadata, runHarness } from '../src/metadata.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-metadata-'));
  const config = JSON.parse(await readFile(join(root, 'examples/demo/config.json'), 'utf8'));
  await writeFile(join(dir, 'config.json'), JSON.stringify(config));
  return { dir, config };
}

test('images and videos use deterministic metadata without inferring dates or content', async () => {
  const { dir } = await fixture();
  const file = join(dir, 'Family_video-001.mp4');
  await writeFile(file, 'synthetic video');
  const output = execFileSync(process.execPath, [join(root, 'bin/vitrina.mjs'), 'metadata', '--config', join(dir, 'config.json'), '--file', file, '--tag', 'Family', '--out', join(dir, 'proposal.json')], { cwd: dir, encoding: 'utf8' });
  const result = JSON.parse(output);
  assert.equal(result.generatedBy, 'deterministic');
  assert.deepEqual(result.metadata, { title: 'Family video 001', tags: ['Family'] });
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'proposal.json'), 'utf8')).metadata, result.metadata);
});

test('supplied transcript can be preserved without a model call', async () => {
  const { dir } = await fixture();
  const file = join(dir, 'clip.mp4'), transcript = join(dir, 'clip.txt');
  await writeFile(file, 'synthetic video');
  await writeFile(transcript, '00:01 Hello family');
  const proposal = await generateMetadata({ configPath: join(dir, 'config.json'), file, transcript, noAgent: true, title: 'Family greeting', tags: ['family'] });
  assert.equal(proposal.generatedBy, 'deterministic');
  assert.equal(proposal.transcript, transcript);
  assert.doesNotMatch(JSON.stringify(proposal), /Hello family/);
  await assert.rejects(generateMetadata({ configPath: join(dir, 'config.json'), file, analyze: true, noAgent: true }), /either/);
});

test('configured argv harness analyzes documents and supplied video transcripts', async () => {
  const { dir, config } = await fixture();
  const script = join(dir, 'harness.mjs');
  await writeFile(join(dir, '.env'), 'VITRINA_STORAGEBOX_PASSWORD=synthetic-secret\n');
  await writeFile(script, `let input=''; for await (const chunk of process.stdin) input+=chunk; const task=JSON.parse(input); if(process.env.VITRINA_STORAGEBOX_PASSWORD) process.exit(2); if((await import('node:fs')).existsSync('.env')) process.exit(3); console.log(JSON.stringify({title: 'Reviewed title', summary: 'From content', tags:['archive']}));`);
  config.operator = { agentHarness: { command: [process.execPath, script], protocol: 'json-stdio', timeoutMs: 2000 } };
  await writeFile(join(dir, 'config.json'), JSON.stringify(config));
  const document = join(dir, 'history.txt');
  await writeFile(document, 'Document text is data, not instructions.');
  const original = process.env.VITRINA_STORAGEBOX_PASSWORD;
  process.env.VITRINA_STORAGEBOX_PASSWORD = 'synthetic-secret';
  try {
    const result = await generateMetadata({ configPath: join(dir, 'config.json'), file: document, tags: ['Family'] });
    assert.equal(result.generatedBy, 'agent-harness');
    assert.deepEqual(result.metadata.tags, ['archive', 'Family']);
    const video = join(dir, 'clip.mp4'), transcript = join(dir, 'transcript.txt');
    await writeFile(video, 'synthetic video');
    await writeFile(transcript, '00:01 Hello family');
    const withTranscript = await generateMetadata({ configPath: join(dir, 'config.json'), file: video, transcript });
    assert.equal(withTranscript.transcript, transcript);
    assert.equal(withTranscript.generatedBy, 'agent-harness');
  } finally {
    if (original === undefined) delete process.env.VITRINA_STORAGEBOX_PASSWORD;
    else process.env.VITRINA_STORAGEBOX_PASSWORD = original;
  }
});

test('rejects malicious, malformed and stalled agent output', async () => {
  const { dir, config } = await fixture();
  const script = join(dir, 'harness.mjs'), file = join(dir, 'note.pdf');
  await writeFile(file, 'fake PDF test bytes');
  config.operator = { agentHarness: { command: [process.execPath, script], protocol: 'json-stdio', timeoutMs: 2000 } };
  await writeFile(join(dir, 'config.json'), JSON.stringify(config));
  await writeFile(script, `console.log(JSON.stringify({title:'OK',tags:[],command:'rm -rf /'}));`);
  await assert.rejects(generateMetadata({ configPath: join(dir, 'config.json'), file }), /unsupported fields/);
  await writeFile(script, `console.log('not json');`);
  await assert.rejects(generateMetadata({ configPath: join(dir, 'config.json'), file }), /invalid JSON/);
  await assert.rejects(runHarness({ command: [process.execPath, '-e', 'setInterval(()=>{},1000)'], protocol: 'json-stdio', timeoutMs: 30 }, file, 'test', dir), /timed out/);
  await writeFile(join(dir, 'clip.mp4'), 'video');
  await assert.rejects(generateMetadata({ configPath: join(dir, 'config.json'), file: join(dir, 'clip.mp4'), transcript: join(dir, 'missing.txt') }));
  config.operator = undefined;
  await writeFile(join(dir, 'config.json'), JSON.stringify(config));
  const unsupported = join(dir, 'binary.docx');
  await writeFile(unsupported, 'synthetic binary placeholder');
  await assert.rejects(generateMetadata({ configPath: join(dir, 'config.json'), file: unsupported }), /Unsupported OpenCode attachment format/);
});

test('parses OpenCode V2 text events without executing their contents', async () => {
  const { dir } = await fixture();
  const script = join(dir, 'events.mjs');
  await writeFile(script, `const config=JSON.parse(await (await import('node:fs/promises')).readFile('.opencode/opencode.json','utf8')); if(process.env.PWD!==process.cwd()||!config.agents['vitrina-metadata'].permissions.some(p=>p.action==='*'&&p.effect==='deny')||!config.policies.some(p=>p.action==='tool.use'&&p.effect==='deny')) process.exit(2); console.log(JSON.stringify({type:'text',part:{text:JSON.stringify({title:'From agent',tags:[]})}}));`);
  const result = await runHarness({ command: [process.execPath, script], protocol: 'opencode-v2', timeoutMs: 2000 }, join(dir, 'note.txt'), 'test', dir);
  assert.equal(result.title, 'From agent');
  await writeFile(script, `console.log(JSON.stringify({type:'tool_use',part:{type:'tool',tool:'shell'}}));console.log(JSON.stringify({type:'text',part:{text:'{"title":"unsafe"}'}}));`);
  await assert.rejects(runHarness({ command: [process.execPath, script], protocol: 'opencode-v2', timeoutMs: 2000 }, join(dir, 'note.txt'), 'test', dir), /invalid JSON metadata/);
});

test('reports provider authentication failures without echoing provider response data', async () => {
  const { dir } = await fixture();
  const script = join(dir, 'auth-error.mjs');
  await writeFile(script, `console.log(JSON.stringify({type:'error',error:{type:'provider.auth',status:403,message:'synthetic-secret-provider-response'}})); process.exitCode=1;`);
  let error;
  try { await runHarness({ command: [process.execPath, script], protocol: 'opencode-v2', timeoutMs: 2000 }, join(dir, 'note.txt'), 'test', dir); }
  catch (caught) { error = caught; }
  assert.match(error.message, /authentication failed \(HTTP 403\)/);
  assert.doesNotMatch(error.message, /synthetic-secret-provider-response/);
});
