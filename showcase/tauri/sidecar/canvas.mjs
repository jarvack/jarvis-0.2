// Homework from Canvas, with an access token the user makes in their own Canvas settings. Read only: only GET is ever sent.
import { BLOCK, checkFetch } from './safety.mjs';

const DAY = 864e5, iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const tidy = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export function canvasHost(text) {
  let t = String(text ?? '').trim();
  if (!t) throw new Error("Paste your Canvas page's address.");
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
  let u; try { u = new URL(t.replace(/^http:/i, 'https:')); } catch { throw new Error("That isn't a web address."); }
  if (u.username || u.password || !u.hostname.includes('.')) throw new Error("That isn't a Canvas address.");
  return u.origin;
}
async function pull(host, token, path, get) {
  const out = [];
  for (let url = `${host}/api/v1/${path}`, n = 0; url && n < 6; n++) {
    if (new URL(url).origin !== host) break; // the token never leaves their Canvas
    const v = await checkFetch(url);
    if (v.level === BLOCK) throw new Error("That address can't be used.");
    const r = await get(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(25_000) });
    if (r.status === 401) throw new Error('Canvas refused that token. It may have expired: make a new one.');
    if (r.status === 403) throw new Error("Your school's Canvas doesn't allow this.");
    if (!r.ok) throw new Error(`Canvas answered ${r.status}.`);
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error("That address isn't a Canvas site.");
    out.push(...j);
    url = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') ?? '')?.[1] ?? null;
  }
  return out;
}
/** What's due from a week back to three weeks ahead, and what's missing. → [{ id, name, course, due, points, url, done, missing }] */
export async function readCanvas({ host, token }, get = fetch, now = Date.now()) {
  const [plan, late] = await Promise.all([
    pull(host, token, `planner/items?start_date=${iso(now - 7 * DAY)}&end_date=${iso(now + 21 * DAY)}&per_page=100`, get),
    pull(host, token, 'users/self/missing_submissions?include[]=course&filter[]=submittable&per_page=50', get).catch(() => []),
  ]);
  const link = (u) => { if (!u) return null; try { const x = new URL(u, host); return x.origin === host ? x.href : null; } catch { return null; } }, out = new Map();
  for (const p of plan) {
    if (!['assignment', 'quiz', 'discussion_topic', 'wiki_page', 'sub_assignment'].includes(p.plannable_type)) continue;
    const s = p.submissions && typeof p.submissions === 'object' ? p.submissions : {}, due = Date.parse(p.plannable?.due_at ?? p.plannable?.todo_date ?? p.plannable_date);
    if (!Number.isFinite(due)) continue;
    const id = String(p.plannable?.assignment_id ?? p.plannable_id);
    out.set(id, { id, name: tidy(p.plannable?.title, 160) || 'Assignment', course: tidy(p.context_name, 80), due, points: Number.isFinite(p.plannable?.points_possible) ? p.plannable.points_possible : null, url: link(p.html_url), done: !!(s.submitted || s.graded || s.excused || p.planner_override?.marked_complete), missing: !!s.missing });
  }
  for (const a of late) { const id = String(a.id), due = Date.parse(a.due_at); if (!out.has(id)) out.set(id, { id, name: tidy(a.name, 160) || 'Assignment', course: tidy(a.course?.name, 80), due: Number.isFinite(due) ? due : null, points: a.points_possible ?? null, url: link(a.html_url), done: false, missing: true }); else out.get(id).missing = true; }
  return [...out.values()].sort((a, b) => (a.due ?? 0) - (b.due ?? 0));
}
