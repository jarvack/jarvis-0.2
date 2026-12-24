// Settings, Phone: Jarvis on the user's iPhone, from anywhere (sidecar/phone.mjs). One step at a time, done ones ticked.
export function phoneView({ h, fill, press, sure, toggle, tell, ago, getState }) {
  const body = h('div.guard'), root = h('div.view.pages', body); let key = '', tick = 0;
  const step = (done, title, text, ...more) => h(`div.setup${done ? '.done' : ''}`, h('i', { 'aria-hidden': 'true' }, done ? '✓' : ''), h('div', h('h3', title), done ? null : h('p', text), done ? null : more));
  function code(q) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', `0 0 ${q.size} ${q.size}`); s.setAttribute('role', 'img'); s.setAttribute('shape-rendering', 'crispEdges'); s.setAttribute('aria-label', 'A code to scan with your iPhone’s camera'); p.setAttribute('d', q.d); s.append(p); return h('div.qr', s); }
  function draw() {
    const P = getState()?.phone; if (!P) return; const k = JSON.stringify(P); if (k === key) return; key = k; const t = P.tail, ready = !!t?.serving, paired = P.phones.length > 0;
    fill(body, h('h2', 'Jarvis on your iPhone'), h('p', { style: { color: 'var(--soft)', margin: '6px 0 16px' } }, 'Talk to him from anywhere and hear him answer. This PC does the work, so it has to be on and awake.'),
      h('div.opt', h('span', 'Let my phone connect', h('small', 'Only through your own private Tailscale network, and only phones you’ve paired.')), toggle('Let my phone connect', P.on, (v) => tell('phone_on', { on: v }))), P.error ? h('p.err', P.error) : null,
      !P.on ? null : h('div.panel', { style: { margin: '18px 0' } }, !t ? h('p', 'Checking for Tailscale…') : [
        step(t.installed, 'Get Tailscale on this PC', 'It’s free, and it’s the private line between your phone and this PC.', press('Download it', () => tell('phone_get'), 'solid')),
        step(t.on, 'Sign in to it here', t.installed ? 'Open Tailscale from the icons by the clock and sign in.' : 'Once it’s installed.'),
        step(ready, 'Turn on the private address', 'Windows or Tailscale may ask you to approve it once.', t.on ? press(P.busy ? 'Working…' : 'Turn it on', () => tell('phone_serve'), 'solid') : null),
        t.open ? h('p.err', 'Tailscale Funnel is on for this PC, which makes addresses public. Jarvis refuses anyone who comes in that way, but turn it off if you didn’t mean to.') : null,
        !ready ? null : [h('h3', { style: { 'margin-top': '18px' } }, 'On your iPhone'), h('ol.steps2', h('li', 'Get Tailscale from the App Store. Sign in with the same account, and leave it on.'), h('li', 'Scan this with the Camera and open it in Safari.'), h('li', 'Tap Share, then Add to Home Screen. Open Jarvis from the new icon.'), h('li', 'Pair it with a code from here.')), h('div.scan', P.qr ? code(P.qr) : null, h('div', h('p.num.addr', P.qr?.url ?? ''), P.code ? h('p.num.big-code', `${P.code.digits.slice(0, 3)} ${P.code.digits.slice(3)}`) : null, press(P.code ? 'New code' : 'Pair my phone', () => tell('phone_code'), 'solid')))],
        h('p.hint', 'If this PC goes to sleep, your phone can’t reach him. Set it to never sleep while plugged in; the screen can still turn off.'), press('Open sleep settings', () => tell('phone_sleep'), 'quiet'),
        press('Check again', () => tell('phone_look'), 'quiet')]),
      P.on && !P.speech ? h('p.hint', 'Speech isn’t downloaded on this PC yet, so for now you can only type on the phone. It’s on the Listening page.') : null,
      !paired ? null : [h('h2', 'Paired'), P.phones.map((x) => h('div.item', h('i.lv'), h('span.what', x.name, h('small', x.live ? 'Open now' : `Last seen ${ago(x.seen)}`)), sure('Remove', () => tell('phone_drop', { id: x.id }))))]);
  }
  return { root, update: draw, enter() { key = ''; draw(); tell('phone_look'); clearInterval(tick); tick = setInterval(() => { if (!getState()?.phone?.tail?.serving) tell('phone_look'); }, 6000); }, leave() { clearInterval(tick); } };
}
