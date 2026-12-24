// Settings, Screens: other displays in the house, like a Raspberry Pi (sidecar/hub.mjs).
export function screensView({ h, fill, press, sure, toggle, tell, ago, getState }) {
  const body = h('div.guard'), root = h('div.view.pages', body); let key = '';
  function draw() {
    const s = getState(), S = s?.screens; if (!S) return; const k = JSON.stringify(S); if (k === key) return; key = k; const url = S.at ? `http://${S.at}:${S.port}` : null;
    fill(body, h('h2', 'Other screens'), h('p', { style: { color: 'var(--soft)', margin: '6px 0 16px' } }, 'A Raspberry Pi, an old tablet or any browser on your home Wi-Fi can show your day. This PC stays the brain, so it has to be on.'),
      h('div.opt', h('span', 'Let other screens connect', h('small', 'Only on your home network, only after a code from here. They can look, not change anything.')), toggle('Let other screens connect', S.on, (v) => tell('screens_on', { on: v }))),
      S.error ? h('p.err', S.error) : null,
      !S.on ? null : h('div.panel', { style: { margin: '18px 0' } }, S.code ? [h('p', 'Open this on the other screen, then type the code. It works for five minutes.'), h('p.num.big-code', `${S.code.digits.slice(0, 3)} ${S.code.digits.slice(3)}`)] : h('p', url ? 'Open this address in a browser on the other screen:' : 'This PC isn’t on a home network right now.'), url ? h('p.num.addr', url) : null, h('div.row', { style: { 'margin-top': '12px' } }, press(S.code ? 'New code' : 'Pair a screen', () => tell('screens_code'), 'solid')), h('p.hint', { style: { 'margin-top': '10px' } }, 'If Windows asks about the firewall, allow private networks.')),
      !S.on ? null : [h('h2', 'Paired'), S.screens.length ? S.screens.map((x) => h('div.item', h('i.lv'), h('span.what', x.name, h('small', x.live ? 'Connected now' : `Last seen ${ago(x.seen)}`)), sure('Remove', () => tell('screens_drop', { id: x.id })))) : h('p.empty', 'None yet.'), h('h2', { style: { 'margin-top': '22px' } }, 'What they show'), S.shows.map(([id, name, on]) => h('div.opt', h('span', name), toggle(name, on, (v) => tell('screens_show', { id, on: v }))))]);
  }
  return { root, update: draw, enter() { key = ''; draw(); }, leave() {} };
}
