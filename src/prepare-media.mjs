// Local, offline media preparation ([VIT-53](../tickets/VIT-53.md)).
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, lstat, open, readFile, stat, link, rm } from 'node:fs/promises';
import { extname, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { digestPattern } from './incoming.mjs';

export async function fileDigest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function detect(file, path) {
  const handle = await open(file, 'r');
  const header = Buffer.alloc(64);
  try {
    await handle.read(header);
  } finally {
    await handle.close();
  }
  const text = header.toString('latin1');
  const ext = extname(path).slice(1).toLowerCase();
  const magic = {
    jpg: /^\xff\xd8\xff/,
    jpeg: /^\xff\xd8\xff/,
    png: /^\x89PNG\r\n\x1a\n/,
    gif: /^GIF8[79]a/,
    webp: /^RIFF....WEBP/s,
    pdf: /^%PDF-/,
    wav: /^RIFF....WAVE/s,
    ogg: /^OggS/,
    flac: /^fLaC/,
    mp3: /^(ID3|\xff[\xe0-\xff])/,
    webm: /^\x1a\x45\xdf\xa3/,
    ged: /^(?:\xef\xbb\xbf)?0 HEAD/,
    heic: /^....ftyp(?:hei[csx]|mif1)/s,
    heif: /^....ftyp(?:hei[csx]|mif1)/s,
    avif: /^....ftypavi[fs]/s,
    epub: /^PK\x03\x04.{26}mimetypeapplication\/epub\+zip/s,
    mov: /^....(?:ftyp|moov|wide|mdat)/s,
    mp4: /^....ftyp/s,
    m4v: /^....ftyp/s,
    m4a: /^....ftyp/s,
  };
  if (!magic[ext]?.test(text)) throw new Error('Unrecognized media or extension mismatch');
}

async function run(binary, args) {
  try {
    const result = await promisify(execFile)(binary, args, {
      timeout: 1800000,
      killSignal: 'SIGKILL',
      maxBuffer: 2 ** 20,
      env: { PATH: process.env.PATH, LANG: 'C' },
    });
    return result.stdout;
  } catch {
    throw new Error(`Local ${binary.split('/').pop()} unavailable or processing failed`);
  }
}

const offline = [
  '-nostdin',
  '-v',
  'error',
  '-n',
  '-protocol_whitelist',
  'file',
  '-max_alloc',
  '268435456',
  '-threads',
  '2',
];
async function probe(path) {
  const raw = await run('ffprobe', [
    '-v',
    'error',
    '-protocol_whitelist',
    'file',
    '-show_streams',
    '-of',
    'json',
    path,
  ]);
  return JSON.parse(raw).streams;
}

const families = {
  mov: {
    extensions: ['.mov'],
    suffix: '.mp4',
    defaultRun: (input, output) => run('ffmpeg', [
      ...offline, '-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1',
      '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      '-profile:a', 'aac_low', '-movflags', '+faststart', output,
    ]),
    validate(streams) {
      if (!streams.some(s => s.codec_name === 'h264' && s.pix_fmt === 'yuv420p') ||
          streams.some(s => s.codec_type === 'audio' && s.codec_name !== 'aac'))
        throw new Error('Invalid MP4 output');
    },
  },
  heic: {
    extensions: ['.heic', '.heif'],
    suffix: '.jpg',
    defaultRun: (input, output) => run('magick', [
      '-limit', 'memory', '256MiB', '-limit', 'disk', '1GiB', '-limit', 'thread', '2',
      'HEIC:' + input + '[0]', '-auto-orient', '-colorspace', 'sRGB', '-strip', output,
    ]),
    validate(streams) {
      if (!streams.some(s => s.codec_name === 'mjpeg' && s.width > 0 && s.height > 0))
        throw new Error('Invalid JPEG output');
    },
  },
};

function familyFor(path) {
  const ext = extname(path).toLowerCase();
  return Object.keys(families).find(key => families[key].extensions.includes(ext));
}

export function convertedName(path) {
  const key = familyFor(path);
  return key ? path.slice(0, -extname(path).length) + families[key].suffix : path;
}

export function validateConversions(conversions = {}) {
  if (!conversions || typeof conversions !== 'object' || Array.isArray(conversions))
    throw new Error('Expected conversions object in .vitrina/incoming.json');
  for (const [key, command] of Object.entries(conversions)) {
    if (!Object.hasOwn(families, key)) throw new Error(`Unknown conversion family: ${key}`);
    const { binary, args } = command ?? {};
    if (typeof binary !== 'string' || !isAbsolute(binary) || binary.includes('\0') ||
        Object.keys(command).some(k => !['binary', 'args'].includes(k)) ||
        !Array.isArray(args) || args.some(arg => typeof arg !== 'string' || arg.includes('\0') ||
          (/\{(?:input|output)\}/.test(arg) && !['{input}', '{output}'].includes(arg))) ||
        !args.includes('{input}') || !args.includes('{output}'))
      throw new Error(`Invalid conversions.${key}: expected absolute binary and string args with standalone {input} and {output}`);
  }
}

export async function convert(source, name, target, conversions = {}) {
  await detect(source, name);
  const key = familyFor(name);
  if (!key) return source;
  const family = families[key];
  const command = conversions[key];
  const temp = target + '.' + randomUUID() + family.suffix;
  // A custom tool may edit its input in place. Never hand it the archived original.
  const input = temp + extname(name);
  try {
    if (command) {
      await copyFile(source, input);
      const args = command.args.map(arg => arg === '{input}' ? input : arg === '{output}' ? temp : arg);
      await run(command.binary, args);
    } else await family.defaultRun(source, temp);
    const info = await lstat(temp);
    if (!info.isFile() || info.size > 8 * 2 ** 30) throw new Error('Unsafe or oversized conversion output');
    await detect(temp, target);
    family.validate(await probe(temp));
    await link(temp, target);
    return target;
  } finally {
    if (command) await rm(input, { force: true });
    await rm(temp, { force: true });
  }
}

export async function transcribe(source, prefix, policy) {
  if (
    !isAbsolute(policy.binary) ||
    !isAbsolute(policy.model) ||
    !digestPattern.test(policy.sha256) ||
    (await fileDigest(policy.model)) !== policy.sha256
  )
    throw new Error('Verify local Whisper configuration');
  if (!(await probe(source)).some((s) => s.codec_type === 'audio')) return '';
  const audio = prefix + '.wav';
  try {
    await run('ffmpeg', [
      ...offline,
      '-i',
      source,
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      audio,
    ]);
    await run(policy.binary, ['-m', policy.model, '-f', audio, '-l', 'auto', '-oj', '-of', prefix, '-t', '2']);
    if ((await stat(prefix + '.json')).size > 8 * 2 ** 20) throw new Error('Transcript limit exceeded');
    const { transcription } = JSON.parse(await readFile(prefix + '.json', 'utf8'));
    return transcription
      .map((segment) => {
        const ms = segment.offsets.from;
        if (!Number.isSafeInteger(ms) || ms < 0 || ms >= 360000000 || typeof segment.text !== 'string')
          throw new Error('Invalid Whisper segment');
        const t = [3600000, 60000, 1000]
          .map((n, i) => String(Math.floor(ms / n) % (i ? 60 : 100)).padStart(2, '0'))
          .join(':');
        return t + ' ' + segment.text.trim().replace(/\s+/g, ' ');
      })
      .join('\n');
  } finally {
    await rm(audio, { force: true });
    await rm(prefix + '.json', { force: true });
  }
}
