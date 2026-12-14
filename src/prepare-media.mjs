// Local, offline media preparation ([VIT-53](../tickets/VIT-53.md)).
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readFile, stat, link, rm } from 'node:fs/promises';
import { extname, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { digestPattern } from './incoming.mjs';

export async function fileDigest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export const convertedName = (path) => path.replace(/\.hei[cf]$/i, '.jpg').replace(/\.mov$/i, '.mp4');

async function detect(file, path) {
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

export async function convert(source, name, target) {
  await detect(source, name);
  if (name === convertedName(name)) return source;
  const temp = target + '.' + randomUUID() + extname(target);
  try {
    if (/\.mov$/i.test(name)) {
      await run('ffmpeg', [
        ...offline,
        '-i',
        source,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-map_metadata',
        '-1',
        '-c:v',
        'libx264',
        '-threads',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-profile:a',
        'aac_low',
        '-movflags',
        '+faststart',
        temp,
      ]);
      const streams = await probe(temp);
      if (
        !streams.some((s) => s.codec_name === 'h264' && s.pix_fmt === 'yuv420p') ||
        streams.some((s) => s.codec_type === 'audio' && s.codec_name !== 'aac')
      )
        throw new Error('Invalid MP4 output');
    } else {
      await run('magick', [
        '-limit',
        'memory',
        '256MiB',
        '-limit',
        'disk',
        '1GiB',
        '-limit',
        'thread',
        '2',
        'HEIC:' + source + '[0]',
        '-auto-orient',
        '-colorspace',
        'sRGB',
        '-strip',
        temp,
      ]);
      if (!(await probe(temp)).some((s) => s.codec_name === 'mjpeg' && s.width > 0 && s.height > 0))
        throw new Error('Invalid JPEG output');
    }
    await detect(temp, target);
    if ((await stat(temp)).size > 8 * 2 ** 30) throw new Error('Output too large');
    await link(temp, target);
    return target;
  } finally {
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
