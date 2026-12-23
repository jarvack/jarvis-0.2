// The World tab: God's Eye View (bilawalsidhu/gods-eye-view, MIT) running on this PC, shown in a frame of its own. It can
// be told where to look by its link; it can't reach anything of Jarvis'.
import { markSVG } from './logo.js';

export function worldView({ h, fill, press, sure, tell, getState }) {
  const cover = h('div.world-cover'), root = h('div.view.world', cover); let frame = null, port = null, seen = 0, off = 0, calm = null;
  // Less to draw: it starts with fewer layers and lighter graphics (server.mjs sets them). Its own Display panel can still change it.
  const at = (hash) => `http://127.0.0.1:${port}/?calm=${calm ? 1 : 0}${hash}`;
  const credit = () => h('p.hint', 'God’s Eye View is by Bilawal Sidhu (MIT license). Everything on it comes from public sources, fetched when you look.');
  function show(w) {
    if (frame && port === w.port && calm === (getState()?.settings.worldSmooth !== false)) return;
    frame?.remove(); port = w.port; calm = getState()?.settings.worldSmooth !== false; const wanted = w.view?.hash ?? (calm ? '#v=2&l=f.e' : '#v=2&l=f.s.e'); seen = w.view?.n ?? 0;
    frame = h('iframe', { title: 'God’s Eye View', allow: 'fullscreen; clipboard-write', referrerPolicy: 'no-referrer', src: at(wanted) }); root.prepend(frame);
  }
  function update(s) {
    const w = s.world; if (!w) return;
    if (w.status === 'on') { cover.hidden = true; show(w); if (w.view && w.view.n !== seen) { seen = w.view.n; frame.src = at(w.view.hash); } return; }
    if (frame) { frame.remove(); frame = null; port = null; } cover.hidden = false;
    const crest = h('div.crest', { innerHTML: markSVG() }), busy = { downloading: `Downloading, ${w.pct}%`, unpacking: 'Unpacking…', starting: 'Bringing it up…', ready: 'Bringing it up…' }[w.status];
    fill(cover, crest, h('h2', 'God’s Eye View'),
      busy ? [h('p', { role: 'status' }, busy), h(`div.track${w.status === 'downloading' ? '' : '.idle'}`, h('i', { style: { width: w.status === 'downloading' ? `${w.pct}%` : '40%' } }))]
      : w.status === 'absent' ? h('p', 'This copy of Jarvis was built without it. The one that updates itself has it.')
      : [h('p', 'Live planes, ships, satellites, storms, earthquakes and public cameras on a globe you can fly down into. Free, and no account needed.'), w.error ? h('p.err', w.error) : null, h('div.row', press(w.error ? 'Try again' : `Download it, ${w.mb} MB`, () => tell('world', { install: true }), 'solid')), h('p.hint', 'Once it’s here, say “show me flights over Tokyo” or “fly to the Grand Canyon”. It needs a decent graphics card.'), credit()]);
  }
  return { root, update,
    enter() { clearTimeout(off); const w = getState()?.world; if (w && w.status !== 'on') tell('world'); if (getState()) update(getState()); },
    // Two minutes away and it's unloaded, so it doesn't keep the graphics card busy.
    leave() { clearTimeout(off); off = setTimeout(() => { frame?.remove(); frame = null; port = null; }, 120_000); } };
}
