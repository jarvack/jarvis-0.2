// Kasa (TP-Link) plugs, switches and bulbs, over the home's own Wi-Fi: found by a broadcast, switched directly, nothing
// sent to a cloud. Older ones speak an open protocol on port 9999. Newer firmware wants proof of the TP-Link account they
// were set up with (KLAP, on port 80): the sign-in stays in the secret store and only a hash made from it is ever used,
// with the device itself. Some speak a third one (AES, same port and sign-in). Only addresses on the home network are ever contacted.
import { constants, createCipheriv, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import { connect as connectTls } from 'node:tls';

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
// Some want it over TLS, with a certificate they made themselves. No one vouches for it, so it can't be checked: this is
// only ever used with addresses on the home network, and is no less safe than the plain connection the others use.
const TLS = { rejectUnauthorized: false, minVersion: 'TLSv1.2', ciphers: 'DEFAULT:AES256-GCM-SHA384:AES128-GCM-SHA256:AES256-SHA256:AES128-SHA256:AES256-SHA:AES128-SHA:@SECLEVEL=0' };
/** The answer in what has come so far, or null while there's more to come. ended: the other end has hung up. */
export function readAnswer(b, ended = false) {
  const cut = b.indexOf('\r\n\r\n'); if (cut < 0) return null;
  const [first, ...lines] = b.subarray(0, cut).toString('latin1').split('\r\n'), status = Number(/^HTTP\/1\.\d (\d{3})/.exec(first)?.[1]); if (!status) throw new Error('It answered in a way I don’t know.');
  const all = lines.map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]), head = Object.fromEntries(all), cookies = all.filter(([k]) => k === 'set-cookie').map(([, v]) => v); let body = b.subarray(cut + 4);
  if (/chunked/i.test(head['transfer-encoding'] ?? '')) { const out = []; for (;;) { const e = body.indexOf('\r\n'); if (e < 0) return null; const n = parseInt(body.subarray(0, e).toString('latin1'), 16); if (!Number.isFinite(n)) throw new Error('It answered in a way I don’t know.'); if (!n) return { status, cookies, body: Buffer.concat(out) }; if (body.length < e + 4 + n) return null; out.push(body.subarray(e + 2, e + 2 + n)); body = body.subarray(e + 4 + n); } }
  const n = head['content-length'] == null ? null : Number(head['content-length']); if (n == null ? !ended : body.length < n) return null;
  return { status, cookies, body: n == null ? body : body.subarray(0, n) };
}
const once = (ip, port, tls, head, body) => new Promise((ok, no) => {
  let got = Buffer.alloc(0), done = false; const s = tls ? connectTls({ ...TLS, host: ip, port }) : net.connect({ host: ip, port }), end = (e, v) => { if (done) return; done = true; s.destroy(); e ? no(e) : ok(v); };
  const read = (ended) => { try { const r = readAnswer(got, ended); if (r) end(null, r); else if (ended) end(new Error('It hung up.')); } catch (e) { end(e); } };
  s.setTimeout(5000, () => end(new Error('It didn’t answer.'))); s.on('error', (e) => end(e)).on(tls ? 'secureConnect' : 'connect', () => s.write(Buffer.concat([Buffer.from(head, 'latin1'), body]))).on('end', () => read(true)).on('close', () => read(true));
  s.on('data', (b) => { got = Buffer.concat([got, b]); if (got.length > 1e6) return end(new Error('Too much.')); read(false); });
});
// The little web server in these plugs is picky: Node's own http client (its header names in small letters, its Connection
// header) gets an empty 400 from newer ones. So the request is written out here, the way TP-Link's app and python-kasa do,
// and if it's still turned away, with nothing in it but what has to be.
const post = async (ip, port, path, body, cookie, headers = { 'Content-Type': 'application/octet-stream' }, tls = false) => {
  const text = (more) => `POST ${path} HTTP/1.1\r\n${Object.entries({ Host: port === (tls ? 443 : 80) ? ip : `${ip}:${port}`, ...more, 'Content-Length': body.length, ...(cookie ? { Cookie: cookie } : {}) }).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`;
  const r = await once(ip, port, tls, text({ Accept: '*/*', ...headers }), body); return r.status === 400 ? once(ip, port, tls, text({}), body) : r;
};
export class WrongAccount extends Error {}
export async function klap(ip, { user = '', pass = '', port = 80, tls = false } = {}) {
  const send = (path, body, cookie) => post(ip, port, path, body, cookie, undefined, tls), mine = randomBytes(16), h1 = await send('/app/handshake1', mine);
  if (h1.status !== 200 || h1.body.length !== 48) throw new Error(`It answered in a way I don’t know (${h1.status}, ${h1.body.length}).`);
  const theirs = h1.body.subarray(0, 16), want = h1.body.subarray(16);
  // Its own account first; then that email with the password the Kasa app sets up some plugs with (ones added from Apple Home
  // among them); then the ones devices have before they're given any.
  const mail = user.trim().toLowerCase(), tries = [[user, pass], [mail, pass], ...(mail ? [[user, 'kasaSetup'], [mail, 'kasaSetup']] : []), ['kasa@tp-link.net', 'kasaSetup'], ['test@tp-link.net', 'test'], ['', '']]; let auth = null, v = 0;
  for (const [u, p] of tries) for (const n of [2, 1]) { if (auth) break; const a = authHash[n](u, p), h = n === 2 ? sha256(mine, theirs, a) : sha256(mine, a); if (timingSafeEqual(h, want)) { auth = a; v = n; } }
  if (!auth) throw new WrongAccount('That TP-Link sign-in doesn’t match this light.');
  const cookie = h1.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('TP_SESSIONID=')) ?? '';
  const h2 = await send('/app/handshake2', v === 2 ? sha256(theirs, mine, auth) : sha256(theirs, auth), cookie);
  if (h2.status !== 200) throw new Error('It refused the connection.');
  const part = (w) => sha256(Buffer.from(w), mine, theirs, auth), key = part('lsk').subarray(0, 16), iv0 = part('iv'), sig = part('ldk').subarray(0, 28); let seq = iv0.readInt32BE(28);
  return {
    v,
    async ask(request) {
      seq = (seq + 1) | 0; const n = Buffer.alloc(4); n.writeInt32BE(seq); const iv = Buffer.concat([iv0.subarray(0, 12), n]);
      const c = createCipheriv('aes-128-cbc', key, iv), data = Buffer.concat([c.update(JSON.stringify(request)), c.final()]);
      const r = await send(`/app/request?seq=${seq}`, Buffer.concat([sha256(sig, n, data), data]), cookie);
      if (r.status !== 200 || r.body.length < 48) throw new Error(`It answered ${r.status}.`);
      if (!timingSafeEqual(r.body.subarray(0, 32), sha256(sig, n, r.body.subarray(32)))) throw new Error('Its answer wasn’t signed right.');
      const d = createDecipheriv('aes-128-cbc', key, iv); return JSON.parse(Buffer.concat([d.update(r.body.subarray(32)), d.final()]).toString('utf8'));
    },
  };
}

// ---------- the one in between (AES) ----------
const sha1hex = (t) => createHash('sha1').update(t).digest('hex'), b64 = (t) => Buffer.from(t).toString('base64');
export async function aes(ip, { user = '', pass = '', port = 80, tls = false } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const say = async (path, body, cookie) => { const r = await post(ip, port, path, Buffer.from(JSON.stringify(body)), cookie, { 'Content-Type': 'application/json', Accept: 'application/json', requestByApp: 'true' }, tls); if (r.status !== 200) throw new Error(`It answered ${r.status}.`); return { j: JSON.parse(r.body.toString('utf8')), cookies: r.cookies }; };
  const hi = await say('/app', { method: 'handshake', params: { key: `-----BEGIN PUBLIC KEY-----\n${publicKey.toString('base64')}\n-----END PUBLIC KEY-----\n` } });
  if (hi.j.error_code || !hi.j.result?.key) throw new Error(`It answered in a way I don’t know (${hi.j.error_code ?? '?'}).`);
  const k = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(hi.j.result.key, 'base64')), key = k.subarray(0, 16), iv = k.subarray(16, 32);
  const id = hi.cookies.map((c) => c.split(';')[0]).find((c) => /^(?:TP_)?SESSIONID=/.test(c)), cookie = id ? `TP_SESSIONID=${id.split('=')[1]}` : ''; let token = '';
  const through = async (request) => {
    const c = createCipheriv('aes-128-cbc', key, iv), text = Buffer.concat([c.update(JSON.stringify(request)), c.final()]).toString('base64');
    const { j } = await say(`/app${token ? `?token=${encodeURIComponent(token)}` : ''}`, { method: 'securePassthrough', params: { request: text } }, cookie);
    if (j.error_code) throw new Error(`It refused (${j.error_code}).`);
    const d = createDecipheriv('aes-128-cbc', key, iv); return JSON.parse(Buffer.concat([d.update(Buffer.from(j.result.response, 'base64')), d.final()]).toString('utf8'));
  };
  // Two ways of writing the same sign-in: which one depends on the firmware.
  for (const params of [{ username: b64(sha1hex(user)), password2: b64(sha1hex(pass)) }, { username: b64(sha1hex(user)), password: b64(pass) }]) {
    const r = await through({ method: 'login_device', params, request_time_milis: Date.now() }).catch(() => null);
    if (r?.result?.token) { token = r.result.token; break; }
  }
  if (!token) throw new WrongAccount('That TP-Link sign-in doesn’t match this light.');
  return { v: 'aes', ask: through };
}

// ---------- finding them ----------
const UUID = randomUUID(), HELLO = Buffer.from('020000010000000000000000463cb5d3', 'hex');
/** A device's own words → what we keep about it. A strip is one per outlet. */
function fromOld(ip, info) {
  const s = info?.system?.get_sysinfo; if (!s) return [];
  const base = { ip, model: tidy(s.model, 20).replace(/\(.*$/, ''), kind: 'iot', bulb: !!(s.light_state || s.is_dimmable), dim: !!s.is_dimmable || s.brightness != null }, id = tidy(s.deviceId ?? s.mic_mac ?? s.mac ?? ip, 80);
  if (Array.isArray(s.children) && s.children.length) return s.children.map((c) => ({ ...base, id: `${id}/${c.id}`, child: String(c.id).length > 2 ? String(c.id) : id + c.id, name: tidy(c.alias) || 'Outlet', on: !!c.state }));
  return [{ ...base, id, name: tidy(s.alias) || base.model, on: s.light_state ? !!s.light_state.on_off : !!s.relay_state, level: s.brightness ?? s.light_state?.brightness ?? null }];
}
const fromNew = (ip, r) => { const s = r?.result; if (!s) return []; let name = ''; try { name = Buffer.from(s.nickname ?? '', 'base64').toString('utf8'); } catch { /* none */ } return [{ ip, id: tidy(s.device_id ?? ip, 80), name: tidy(name) || tidy(s.model, 20), model: tidy(s.model, 20), kind: 'smart', on: !!s.device_on, bulb: /BULB/i.test(s.type ?? ''), dim: s.brightness != null, level: s.brightness ?? null }]; };
const cards = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4' && homeAddress(i.address));
/** One broadcast (or one question, to: an address they typed): every Kasa device answers it. From every network card, as a VPN or a virtual one is often the first Windows would pick. */
export function sweep({ ms = 2500, to = null } = {}) {
  const from = to ? [] : cards().map((i) => { const a = i.address.split('.'), m = i.netmask.split('.'); return [i.address, a.map((x, k) => (Number(x) | (~Number(m[k]) & 255))).join('.')]; });
  return new Promise((done) => {
    const found = new Map(), open = [], end = () => { for (const s of open) try { s.close(); } catch { /* closed */ } done([...found.values()]); };
    const hear = (b, a) => {
      if (!homeAddress(a.address)) return;
      if (a.port === 20002) { let j = null; try { j = JSON.parse(b.subarray(16).toString('utf8')).result; } catch { /* not one of these */ } const e = j?.mgt_encrypt_schm; if (j && !found.get(a.address)?.info) found.set(a.address, { ip: a.address, port: e?.http_port ?? (e?.is_support_https ? 4433 : 80), tls: !!e?.is_support_https, model: tidy(j.device_model, 20), type: tidy(j.device_type, 30), scheme: String(e?.encrypt_type ?? j.encrypt_info?.sym_schm ?? '') }); return; }
      try { found.set(a.address, { ip: a.address, info: JSON.parse(unxor(b)) }); } catch { /* not one of these */ }
    };
    const q = xor('{"system":{"get_sysinfo":{}}}');
    for (const [mine, all] of [...from, ['0.0.0.0', to ?? '255.255.255.255']]) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true }); open.push(s); s.on('error', () => {}).on('message', hear);
      s.bind(0, mine, () => { try { s.setBroadcast(true); } catch { return; } const say = () => { for (const n of new Set(to ? [to] : [all, '255.255.255.255'])) { try { s.send(q, 9999, n, () => {}); s.send(HELLO, 20002, n, () => {}); } catch { /* closed */ } } }; say(); setTimeout(say, 500); setTimeout(say, 1200); });
    }
    setTimeout(end, ms);
  });
}

/** TP-Link's routers, cameras and hubs answer the same broadcast: only what says it's a light, plug or switch is spoken to. */
export const isLight = (d) => !!d.info || !d.type || /PLUG|BULB|SWITCH|LIGHT|STRIP|DIMMER/i.test(d.type);

export function createLights({ account, saved, keep, changed = () => {}, log = () => {}, find = sweep, port = 80 }) {
  let list = (saved() ?? []).map((l) => ({ ...l, on: null })), busy = null, error = null, notes = []; const open = new Map();
  const store = () => keep(list.map(({ on, level, ...l }) => l));
  const line = async (ip, p, how, tls = false) => { const had = open.get(ip); if (had) return had; const a = (await account()) ?? {}, k = await (how === 'aes' ? aes : klap)(ip, { ...a, port: p ?? port, tls }); open.set(ip, k); return k; };
  const askNew = async (l, req) => { try { return await (await line(l.ip, l.port, l.how, l.tls)).ask(req); } catch (e) { if (e instanceof WrongAccount) throw e; open.delete(l.ip); return (await line(l.ip, l.port, l.how, l.tls)).ask(req); } };
  /** What a light is, by the newer ways of talking. */
  async function meet(d) {
    // As it said, then the usual one: what a plug says about itself isn't always up to date.
    let first = null; const said = { port: d.port ?? port, tls: !!d.tls }, usual = said.port === port && !said.tls ? [] : [{ port, tls: false }];
    for (const { how, ...way } of [said, ...usual].flatMap((w) => (/AES/i.test(d.scheme ?? '') ? ['aes', 'klap'] : ['klap', 'aes']).map((how) => ({ how, ...w })))) {
      try {
        open.delete(d.ip); const k = await line(d.ip, way.port, how, way.tls), old = async () => fromOld(d.ip, await k.ask({ system: { get_sysinfo: {} } })), fresh = async () => fromNew(d.ip, await k.ask({ method: 'get_device_info', request_time_milis: Date.now(), terminal_uuid: UUID }));
        let r = []; for (const f of k.v === 1 || /^IOT/i.test(d.type ?? '') ? [old, fresh] : [fresh, old]) { r = await f().catch(() => []); if (r.length) break; }
        if (r.length) return r.map((l) => ({ ...l, klap: true, how, ...way }));
        throw new Error('It let me in but didn’t say what it is.');
      } catch (e) { open.delete(d.ip); if (!first || e instanceof WrongAccount) first = e; if (e instanceof WrongAccount) break; }
    }
    throw first;
  }
  const why = (e, d) => (e instanceof WrongAccount ? 'login' : /TPAP|SPAKE/i.test(d.scheme ?? '') ? 'closed' : /ECONNREFUSED|EHOSTUNREACH|ETIMEDOUT|ECONNRESET/.test(String(e?.code)) ? 'It’s there but won’t open a connection.' : tidy(e?.message, 90) || 'It didn’t answer.');
  /** How it said it talks, in short: for the log, and for a screenshot. */
  const told = (d) => [d.model || (d.info ? 'older' : '?'), d.type, d.scheme, d.port && `${d.tls ? 'tls ' : ''}${d.port}`].filter(Boolean).join(' ');
  /** only: one address they typed. Otherwise whoever answers the broadcast, and the lights known already. */
  async function look(only) {
    error = null; const seen = [], trouble = [], got = only ? [(await find({ to: only })).find((d) => d.ip === only) ?? { ip: only }] : (await find()).filter(isLight);
    log('lights', { answered: got.map(told) });
    const known = only ? [] : [...new Set(list.map((l) => l.ip))].filter((ip) => !got.some((d) => d.ip === ip)).map((ip) => ({ ...list.find((l) => l.ip === ip), scheme: undefined, known: true }));
    await Promise.all([...got, ...known].map(async (d) => {
      if (d.info) { const l = fromOld(d.ip, d.info); if (l.length) { seen.push(...l); return; } }
      if (!/KLAP|AES|TPAP|SPAKE/i.test(d.scheme ?? '') && d.klap !== true) { const l = await askOld(d.ip, { system: { get_sysinfo: {} } }, { timeout: 2500 }).then((i) => fromOld(d.ip, i), () => []); if (l.length) { seen.push(...l); return; } }
      try { seen.push(...await meet(d)); } catch (e) { if (!d.known) trouble.push({ ip: d.ip, model: d.model ?? '', why: why(e, d), how: told(d) }); }
    }));
    // One that didn't answer this time is still theirs.
    const now = new Map(seen.map((l) => [l.id, l])); list = [...list.filter((l) => !now.has(l.id)).map((l) => (only && l.ip !== only ? l : { ...l, on: null })), ...seen.map((l) => { const own = list.find((x) => x.id === l.id)?.own; return { ...l, name: own ?? l.name, own }; })].sort((a, b) => a.name.localeCompare(b.name));
    notes = trouble; if (!list.length && !trouble.length) error = 'Nothing answered. This PC and the lights have to be on the same Wi-Fi, not a guest network, with any VPN off.';
    log('lights', { found: seen.length, trouble: trouble.map((t) => `${t.model} ${t.why}`) }); store();
  }
  async function set(l, on, level = null) {
    if (!homeAddress(l.ip)) throw new Error('That light has no address at home.');
    const lv = level == null ? null : Math.max(1, Math.min(100, Math.round(level)));
    if (l.kind === 'smart') { const r = await askNew(l, { method: 'set_device_info', params: { device_on: on, ...(lv != null && l.dim ? { brightness: lv } : {}) }, request_time_milis: Date.now(), terminal_uuid: UUID }); if (r?.error_code) throw new Error(`${l.name} refused (${r.error_code}).`); }
    else {
      const ctx = l.child ? { context: { child_ids: [l.child] } } : {}, ask = (q) => (l.klap ? askNew(l, q) : askOld(l.ip, q));
      const r = await ask(l.bulb ? { 'smartlife.iot.smartbulb.lightingservice': { transition_light_state: { on_off: on ? 1 : 0, ...(lv != null ? { brightness: lv } : {}) } } } : { ...ctx, system: { set_relay_state: { state: on ? 1 : 0 } } });
      if (!l.bulb && lv != null && l.dim) await ask({ 'smartlife.iot.dimmer': { set_brightness: { brightness: lv } } });
      const code = r?.system?.set_relay_state?.err_code ?? r?.['smartlife.iot.smartbulb.lightingservice']?.transition_light_state?.err_code ?? 0; if (code) throw new Error(`${l.name} refused (${code}).`);
    }
    l.on = on; if (lv != null) l.level = lv;
  }
  const flat = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:the|my|all|lights?|lamps?|plugs?|switch)\b/g, ' ').replace(/\s+/g, ' ').trim();
const bare = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/^ ?(?:the|my) /, '').trim();
  /** The ones a name means. Its whole name comes first, so one called just "Lamp" is that one and not every light. */
  const pick = (name) => {
    const same = bare(name) ? list.filter((l) => bare(l.name) === bare(name)) : []; if (same.length) return same;
    const k = flat(name); if (!k || k === 'room') return list;
    const exact = list.filter((l) => flat(l.name) === k); return exact.length ? exact : list.filter((l) => flat(l.name) && (flat(l.name).includes(k) || k.includes(flat(l.name))));
  };
  return {
    /** at: just the one address they typed. */
    refresh(at = null) { if (at && !homeAddress(at)) return Promise.reject(new Error('That isn’t an address on your home network. They look like 192.168.1.23.')); return busy ??= look(at).catch((e) => { error = tidy(e?.message, 160); }).finally(() => { busy = null; changed(); }); },
    known: (name) => pick(name).length > 0, any: () => list.length > 0,
    /** on: true, false or 'toggle'. name: one, some ("desk") or nothing for all. → the names done; throws when none was. */
    async turn(on, name = '', level = null) { return this.switch(pick(name), on, name, level); },
    /** The very one whose button was pressed. */
    async press(id, on, level = null) { const l = list.filter((x) => x.id === id); if (!l.length) throw new Error('That light is gone. Press Look again.'); return this.switch(l, on, l[0].name, level); },
    async switch(l, on, name, level) { if (!l.length) throw new Error(list.length ? `I don’t have a light called ${name}.` : 'I haven’t found any lights yet. They’re set up on the dashboard, under Settings.');
      const to = on === 'toggle' ? !l.some((x) => x.on) : !!on, out = await Promise.allSettled(l.map((x) => set(x, to, level))); changed();
      const ok = l.filter((_, i) => out[i].status === 'fulfilled'), bad = l.filter((_, i) => out[i].status === 'rejected');
      if (!ok.length) { const e = out[0].reason; throw e instanceof WrongAccount ? e : new Error(`${bad.map((x) => x.name).join(' and ')} didn’t answer.`); }
      return { names: ok.map((x) => x.name), missed: bad.map((x) => x.name), on: to, all: l.length === list.length };
    },
    async rename(id, name) { const l = list.find((x) => x.id === id); if (l && tidy(name)) { l.name = l.own = tidy(name); store(); } }, async forget(id) { list = list.filter((x) => x.id !== id); store(); }, reset() { open.clear(); },
    state: () => ({ list: list.map(({ id, name, model, on, level, dim }) => ({ id, name, model, on, level, dim })), busy: !!busy, error, trouble: notes, locked: notes.filter((t) => t.why === 'login').length }),
  };
}
const NAME = '([a-z0-9\' ]{2,40}?)';
/** Plain words → { do: 'lights', on, name, level }, or null. */
export function lightCommand(t) {
  // "The lamp": one called that, if there is one. "The light": all of them.
  const it = (on, name = '', level = null) => ({ do: 'lights', on, name: /^(?:the|my|)$/.test(name.trim()) ? (/\blamp\b/.test(t) ? 'lamp' : '') : name.trim(), level }); let m;
  if ((m = /^(?:turn |switch |put )?(?:on|off) (?:all )?(?:the |my )?lights?$|^(?:all )?(?:the )?lights? (on|off)$/.exec(t))) return it(/\bon\b/.test(t));
  if ((m = new RegExp(`^(?:turn|switch|put) (on|off) (?:the |my )?${NAME}(?: lights?| lamps?)$`).exec(t)) || (m = new RegExp(`^(?:turn|switch|put) (?:the |my )?${NAME}(?: lights?| lamps?) (on|off)$`).exec(t))) { const on = /^(?:on|off)$/.test(m[1]) ? m[1] : m[2], name = on === m[1] ? m[2] : m[1]; return it(on === 'on', /^all(?: the)?$/.test(name) ? '' : name); }
  if (/^(?:turn|switch) (?:the |my )?lights? (?:on|off)$/.test(t)) return it(/ on$/.test(t));
  if ((m = new RegExp(`^(?:dim|set|turn|put|brighten) (?:the |my )?(?:${NAME} )?(?:lights?|lamps?)(?: (?:up|down))? (?:to|at) (\\d{1,3})(?: ?%| percent)?$`).exec(t))) return it(true, m[1] ?? '', Number(m[2]));
  if ((m = new RegExp(`^(lights? out|kill the lights?|cut the lights?)$`).exec(t))) return it(false);
  return null;
}
