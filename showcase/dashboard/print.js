// The 3D printer section: models they've brought in, seen from every side on the plate, with their size, what they'd weigh
// and take, the filament that's left and what's been printed. Models are read here (mesh.js) and kept by the app core.
import { readModel } from './mesh.js';
import { markSVG } from './logo.js';

const WEIGHT = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21 }, KINDS = /\.(stl|obj|3mf)$/i;
export function printView({ h, fill, press, sure, field, tell, toast, threeD, stageShow, sayDate, isOpen }) {
  let S = null, view = null, picked = null, shown = null, busy = '', plate = 256, spoolForm = null, logging = false, was = ''; try { plate = Number(localStorage.getItem('plate')) || 256; } catch { /* no storage */ }
  const stage = h('div.stage'), note = h('div.plate-note', { role: 'status' }), list = h('div.models'), rail = h('div.rail'), crest = h('div.crest', { 'aria-hidden': 'true' }); crest.innerHTML = markSVG();
  const file = h('input', { type: 'file', accept: '.stl,.obj,.3mf', multiple: true, hidden: true, onchange: async () => { const l = [...file.files]; file.value = ''; for (const f of l) await bring(f); } });
  const cover = h('div.edit-empty', crest, h('h2', 'Bring in a model'), h('p', 'Drop an STL, OBJ or 3MF here. You can turn it round, see its real size and what it would weigh, then open it in your slicer to print.'), press('Open a model', () => file.click(), 'solid'));
  const size = h('select', { 'aria-label': 'Plate size', onchange: () => { plate = Number(size.value); try { localStorage.setItem('plate', String(plate)); } catch { /* no storage */ } shown = null; look(); } }, [180, 200, 220, 235, 256, 300, 350, 400].map((n) => h('option', { value: n, selected: n === plate }, `${n} mm plate`)));
  const big = h('div.big.printer-stage', stage, cover, note), root = h('div.view.split.printer', h('div.printer-list', h('div.head', h('h2', 'Models'), press('Add', () => file.click())), list), big, rail, file);
  const model = () => S?.models.find((m) => m.id === picked) ?? S?.models[0] ?? null, mm = (s) => s.map((n) => (n < 10 ? n.toFixed(1) : Math.round(n))).join(' × ');
  const grams = (m, material = 'PLA') => { const w = Math.min(m.volume, m.area * 1.2); return ((w + (m.volume - w) * 0.15) / 1000) * WEIGHT[material]; };
  async function bring(f) {
    if (!KINDS.test(f.name)) return toast('I can open STL, OBJ and 3MF models.', true); if (f.size > 200e6) return toast('That model is over 200 MB, too big for me.', true); if (!S?.at) return toast('One moment, I’m still getting ready.', true);
    try { const r = await fetch(`${S.at}/model?name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f }); if (!r.ok) throw new Error(r.status === 507 ? 'That’s 200 models. Remove some first.' : 'I couldn’t bring that model in.'); picked = (await r.json()).id; look(); draw(); } catch (e) { toast(e.message === 'Failed to fetch' ? 'I couldn’t bring that model in.' : e.message, true); }
  }
  for (const e of ['dragover', 'drop']) root.addEventListener(e, (x) => { x.preventDefault(); if (e === 'drop') (async () => { for (const f of [...x.dataTransfer.files]) await bring(f); })(); });
  /** Puts the picked model on the plate. */
  async function look() {
    cover.hidden = !!model(); if (!isOpen()) return; const s = await threeD(stage); if (!s || !isOpen()) return; const m = model(); // as it is now: it may have changed meanwhile
    view ??= s.model(stage); if (!m) { view.clear(); shown = null; } stageShow(s, view, stage); if (!m || shown === m.id || !S?.at) return;
    const mine = shown = m.id; say('Opening…');
    try { const r = await fetch(`${S.at}/model/${m.id}`); if (!r.ok) throw new Error('Its file is gone. Remove it and bring it in again.'); const x = await readModel(m.kind, await r.arrayBuffer()); if (shown !== mine) return; view.show(x.tris, x.size, plate); if (!m.size) tell('print_measured', { id: m.id, size: x.size, volume: x.volume, area: x.area }); say(x.size[0] > plate || x.size[1] > plate ? 'Bigger than the plate. Scale or split it in your slicer.' : ''); } catch (e) { if (shown === mine) { view.clear(); say(e.message); } }
  }
  const say = (t) => { busy = t; note.textContent = busy; note.hidden = !busy; };
  function spool(s = null) {
    const name = h('input', { type: 'text', value: s?.name ?? '', placeholder: 'Black', maxLength: 40 }), left = h('input', { type: 'number', min: 0, max: 20000, value: s?.left ?? 1000 }), color = h('input', { type: 'color', value: s?.color ?? '#7fd4ff' }), kind = h('select', {}, Object.keys(WEIGHT).map((k) => h('option', { value: k, selected: k === (s?.material ?? 'PLA') }, k)));
    return h('form.stack', { onsubmit: (e) => { e.preventDefault(); tell('print_spool', { id: s?.id ?? '', name: name.value, left: left.value, color: color.value, material: kind.value }); spoolForm = null; again(); } }, h('div.row', h('div.grow', field('Name', name)), field('Color', color)), h('div.row', h('div.grow', field('Kind', kind)), h('div.grow', field('Grams left', left))), h('div.row', h('button.btn.solid', { type: 'submit' }, 'Save'), press('Cancel', () => { spoolForm = null; again(); }, 'quiet'), s ? sure('Remove', () => { tell('print_spool_out', { id: s.id }); spoolForm = null; }) : null));
  }
  function logForm(m) {
    const g = h('input', { type: 'number', min: 0, max: 20000, value: m.volume ? Math.max(1, Math.round(grams(m))) : '', 'aria-label': 'Grams used' }), on = h('select', { 'aria-label': 'Filament' }, h('option', { value: '' }, 'No spool'), S.spools.map((s, i) => h('option', { value: s.id, selected: !i }, `${s.name}, ${s.left} g`))), done = (ok) => { tell('print_done', { id: m.id, spool: on.value, grams: g.value, ok }); logging = false; again(); };
    return h('div.stack', h('div.row', h('div.grow', field('Grams used', g)), h('div.grow', field('From', on))), h('div.row', press('It worked', () => done(true), 'solid'), press('It failed', () => done(false)), press('Cancel', () => { logging = false; again(); }, 'quiet')), h('p.hint', 'Your slicer shows the exact grams.'));
  }
  const again = () => { was = ''; draw(); };
  function draw() {
    if (!S) return; const k = JSON.stringify([S, picked, spoolForm, logging]); if (k === was) return; if (rail.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName) && was) return; was = k; const m = model();
    fill(list, S.models.length ? S.models.map((x) => h('button.model', { 'aria-pressed': String(x === m), onclick: () => { picked = x.id; logging = false; look(); draw(); } }, h('b', x.name), h('small', x.size ? `${mm(x.size)} mm` : x.kind.toUpperCase()))) : h('p.empty', 'Nothing here yet.'));
    fill(rail, m ? h('div.panel', h('div.head', h('h2', m.name)), h('dl.facts', m.size ? [h('dt', 'Size'), h('dd', `${mm(m.size)} mm`), h('dt', 'Weighs about'), h('dd', `${Math.max(1, Math.round(grams(m)))} g in PLA`)] : null, h('dt', 'Added'), h('dd', sayDate(m.at))), m.size ? h('p.hint', { style: { margin: '10px 0' } }, 'Weight is a guess: three walls, 15% filled, no supports.') : null, logging ? logForm(m) : h('div.row.wrap', press('Open in my slicer', () => { tell('print_slice', { id: m.id }); toast('Opening it in your slicer…'); }, 'solid'), press('I printed it', () => { logging = true; again(); }), sure('Remove', () => tell('print_remove', { id: m.id })))) : null,
      h('div.panel', h('div.head', h('h2', 'Filament'), spoolForm === 'new' ? null : press('Add a spool', () => { spoolForm = 'new'; again(); }, 'small')), spoolForm === 'new' ? spool() : null, S.spools.map((s) => (spoolForm === s.id ? spool(s) : h('button.spool', { title: 'Change it', onclick: () => { spoolForm = s.id; again(); } }, h('i', { style: { background: s.color } }), h('span', s.name, h('small', s.material)), h(`b${s.left < 100 ? '.low' : ''}`, `${s.left} g`), h('em', h('u', { style: { width: `${Math.min(100, s.left / 10)}%`, background: s.color } }))))), !S.spools.length && spoolForm !== 'new' ? h('p.empty', 'Add your spools and I’ll count down what’s left as you print.') : null),
      S.log.length ? h('div.panel', h('div.head', h('h2', 'Printed'), h('span.num', `${S.log.filter((l) => l.ok).length} worked, ${S.log.filter((l) => !l.ok).length} failed`)), S.log.slice(0, 12).map((l) => h('div.item', h('span.t', sayDate(l.at)), h('span.what', l.model, h('small', `${l.grams} g${l.spool ? ` of ${l.spool}` : ''}${l.ok ? '' : ', failed'}`)), sure('×', () => tell('print_log_out', { id: l.id }))))) : null,
      h('div.panel', h('div.head', h('h2', 'Your printer')), field('Plate', size), h('p.hint', { style: { 'margin-top': '10px' } }, 'Prints start from your slicer for now.')));
  }
  return { root, enter() { tell('print_on'); look(); }, update() {}, hear(m) { const at = S?.at; S = m.print; if (!S.models.some((x) => x.id === picked)) picked = S.models[0]?.id ?? null; if (isOpen()) { draw(); if (shown !== picked || !at) look(); } } };
}
