// Reads the user's own grades from StudentVUE, the way its phone app does: signed in as them, read only. The password
// comes from the secret store for each sign-in and goes only to the address they typed, over https, never on a redirect.
// Two versions of the service are out there: the newer JSON one is tried first, then the older XML one.
import { BLOCK, checkFetch } from './safety.mjs';

const TIMEOUT = 30_000, MAX = 12_000_000;
export class SignInError extends Error {}

/** "example.edupoint.com", or any page of it → https://host, or throws. */
export function schoolHost(text) {
  let t = String(text ?? '').trim();
  if (!t) throw new Error("Paste your StudentVUE page's address.");
  if (/^http:\/\//i.test(t)) t = t.replace(/^http/i, 'https');
  if (!/^https:\/\//i.test(t)) t = `https://${t}`;
  let u; try { u = new URL(t); } catch { throw new Error("That isn't a web address."); }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) throw new Error("That isn't a StudentVUE address.");
  return u.origin;
}
async function post(url, { headers, body }, get) {
  const v = await checkFetch(url);
  if (v.level === BLOCK) throw new Error("That address can't be used.");
  const r = await get(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  const text = await r.text();
  if (text.length > MAX) throw new Error("The gradebook's answer was too big.");
  return { status: r.status, text };
}

// ---------- the XML one ----------
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unescapeXml = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => { if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m; const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; });
/** XML → nested { tag, <attributes in lower case>, kids }. Attributes are all this service uses. */
export function readXml(xml) {
  const root = { tag: '', kids: [] }, stack = [root];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (m[1]) { if (stack.length > 1 && stack.at(-1).tag === m[2].toLowerCase()) stack.pop(); continue; }
    const n = { tag: m[2].toLowerCase(), kids: [] };
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { const k = a[1].toLowerCase(); if (k !== 'tag' && k !== 'kids') n[k] = unescapeXml(a[2] ?? a[3] ?? ''); }
    stack.at(-1).kids.push(n);
    if (!m[4]) stack.push(n);
  }
  return root;
}
const all = (n, tag, out = []) => { for (const k of n?.kids ?? []) { if (k.tag === tag) out.push(k); all(k, tag, out); } return out; };
/** The JSON one's answer in the same shape, so both are read by the same code below. */
function fromJson(v, tag = '') {
  const n = { tag, kids: [] };
  for (const [k, x] of Object.entries(v ?? {})) {
    if (Array.isArray(x)) n.kids.push(...x.filter((y) => y && typeof y === 'object').map((y) => fromJson(y, k.toLowerCase().replace(/ies$/, 'y').replace(/s$/, ''))));
    else if (x && typeof x === 'object') n.kids.push(fromJson(x, k.toLowerCase()));
    else if (x != null && k.toLowerCase() !== 'kids' && k.toLowerCase() !== 'tag') n[k.toLowerCase()] = String(x);
  }
  return n;
}

// ---------- a gradebook → our courses ----------
const num = (s) => { const m = /-?\d+(?:\.\d+)?/.exec(String(s ?? '').replace(/,/g, '')); return m ? Number(m[0]) : null; };
const tidy = (s, n = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const dayOf = (s) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s ?? '')) ?? null; return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : /^\d{4}-\d\d-\d\d/.exec(String(s ?? ''))?.[0] ?? null; };
/** "Precalculus HN A (MAT2045A)" → "Precalculus HN A" */
const className = (t) => tidy(t, 90).replace(/\s*\([^()]*\)\s*$/, '') || 'Class';

function item(a) {
  const notes = `${a.notes ?? ''}`, score = String(a.displayscore ?? a.score ?? ''), points = String(a.points ?? '');
  const pair = /(-?[\d.,]+)\s*\/\s*([\d.,]+)/.exec(points) ?? /(-?[\d.,]+)\s*(?:out of|\/)\s*([\d.,]+)/i.exec(score);
  const got = pair ? num(pair[1]) : num(a.point ?? a.scorecalvalue), of = pair ? num(pair[2]) : num(a.pointpossible ?? a.scoremaxvalue ?? points);
  const word = score.trim().toLowerCase(), mark = `${notes} ${score}`;
  const missing = /\bmissing\b/i.test(mark) || word === 'z' || word === 'm';
  const waiting = /not (?:graded|due|scored)/i.test(mark) || (!pair && num(a.point ?? a.scorecalvalue) == null);
  const skip = /not for grading|\bexempt\b|\bexcused\b/i.test(mark) || word === 'x' || word === 'ex';
  const name = tidy(a.measure ?? a.title ?? a.name) || 'Assignment';
  return { id: tidy(a.gradebookid ?? `${name}|${a.date}`, 80), name, cat: tidy(a.type, 60), date: dayOf(a.date), due: dayOf(a.duedate), got: waiting ? null : got, of, counts: !skip, missing,
    // Schools that allow a redo flag it with an R beside the assignment.
    redo: /(?:^|[\s([*])R(?:[\s)\]*:.-]|$)/.test(notes) || /[([]R[)\]]/.test(name) || /\bre-?(?:assess|take)/i.test(`${notes} ${name}`) };
}
/** Which of a class's marks (progress, quarter, semester) is the running one: the one with assignments. */
export function readGradebook(root) {
  const book = root.kids?.length ? root : { kids: [] };
  const current = all(book, 'reportingperiod')[0], periods = [...all(book, 'reportperiod'), ...all(book, 'reportingperiod').slice(current && !current.index ? 1 : 0)].filter((p) => p.index != null)
    .map((p) => ({ index: p.index, name: tidy(p.gradeperiod, 40), start: dayOf(p.startdate), end: dayOf(p.enddate) }));
  const courses = all(book, 'course').map((c, i) => {
    const marks = all(c, 'mark'), m = [...marks].sort((a, b) => all(b, 'assignment').length - all(a, 'assignment').length)[0] ?? { kids: [] };
    const cats = all(m, 'assignmentgradecalc').filter((x) => x.type && !/^total$/i.test(x.type.trim())).map((x) => ({ name: tidy(x.type, 60), weight: num(x.weight) ?? 0 }));
    const raw = num(m.calculatedscoreraw), letter = tidy(m.calculatedscorestring, 6), items = all(m, 'assignment').map(item);
    return { id: tidy(c.courseid || c.title || String(i), 90), name: className(c.title ?? c.coursename), period: tidy(c.period, 6), teacher: tidy(c.staff, 60), mark: tidy(m.markname, 20),
      letter: /^(?:n\/?a|0|)$/i.test(letter) ? null : letter, pct: raw != null && items.some((x) => Number.isFinite(x.got)) ? raw : null, cats, items };
  });
  return { period: current ? tidy(current.gradeperiod, 40) : periods.at(-1)?.name ?? '', periods, courses };
}

const refused = (m) => /invalid user|user id or password|incorrect|not valid|login|log in|sign in|credential|locked|disabled/i.test(m);
const HEAD = { 'content-type': 'application/json', 'user-agent': 'ksoap', appnameosandversion: 'StudentVUE|Android|1.9.16' };
async function viaJson(host, user, pass, period, get) {
  const call = async (method, auth, args) => {
    const r = await post(`${host}/api/v1/mobile/PXPWebServices/${method}`, { headers: { ...HEAD, authorization: auth }, body: JSON.stringify({ arguments: { request: JSON.stringify(args) } }) }, get);
    let j; try { j = JSON.parse(r.text); } catch { throw Object.assign(new Error('no such service'), { absent: true }); }
    if (r.status === 404) throw Object.assign(new Error('no such service'), { absent: true });
    if (j.error) { const m = tidy(j.error.message, 200); throw refused(m) || r.status === 401 ? new SignInError(m) : new Error(m || 'StudentVUE had a problem.'); }
    return j;
  };
  const s = await call('AttemptLogin', `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`, { userID: null, password: null, userType: 'Student' });
  if (!s.access_token) throw new SignInError('StudentVUE refused that sign-in.');
  const g = await call('Gradebook', `Bearer ${s.access_token}`, { reportPeriod: period ?? '', concurrentSchOrgYearGU: '', childIntID: 0, languageCode: 'en' });
  const book = g.data?.traditionalGradebook;
  if (!book) throw new Error('StudentVUE has no gradebook to show for you right now.');
  return fromJson(book);
}
const esc = (s) => String(s).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
async function viaXml(host, user, pass, period, get) {
  const parms = `<Parms><ChildIntID>0</ChildIntID>${period != null && period !== '' ? `<ReportPeriod>${esc(period)}</ReportPeriod>` : ''}</Parms>`;
  const body = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ProcessWebServiceRequest xmlns="http://edupoint.com/webservices/"><userID>${esc(user)}</userID><password>${esc(pass)}</password><skipLoginLog>1</skipLoginLog><parent>0</parent><webServiceHandleName>PXPWebServices</webServiceHandleName><methodName>Gradebook</methodName><paramStr>${esc(parms)}</paramStr></ProcessWebServiceRequest></soap:Body></soap:Envelope>`;
  const r = await post(`${host}/Service/PXPCommunication.asmx`, { headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: 'http://edupoint.com/webservices/ProcessWebServiceRequest' }, body }, get);
  const inner = /<ProcessWebServiceRequestResult[^>]*>([\s\S]*?)<\/ProcessWebServiceRequestResult>/.exec(r.text)?.[1];
  if (inner == null) throw Object.assign(new Error("That address isn't a StudentVUE site, or it doesn't let apps in."), { absent: true });
  const root = readXml(unescapeXml(inner)), err = all(root, 'rt_error')[0];
  if (err) { const m = tidy(err.error_message, 200); throw refused(m) ? new SignInError(m) : new Error(m || 'StudentVUE had a problem.'); }
  return root;
}
/** Their gradebook now, or for a reporting period (its index). get: fetch, for tests. */
export async function readStudentVue({ host, user, pass, period = '' }, get = fetch) {
  try { return readGradebook(await viaJson(host, user, pass, period, get)); }
  // One wrong password, one try: a second one on the older service would count towards a lockout.
  catch (e) { if (!e.absent) throw e; }
  return readGradebook(await viaXml(host, user, pass, period, get));
}
