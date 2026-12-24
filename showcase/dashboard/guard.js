import { markSVG } from './logo.js';
// The Protection page: how Windows' own antivirus is doing, and scans (sidecar/protect.mjs).
export function guardView({ h, fill, press, tell, ago }) {
  const head = h('div'), found = h('div'), root = h('div.view.pages', h('div.guard', head, found)); let tick = 0, G = null; const crest = () => { const i = h('i', { 'aria-hidden': 'true' }); i.innerHTML = markSVG(); return i; };
  const mins = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function draw() {
    if (!G) return; const s = G.status, scan = G.scan, there = G.threats.filter((t) => t.state === 'there');
    fill(head, h(`div.shield${!s ? '' : s.ok && !there.length ? '.good' : '.warn'}`, crest(), h('div', h('h2', scan ? `Scanning ${scan.kind === 'quick' ? 'this PC' : scan.name}` : there.length ? 'Something needs you' : s?.line ?? (G.error || 'Asking Windows…')), h('p', scan ? `${mins(Date.now() - scan.at)} so far. You can keep using your PC.` : s?.scanned ? `Last quick scan ${ago(s.scanned)}.` : s?.other ? 'It does the watching and the scanning. I only check that it’s on.' : 'Microsoft Defender watches new files as they arrive.'), s?.problems.slice(s.ok || there.length ? 0 : 1).map((p) => h('p.err', p)))),
      h('div.row.wrap', { style: { margin: '18px 0 26px' } }, h('button.btn.solid', { disabled: !!scan || !s?.canScan, onclick: () => tell('guard_scan', { what: 'quick' }) }, 'Quick scan'), h('button.btn', { disabled: !!scan || !s?.canScan, onclick: () => tell('guard_scan', { what: 'downloads' }) }, 'Scan Downloads'), s?.stale ? press('Update what it knows', () => tell('guard_update')) : null, press('Windows Security', () => tell('guard_open'), 'quiet')));
    fill(found, h('h2', 'What it found'), G.threats.length ? G.threats.map((t) => h('div.item', h(`i.lv${t.state === 'there' ? '.l3' : ''}`), h('span.what', t.name, h('small', [{ gone: 'Dealt with', allowed: 'You allowed it', there: 'Still there. Open Windows Security to remove it' }[t.state], t.where].filter(Boolean).join('. '))), h('span.t', t.at ? ago(t.at) : ''))) : h('p.empty', s ? 'Nothing. Good.' : ''), h('p.hint', { style: { 'margin-top': '18px' } }, 'This runs the antivirus built into Windows, not one of my own: it learns about new viruses daily and can look where no app may. Say “scan for viruses” any time.'));
  }
  return { root, update(s) { G = s.guard ?? null; draw(); }, enter() { tell('guard'); clearInterval(tick); tick = setInterval(() => G?.scan && draw(), 1000); }, leave() { clearInterval(tick); } };
}
