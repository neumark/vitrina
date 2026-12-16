import { execFileSync } from 'node:child_process';

// Generic rsync may use SSH aliases. Inspect the effective destination without
// connecting, so a missing operator override cannot select a parent account.
export function checkGenericSshHost(host) {
  if (!/^\w[\w.-]*$/.test(host)) throw new Error('Unsafe SSH host');
  const isBox = name => /^(?:storagebox|(?:[\w.-]+\.)?your-storagebox\.de)\.?$/i.test(name);
  const refuse = () => {
    throw new Error('Storage Box SSH requires a subaccount WebDAV override and storagebox-subvolume-key');
  };
  if (isBox(host)) refuse();
  const config = execFileSync('ssh', ['-G', '-T', host], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000,
  });
  const destination = /^hostname (.+)$/m.exec(config)?.[1];
  if (!destination || isBox(destination)) refuse();
}
