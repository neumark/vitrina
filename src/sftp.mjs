// Small, sequential SFTP v3 client over OpenSSH's authenticated subsystem.
// Length-prefixed paths are literal (no shell or SFTP batch glob expansion).
import { spawn } from 'node:child_process';
import { key } from './core.mjs';

const uint = n => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
const field = value => {
  const bytes = Buffer.from(value);
  return Buffer.concat([uint(bytes.length), bytes]);
};
const pathField = path => field(key(path).slice(1));
const offset = n => Buffer.concat([uint(Math.floor(n / 2 ** 32)), uint(n >>> 0)]);
const STATUS = 101, HANDLE = 102, DATA = 103, ATTRS = 105;
const OK = 0, EOF = 1, MISSING = 2;

export async function sftp(config) {
  const child = spawn('ssh', ['-F', config, '-s', 'vitrina-subvolume', 'sftp'], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const close = () => { child.stdin.end(); child.kill(); };
  child.on('error', () => child.stdout.destroy());
  child.stdin.on('error', () => child.stdout.destroy());
  const stream = child.stdout[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0), serial = 0;
  async function take(length) {
    while (buffer.length < length) {
      const { value, done } = await stream.next();
      if (done) throw new Error('Storage Box SFTP disconnected; check the host key and subvolume identity');
      buffer = Buffer.concat([buffer, value]);
    }
    const bytes = buffer.subarray(0, length);
    buffer = buffer.subarray(length);
    return bytes;
  }
  async function packet(type, ...parts) {
    const timer = setTimeout(close, 30000);
    try {
      const request = Buffer.concat([Buffer.from([type]), ...parts]);
      child.stdin.write(Buffer.concat([uint(request.length), request]));
      const length = (await take(4)).readUInt32BE();
      if (length < 5 || length > 1024 * 1024) throw new Error('Invalid SFTP packet');
      return await take(length);
    } finally { clearTimeout(timer); }
  }
  const extensions = new Map();
  try {
    const hello = await packet(1, uint(3));
    if (hello[0] !== 2 || hello.readUInt32BE(1) !== 3) throw new Error('Storage Box requires SFTP v3');
    let pos = 5;
    function next() {
      const size = hello.readUInt32BE(pos);
      pos += 4 + size;
      if (pos > hello.length) throw new Error('Invalid SFTP extension');
      return hello.toString('utf8', pos - size, pos);
    }
    while (pos < hello.length) extensions.set(next(), next());
    for (const name of ['hardlink@openssh.com', 'posix-rename@openssh.com'])
      if (extensions.get(name) !== '1') throw new Error(`Storage Box lacks ${name}`);
  } catch (error) { close(); throw error; }

  async function request(type, expected, ...args) {
    const id = ++serial;
    const reply = await packet(type, uint(id), ...args);
    if (reply.readUInt32BE(1) !== id) throw new Error('Unexpected SFTP response');
    if (reply[0] === STATUS) {
      const code = reply.readUInt32BE(5);
      if (expected === STATUS && code === OK) return;
      if (code === MISSING && expected === ATTRS) return null;
      if (code === EOF && expected === DATA) return null;
      throw new Error(`Storage Box SFTP operation ${type} failed (status ${code})`);
    }
    if (reply[0] !== expected) throw new Error('Invalid SFTP response type');
    if (expected === ATTRS) return reply.subarray(5);
    if (reply.readUInt32BE(5) !== reply.length - 9) throw new Error('Invalid SFTP data length');
    return reply.subarray(9);
  }
  async function info(path) {
    const attrs = await request(7, ATTRS, pathField(path)); // LSTAT, never follow links
    if (!attrs) return null;
    const flags = attrs.readUInt32BE();
    if ((flags & 5) !== 5) throw new Error('Missing SFTP size or permissions');
    const kind = attrs.readUInt32BE(flags & 2 ? 20 : 12) & 0o170000;
    if (![0o100000, 0o040000].includes(kind)) throw new Error('Unsafe Storage Box entry');
    return { directory: kind === 0o040000, size: Number(attrs.readBigUInt64BE(4)) };
  }
  async function read(path, size) {
    if (size > 512 * 2 ** 20) throw new Error('Storage Box asset too large for buffered read');
    const handle = field(await request(3, HANDLE, pathField(path), uint(1), uint(0)));
    const chunks = [];
    try {
      for (let pos = 0; pos < size;) {
        const bytes = await request(5, DATA, handle, offset(pos), uint(Math.min(size - pos, 65536)));
        if (!bytes?.length || pos + bytes.length > size) throw new Error('Storage Box file changed during read');
        chunks.push(bytes);
        pos += bytes.length;
      }
      return Buffer.concat(chunks);
    } finally { await request(4, STATUS, handle); }
  }
  async function promote(from, to, replace) {
    const extension = (replace ? 'posix-rename' : 'hardlink') + '@openssh.com';
    await request(200, STATUS, field(extension), pathField(from), pathField(to));
  }
  async function create(path, bytes) {
    // WRITE | CREAT | EXCL: a staging collision must not truncate an existing file.
    const handle = field(await request(3, HANDLE, pathField(path), uint(2 | 8 | 32), uint(0)));
    try {
      for (let pos = 0; pos < bytes.length; pos += 32768)
        await request(6, STATUS, handle, offset(pos), field(bytes.subarray(pos, pos + 32768)));
    } finally { await request(4, STATUS, handle); }
  }
  return {
    close, info, read, promote, create,
    mkdir: path => request(14, STATUS, pathField(path), uint(0)),
    remove: path => request(13, STATUS, pathField(path)),
    rmdir: path => request(15, STATUS, pathField(path)),
  };
}
