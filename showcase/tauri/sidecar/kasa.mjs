// Kasa (TP-Link) plugs, switches and bulbs, over the home's own Wi-Fi: found by a broadcast, switched directly, nothing
// sent to a cloud. Older ones speak an open protocol on port 9999. Newer firmware wants proof of the TP-Link account they
// were set up with (KLAP, on port 80): the sign-in stays in the secret store and only a hash made from it is ever used,
// with the device itself. Only addresses on the home network are ever contacted.
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import dgram from 'node:dgram';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';

const sha256 = (...b) => createHash('sha256').update(Buffer.concat(b)).digest(), sha1 = (b) => createHash('sha1').update(b).digest(), md5 = (b) => createHash('md5').update(b).digest();
const tidy = (v, n = 60) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const homeAddress = (ip) => /^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(String(ip));

// ---------- the older protocol ----------
export function xor(text) { const b = Buffer.from(text); let k = 171; for (let i = 0; i < b.length; i++) { k ^= b[i]; b[i] = k; } return b; }
export function unxor(b) { const o = Buffer.from(b); let k = 171; for (let i = 0; i < o.length; i++) { const c = o[i]; o[i] ^= k; k = c; } return o.toString('utf8'); }
export function askOld(ip, request, { port = 9999, timeout = 4000 } = {}) {
  return new Promise((ok, no) => {
    const s = net.connect({ host: ip, port }), got = []; let n = 0;
    const end = (e, v) => { s.destroy(); e ? no(e) : ok(v); };
    s.setTimeout(timeout, () => end(new Error('It didn’t answer.')));
    s.on('error', (e) => end(e)).on('connect', () => { const b = xor(JSON.stringify(request)), len = Buffer.alloc(4); len.writeUInt32BE(b.length); s.write(Buffer.concat([len, b])); });
    s.on('data', (b) => { got.push(b); n += b.length; if (n > 1e6) return end(new Error('Too much.')); const all = Buffer.concat(got); if (all.length >= 4 && all.length >= 4 + all.readUInt32BE(0)) { try { end(null, JSON.parse(unxor(all.subarray(4, 4 + all.readUInt32BE(0))))); } catch (e) { end(e); } } });
  });
}

// ---------- the newer one (KLAP) ----------
export const authHash = { 1: (u, p) => md5(Buffer.concat([md5(Buffer.from(u)), md5(Buffer.from(p))])), 2: (u, p) => sha256(sha1(Buffer.from(u)), sha1(Buffer.from(p))) };
const post = (ip, port, path, body, cookie) => new Promise((ok, no) => {
  const r = http.request({ host: ip, port, path, method: 'POST', timeout: 5000, headers: { 'content-type': 'application/octet-stream', 'content-length': body.length, ...(cookie ? { cookie } : {}) } }, (res) => { const b = []; res.on('data', (x) => b.push(x)).on('end', () => ok({ status: res.statusCode, body: Buffer.concat(b), cookies: res.headers['set-cookie'] ?? [] })).on('error', no); });
  r.on('timeout', () => r.destroy(new Error('It didn’t answer.'))).on('error', no).end(body);
});
export class WrongAccount extends Error {}
export async function klap(ip, { user = '', pass = '', port = 80 } = {}) {
  const mine = randomBytes(16), h1 = await post(ip, port, '/app/handshake1', mine);
  if (h1.status !== 200 || h1.body.length !== 48) throw new Error('It answered in a way I don’t know.');
  const theirs = h1.body.subarray(0, 16), want = h1.body.subarray(16);
  // Its own account first, then the ones devices have before they're given one.
  const tries = [[user, pass], [user.toLowerCase(), pass], ['kasa@tp-link.net', 'kasaSetup'], ['test@tp-link.net', 'test'], ['', '']]; let auth = null, v = 0;
  for (const [u, p] of tries) for (const n of [2, 1]) { if (auth) break; const a = authHash[n](u, p), h = n === 2 ? sha256(mine, theirs, a) : sha256(mine, a); if (timingSafeEqual(h, want)) { auth = a; v = n; } }
  if (!auth) throw new WrongAccount('That TP-Link sign-in doesn’t match this light.');
  const cookie = h1.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('TP_SESSIONID=')) ?? '';
  const h2 = await post(ip, port, '/app/handshake2', v === 2 ? sha256(theirs, mine, auth) : sha256(theirs, auth), cookie);
  if (h2.status !== 200) throw new Error('It refused the connection.');
  const part = (w) => sha256(Buffer.from(w), mine, theirs, auth), key = part('lsk').subarray(0, 16), iv0 = part('iv'), sig = part('ldk').subarray(0, 28); let seq = iv0.readInt32BE(28);
  return {
    v,
    async ask(request) {
      seq = (seq + 1) | 0; const n = Buffer.alloc(4); n.writeInt32BE(seq); const iv = Buffer.concat([iv0.subarray(0, 12), n]);
      const c = createCipheriv('aes-128-cbc', key, iv), data = Buffer.concat([c.update(JSON.stringify(request)), c.final()]);
      const r = await post(ip, port, `/app/request?seq=${seq}`, Buffer.concat([sha256(sig, n, data), data]), cookie);
      if (r.status !== 200 || r.body.length < 48) throw new Error(`It answered ${r.status}.`);
      if (!timingSafeEqual(r.body.subarray(0, 32), sha256(sig, n, r.body.subarray(32)))) throw new Error('Its answer wasn’t signed right.');
      const d = createDecipheriv('aes-128-cbc', key, iv); return JSON.parse(Buffer.concat([d.update(r.body.subarray(32)), d.final()]).toString('utf8'));
    },
  };
}

// ---------- finding them ----------
const HELLO = Buffer.from('020000010000000000000000463cb5d3', 'hex');
/** A device's own words → what we keep about it. A strip is one per outlet. */
function fromOld(ip, info) {
  const s = info?.system?.get_sysinfo; if (!s) return [];
  const base = { ip, model: tidy(s.model, 20).replace(/\(.*$/, ''), kind: 'iot', bulb: !!(s.light_state || s.is_dimmable), dim: !!s.is_dimmable || s.brightness != null }, id = tidy(s.deviceId ?? s.mic_mac ?? s.mac ?? ip, 80);
  if (Array.isArray(s.children) && s.children.length) return s.children.map((c) => ({ ...base, id: `${id}/${c.id}`, child: String(c.id).length > 2 ? String(c.id) : id + c.id, name: tidy(c.alias) || 'Outlet', on: !!c.state }));
  return [{ ...base, id, name: tidy(s.alias) || base.model, on: s.light_state ? !!s.light_state.on_off : !!s.relay_state, level: s.brightness ?? s.light_state?.brightness ?? null }];
}
const fromNew = (ip, r) => { const s = r?.result; if (!s) return []; let name = ''; try { name = Buffer.from(s.nickname ?? '', 'base64').toString('utf8'); } catch { /* none */ } return [{ ip, id: tidy(s.device_id ?? ip, 80), name: tidy(name) || tidy(s.model, 20), model: tidy(s.model, 20), kind: 'smart', on: !!s.device_on, bulb: /BULB/i.test(s.type ?? ''), dim: s.brightness != null, level: s.brightness ?? null }]; };
export function sweep({ ms = 2500, targets = null } = {}) {
  const nets = targets ?? ['255.255.255.255', ...Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4' && homeAddress(i.address)).map((i) => { const a = i.address.split('.'), m = i.netmask.split('.'); return a.map((x, k) => (Number(x) | (~Number(m[k]) & 255))).join('.'); })];
  return new Promise((done) => {
    const found = new Map(), s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', () => { try { s.close(); } catch { /* closed */ } done([...found.values()]); });
    s.on('message', (b, from) => { if (!homeAddress(from.address)) return; if (from.port === 20002) { let j = null; try { j = JSON.parse(b.subarray(16).toString('utf8')).result; } catch { /* not one of these */ } if (j && !found.get(from.address)?.info) found.set(from.address, { ip: from.address, port: j.mgt_encrypt_schm?.http_port ?? 80, model: tidy(j.device_model, 20), scheme: j.mgt_encrypt_schm?.encrypt_type ?? '' }); } else { try { found.set(from.address, { ip: from.address, info: JSON.parse(unxor(b)) }); } catch { /* not one of these */ } } });
    s.bind(0, () => { s.setBroadcast(true); const q = xor('{"system":{"get_sysinfo":{}}}'), say = () => { for (const n of new Set(nets)) { s.send(q, 9999, n, () => {}); s.send(HELLO, 20002, n, () => {}); } }; say(); setTimeout(say, 600); setTimeout(() => { try { s.close(); } catch { /* closed */ } done([...found.values()]); }, ms); });
  });
}

export function createLights({ account, saved, keep, changed = () => {}, log = () => {}, find = sweep, port = 80 }) {
  let list = (saved() ?? []).map((l) => ({ ...l, on: null })), busy = null, error = null, locked = 0; const open = new Map();
  const store = () => keep(list.map(({ on, level, ...l }) => l));
  const line = async (ip, p) => { const had = open.get(ip); if (had) return had; const a = (await account()) ?? {}, k = await klap(ip, { ...a, port: p ?? port }); open.set(ip, k); return k; };
  const askNew = async (l, req) => { try { return await (await line(l.ip, l.port)).ask(req); } catch (e) { if (e instanceof WrongAccount) throw e; open.delete(l.ip); return (await line(l.ip, l.port)).ask(req); } };
  async function look() {
    error = null; locked = 0; const seen = [];
    for (const d of await find()) {
      if (d.info) { seen.push(...fromOld(d.ip, d.info)); continue; }
      if (d.scheme && d.scheme !== 'KLAP') { locked++; continue; }
      try {
        const k = await line(d.ip, d.port); let r = null;
        if (k.v === 1) r = fromOld(d.ip, await k.ask({ system: { get_sysinfo: {} } })); else { r = fromNew(d.ip, await k.ask({ method: 'get_device_info', params: null })); if (!r.length) r = fromOld(d.ip, await k.ask({ system: { get_sysinfo: {} } })); }
        seen.push(...r.map((l) => ({ ...l, klap: true, port: d.port })));
      } catch (e) { open.delete(d.ip); if (e instanceof WrongAccount) locked++; else log('lights', { error: tidy(e?.message, 80) }); }
    }
    // One that didn't answer this time is still theirs.
    const now = new Map(seen.map((l) => [l.id, l])); list = [...list.filter((l) => !now.has(l.id)).map((l) => ({ ...l, on: null })), ...seen.map((l) => ({ ...l, name: list.find((x) => x.id === l.id)?.own ?? l.name, own: list.find((x) => x.id === l.id)?.own }))].sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) error = locked ? null : 'No Kasa lights answered. This PC and the lights have to be on the same Wi-Fi.';
    log('lights', { found: seen.length, locked }); store();
  }
  async function set(l, on, level = null) {
    if (!homeAddress(l.ip)) throw new Error('That light has no address at home.');
    const lv = level == null ? null : Math.max(1, Math.min(100, Math.round(level)));
    if (l.kind === 'smart') { const r = await askNew(l, { method: 'set_device_info', params: { device_on: on, ...(lv != null && l.dim ? { brightness: lv } : {}) } }); if (r?.error_code) throw new Error(`${l.name} refused (${r.error_code}).`); }
    else {
      const ctx = l.child ? { context: { child_ids: [l.child] } } : {}, ask = (q) => (l.klap ? askNew(l, q) : askOld(l.ip, q));
      const r = await ask(l.bulb ? { 'smartlife.iot.smartbulb.lightingservice': { transition_light_state: { on_off: on ? 1 : 0, ...(lv != null ? { brightness: lv } : {}) } } } : { ...ctx, system: { set_relay_state: { state: on ? 1 : 0 } } });
      if (!l.bulb && lv != null && l.dim) await ask({ 'smartlife.iot.dimmer': { set_brightness: { brightness: lv } } });
      const code = r?.system?.set_relay_state?.err_code ?? r?.['smartlife.iot.smartbulb.lightingservice']?.transition_light_state?.err_code ?? 0; if (code) throw new Error(`${l.name} refused (${code}).`);
    }
    l.on = on; if (lv != null) l.level = lv;
  }
  const flat = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:the|my|all|lights?|lamps?|plugs?|switch)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const pick = (name) => { const k = flat(name); if (!k || k === 'room') return list; return list.filter((l) => flat(l.name) === k).concat(list.filter((l) => flat(l.name) !== k && (flat(l.name).includes(k) || (flat(l.name) && k.includes(flat(l.name)))))); };
  return {
    refresh() { return busy ??= look().catch((e) => { error = tidy(e?.message, 160); }).finally(() => { busy = null; changed(); }); },
    known: (name) => pick(name).length > 0, any: () => list.length > 0,
    /** on: true, false or 'toggle'. name: one, some ("desk") or nothing for all. → the names done; throws when none was. */
    async turn(on, name = '', level = null) {
      const l = pick(name); if (!l.length) throw new Error(list.length ? `I don’t have a light called ${name}.` : 'I haven’t found any lights yet. They’re set up on the dashboard, under Settings.');
      const to = on === 'toggle' ? !l.some((x) => x.on) : !!on, out = await Promise.allSettled(l.map((x) => set(x, to, level))); changed();
      const ok = l.filter((_, i) => out[i].status === 'fulfilled'), bad = l.filter((_, i) => out[i].status === 'rejected');
      if (!ok.length) { const e = out[0].reason; throw e instanceof WrongAccount ? e : new Error(`${bad.map((x) => x.name).join(' and ')} didn’t answer.`); }
      return { names: ok.map((x) => x.name), missed: bad.map((x) => x.name), on: to, all: l.length === list.length };
    },
    async rename(id, name) { const l = list.find((x) => x.id === id); if (l && tidy(name)) { l.name = l.own = tidy(name); store(); } }, async forget(id) { list = list.filter((x) => x.id !== id); store(); }, reset() { open.clear(); },
    state: () => ({ list: list.map(({ id, name, model, on, level, dim }) => ({ id, name, model, on, level, dim })), busy: !!busy, error, locked }),
  };
}
const NAME = '([a-z0-9\' ]{2,40}?)';
/** Plain words → { do: 'lights', on, name, level }, or null. */
export function lightCommand(t) {
  const it = (on, name = '', level = null) => ({ do: 'lights', on, name: name.trim(), level }); let m;
  if ((m = /^(?:turn |switch |put )?(?:on|off) (?:all )?(?:the |my )?lights?$|^(?:all )?(?:the )?lights? (on|off)$/.exec(t))) return it(/\bon\b/.test(t));
  if ((m = new RegExp(`^(?:turn|switch|put) (on|off) (?:the |my )?${NAME}(?: lights?| lamps?)$`).exec(t)) || (m = new RegExp(`^(?:turn|switch|put) (?:the |my )?${NAME}(?: lights?| lamps?) (on|off)$`).exec(t))) { const on = /^(?:on|off)$/.test(m[1]) ? m[1] : m[2], name = on === m[1] ? m[2] : m[1]; return it(on === 'on', /^all(?: the)?$/.test(name) ? '' : name); }
  if (/^(?:turn|switch) (?:the |my )?lights? (?:on|off)$/.test(t)) return it(/ on$/.test(t));
  if ((m = new RegExp(`^(?:dim|set|turn|put|brighten) (?:the |my )?(?:${NAME} )?(?:lights?|lamps?)(?: (?:up|down))? (?:to|at) (\\d{1,3})(?: ?%| percent)?$`).exec(t))) return it(true, m[1] ?? '', Number(m[2]));
  if ((m = new RegExp(`^(lights? out|kill the lights?|cut the lights?)$`).exec(t))) return it(false);
  return null;
}
