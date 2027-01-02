// Where updates and big downloads come from: this project's releases on GitHub. While that page is public nothing here is
// needed. Once it's private, GitHub wants a key: one he makes himself that can only read this one project. It's kept in
// the encrypted store, and is only ever sent to api.github.com (GitHub's redirect to the file carries no key).
export const REPO = 'jarvack/jarvis-0.2', KEY_NAME = 'github-updates';
const API = `https://api.github.com/repos/${REPO}`;
/** What's wrong with a typed key, or null. Only the kind that can be held to one project and to reading. */
export function keyTrouble(k) {
  if (/^gh[pousr]_/.test(k)) return 'That’s GitHub’s older kind of key, which can do far too much. Make a fine-grained one with the button above.';
  return /^github_pat_[A-Za-z0-9_]{20,250}$/.test(k) ? null : 'That doesn’t look like a GitHub key. It starts with github_pat_.';
}
export class KeyError extends Error {}
const WHY = { 401: 'GitHub doesn’t accept the update key any more. It has probably run out: make a new one in Settings, Updates.', 403: 'GitHub turned the update key down. Check it has Contents set to read only.', 404: 'The update key can’t see the Jarvis project. Make it again with jarvis-0.2 picked and Contents set to read only.' };

export function createSource({ key, get = fetch }) {
  async function ask(path) {
    let r; try { r = await get(`${API}${path}`, { signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${key()}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'Jarvis' } }); } catch { throw new KeyError('I couldn’t reach GitHub. Check your internet.'); }
    if (!r.ok) throw new KeyError(WHY[r.status] ?? `GitHub answered ${r.status}. Try again in a minute.`); return r;
  }
  const file = (rel, want) => { const a = (Array.isArray(rel?.assets) ? rel.assets : []).find((x) => want(String(x?.name))); return Number.isInteger(a?.id) ? `${API}/releases/assets/${a.id}` : null; };
  return {
    on: () => !!key(),
    /** Is the page private yet, and until when does the key last? Throws in plain words when the key's no good. */
    async look() {
      const r = await ask(''), j = await r.json(), end = Date.parse(String(r.headers.get('github-authentication-token-expiration') ?? '').replace(' UTC', 'Z').replace(' ', 'T'));
      await ask('/releases/latest'); return { private: j.private === true, until: Number.isFinite(end) ? end : null };
    },
    /** The newest release: where its feed and its installer are, for the updater. */
    async latest() {
      const rel = await (await ask('/releases/latest')).json(), feed = file(rel, (n) => n === 'latest.json'), setup = file(rel, (n) => /_x64-setup\.exe$/.test(n));
      if (!feed || !setup) throw new KeyError('The newest version isn’t finished yet. Try again in a few minutes.'); return { feed, file: setup };
    },
    /** fetch, for this project's own release files: with the key when there is one, as usual for anything else. */
    async fetch(url, opts = {}) {
      const m = new RegExp(`^https://github\\.com/${REPO.replace(/\./g, '\\.')}/releases/download/([\\w.-]+)/([\\w.-]+)$`).exec(String(url)); if (!m || !key()) return get(url, opts);
      const at = file(await (await ask(`/releases/tags/${m[1]}`)).json(), (n) => n === m[2]); if (!at) throw new KeyError('That download isn’t on GitHub any more.');
      return get(at, { ...opts, headers: { authorization: `Bearer ${key()}`, accept: 'application/octet-stream', 'user-agent': 'Jarvis' } });
    },
  };
}
