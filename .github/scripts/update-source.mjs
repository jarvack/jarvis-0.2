// Updates the way a private page needs them: with a key, through GitHub's API. Stops the build if that's broken, because
// an app that can't fetch its next update can't be fixed by one.
import { createSource } from '../../showcase/tauri/sidecar/source.mjs';
const s = createSource({ key: () => process.env.GH_TOKEN }), look = await s.look(), { feed, file } = await s.latest();
const get = async (u) => { const r = await fetch(u, { headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/octet-stream', 'user-agent': 'Jarvis' } }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
const j = JSON.parse(await get(feed)), exe = await get(file); if (!j.platforms['windows-x86_64'].signature || exe.subarray(0, 2).toString() !== 'MZ') throw new Error('That isn’t an installer.');
console.log(`::notice title=Private updates::page ${look.private ? 'private' : 'public'}, feed ${j.version}, installer ${(exe.length / 1e6).toFixed(0)} MB`);
