// The PC's own vital signs, for the small line on the dashboard: how busy the processor is, memory and disk. No history kept.
import fs from 'node:fs/promises';
import os from 'node:os';
let last = null;
const busy = () => { const t = os.cpus().reduce((a, c) => { const s = Object.values(c.times).reduce((x, y) => x + y, 0); return [a[0] + c.times.idle, a[1] + s]; }, [0, 0]), was = last; last = t; return was && t[1] > was[1] ? Math.round(100 * (1 - (t[0] - was[0]) / (t[1] - was[1]))) : null; };
export async function pcStatus(drive = process.platform === 'win32' ? `${process.env.SystemDrive ?? 'C:'}\\` : '/') {
  const d = await fs.statfs(drive).catch(() => null), gb = (n) => Math.round(n / 2 ** 30);
  return { cpu: busy(), mem: Math.round(100 * (1 - os.freemem() / os.totalmem())), memGb: gb(os.totalmem()), free: d ? gb(d.bavail * d.bsize) : null, up: Math.round(os.uptime() / 3600) };
}
/** Something worth a word, or ''. */
export const pcTrouble = (s) => (s?.free != null && s.free < 8 ? `Only ${s.free} GB left on this PC’s drive.` : s?.mem >= 94 ? 'Memory is nearly full. Closing a few browser tabs would help.' : '');
