// The Jarvis orb, with a cell fallback for grid clients.
(() => {
  const R = window.Roamie;
  // A shell of points joined into a fine mesh, turning in real depth around a lit core, with two thin instrument rings.
  // Speech pushes the shell outward from where it "hits"; thinking tightens and speeds it up.
  const N = 210, SHELL = Array.from({ length: N }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996323;
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.5 + 0.5 * Math.sin(i * 12.9898)];
  });
  // Each point joined to its nearest few.
  const LINKS = [];
  SHELL.forEach((p, i) => SHELL.map((q, j) => [Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), j]).sort((u, v) => u[0] - v[0]).slice(1, 5).forEach(([, j]) => { if (i < j || (i * 31 + j) % 3 === 0) LINKS.push([i, j]); }));
  const at = new Float32Array(N * 3);
  function gyro(c, x, y, radius, st, pen = false) {
    const ICE = '#eafaff', CYAN = '#6fdcff', BLUE = '#1f8fd6', DEEP = '#04121f';
    const t = st.reduced ? 0 : st.t, phase = st.reduced ? 0.6 : st.spin ?? 0, thinking = st.mode === 'think';
    const energy = clamp(st.voice ?? (st.mode === 'listen' ? st.heard || 0 : st.mode === 'talk' ? 0.5 + 0.4 * Math.sin(t * 14) : 0.1), 0, 1);
    c.save(); c.translate(x, y);
    const dot = (px, py, r, col, al = 1) => { c.globalAlpha = al; c.beginPath(); c.arc(px, py, r, 0, TAU); c.fillStyle = col; c.fill(); };
    const ring = (r, from, to, w, col, al) => { c.globalAlpha = al; c.beginPath(); c.arc(0, 0, r, from, to); c.strokeStyle = col; c.lineWidth = w; c.stroke(); };
    const glow = (r, col, al) => { const g = c.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, col); g.addColorStop(1, `${col}00`); c.globalAlpha = al; c.fillStyle = g; c.fillRect(-r, -r, r * 2, r * 2); };
    if (pen) { // at the size of a cursor: one broken ring and its light
      dot(0, 0, 10, DEEP, 0.75);
      for (let i = 0; i < 3; i++) ring(8, phase + i * TAU / 3, phase + i * TAU / 3 + 1.5, 1.6, i ? CYAN : ICE, 0.95);
      c.globalCompositeOperation = 'lighter'; glow(8, CYAN, 0.55); dot(0, 0, 2 + energy, ICE);
      c.restore(); return;
    }
    const R0 = radius * 0.89, big = R0 > 24, r = R0 * (thinking ? 0.72 + 0.03 * Math.sin(t * 6) : 0.78);
    // A dark lens behind it, so it reads on a white page as well as on a dark one.
    { const g = c.createRadialGradient(0, 0, 0, 0, 0, R0 * 1.12); g.addColorStop(0, `${DEEP}f0`); g.addColorStop(0.72, `${DEEP}cc`); g.addColorStop(1, `${DEEP}00`); c.fillStyle = g; c.fillRect(-R0 * 1.2, -R0 * 1.2, R0 * 2.4, R0 * 2.4); }
    c.globalCompositeOperation = 'lighter';
    glow(R0 * 1.05, BLUE, 0.4 + 0.25 * energy);
    const yaw = phase * 0.55 + st.look[0] * 0.5, pitch = -0.35 + st.look[1] * 0.3 + 0.12 * Math.sin(t * 0.7);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const step = big ? 1 : 2; // half the points when it's small, or they'd run together
    for (let i = 0; i < N; i++) {
      const p = SHELL[i];
      const wave = Math.sin(p[1] * 6 - t * 7) * Math.cos(p[0] * 4 + t * 3);
      const k = r * (1 + energy * 0.2 * wave + 0.02 * Math.sin(t * 1.3 + p[3] * 9));
      const X = p[0] * cy + p[2] * sy, Z = -p[0] * sy + p[2] * cy, Y = p[1] * cp - Z * sp, Q = p[1] * sp + Z * cp, f = 1 / (1 - Q * 0.22);
      at[i * 3] = X * k * f; at[i * 3 + 1] = Y * k * f; at[i * 3 + 2] = Q;
    }
    if (big) {
      // The mesh in three depths of brightness: one path each, so it stays cheap.
      for (const [lo, hi, al] of [[-2, -0.2, 0.1], [-0.2, 0.45, 0.26], [0.45, 2, 0.55]]) {
        c.beginPath();
        for (const [i, j] of LINKS) { const z = (at[i * 3 + 2] + at[j * 3 + 2]) / 2; if (z >= lo && z < hi) { c.moveTo(at[i * 3], at[i * 3 + 1]); c.lineTo(at[j * 3], at[j * 3 + 1]); } }
        c.globalAlpha = al; c.strokeStyle = CYAN; c.lineWidth = Math.max(0.5, R0 / 90); c.stroke();
      }
    }
    for (let i = 0; i < N; i += step) { const z = at[i * 3 + 2], n = (z + 1) / 2; dot(at[i * 3], at[i * 3 + 1], (0.3 + 0.55 * n) * Math.max(1, R0 / 50), n > 0.72 ? ICE : CYAN, 0.18 + 0.8 * n * n); }
    // The core: light, not a ball.
    const core = r * (0.24 + 0.15 * energy + 0.02 * Math.sin(t * 2));
    glow(core * 2.6, CYAN, 0.55 + 0.3 * energy); glow(core * 1.2, ICE, 0.95); dot(0, 0, core * 0.3, '#ffffff', 0.95);
    // Two instrument rings, counter-turning, and the fine scale between them.
    const o = R0 * 1.0, w = Math.max(0.9, R0 / 42), turn = phase * (thinking ? 1.6 : 0.8);
    for (const [q, len] of [[0, 1.25], [2.1, 0.5], [3.3, 1.7]]) ring(o, turn + q, turn + q + len, w, q ? CYAN : ICE, 0.85);
    ring(o * 0.915, 0, TAU, w * 0.45, CYAN, 0.28);
    if (big) { c.beginPath(); for (let i = 0; i < 48; i++) { const a = i * TAU / 48 - turn * 0.4, k = i % 4 ? 0.95 : 0.925; c.moveTo(Math.cos(a) * o * k, Math.sin(a) * o * k); c.lineTo(Math.cos(a) * o * 0.972, Math.sin(a) * o * 0.972); } c.globalAlpha = 0.45; c.strokeStyle = CYAN; c.lineWidth = w * 0.5; c.stroke(); }
    { const a = -turn * 1.7; dot(Math.cos(a) * o, Math.sin(a) * o, w * 1.5, '#ffffff', 0.95); }
    c.restore();
  }
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

  // Points spread evenly over a sphere (golden spiral). Enough to read as a globe at the default size.
  const sphere = (n) => Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const DOTS = { default: sphere(520), small: sphere(260) };

  // HUD glyphs for the blob's moments, drawn as read-outs beside the globe: heart, bolt, alarm, anger, flame.
  const GLYPH = {
    heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
    bolt: ['...##', '..##.', '.##..', '#####', '..##.', '.##..', '##...'],
    excl: ['##', '##', '##', '##', '..', '##'],
    clock: ['..###..', '.#...#.', '#..#..#', '#..##.#', '#.....#', '.#...#.', '..###..'],
    anger: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
    flame: ['..#...', '..##..', '.###.#', '.#####', '######', '##.###', '#...##', '.####.'],
  };

  R.jarvis = {
    // Voice level: rises while it talks or hears you, settles to a slow breath otherwise.
    level(st) {
      const t = st.t;
      if (st.mode === 'talk' && st.voice != null) return clamp(0.3 + st.voice * 0.9, 0, 1); // the real voice
      if (st.mode === 'talk') return clamp(0.45 + 0.35 * Math.abs(Math.sin(t * 11.3)) * Math.abs(Math.sin(t * 2.9 + 1)) + 0.2 * Math.sin(t * 23), 0, 1);
      if (st.mode === 'listen') return clamp(st.heard ?? 0.35 + 0.3 * Math.abs(Math.sin(t * 4.1)), 0, 1);
      if (st.mode === 'think') return 0.25;
      return 0.12 + 0.05 * Math.sin(t * 1.4);
    },

    // The globe. st: { t, mode, act, actA, open, look:[x,y], speed, sq, wide, dizzy, sleepy }
    // cx, cy are cells; rad the radius in cells. put(x, y, level) writes a cell, the brightest write wins.
    body(k, cx, cy, rad, st) {
      if (k.ctx) {
        if (!st.reduced) st.spin += st.dt * (st.mode === 'think' ? 3.5 : 1.04);
        return gyro(k.ctx, cx, cy, rad, st);
      }
      const { put, L, th } = k, t = st.t;
      const dots = rad < 9 ? DOTS.small : DOTS.default;
      const v = this.level(st);
      const mode = st.mode, A = st.act;
      // Spin: slow at rest, faster thinking, a quick whirl while 'hype'; dizzy wobbles it.
      const spinRate = mode === 'think' ? 1.6 : A === 'hype' ? 3 : st.sleepy > 0.5 ? 0.1 : 0.32;
      st.spin = (st.spin ?? 0) + spinRate * (st.dt ?? 0.016);
      const yaw = st.spin + st.look[0] * 0.5, pitch = -0.42 + st.look[1] * 0.25 + (st.dizzy > 0.5 ? Math.sin(t * 9) * 0.3 : 0);
      const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      // Squash from the body's bounces, and a pulse out when it hears or speaks.
      const sx = 1 + st.sq * 0.05, sy = 1 - st.sq * 0.04;
      // Upset (or a voice that's angry or shouting): a tremor.
      const shake = A === 'upset' && st.actA % 0.9 < 0.32 ? Math.sin(t * 48) * 0.6 : st.feel === 'angry' || st.feel === 'shout' ? Math.sin(t * 48) * 0.35 : 0;
      const breath = 1 + (st.sleepy > 0.5 ? 0.03 : 0.015) * Math.sin(t * 1.4);
      const wavy = mode === 'talk' || mode === 'listen' ? v : A === 'hype' ? 0.7 : 0.12;
      for (const p of dots) {
        // Ripples run over the surface: the voice raises them, a sound wave bulging the points outward.
        const band = Math.sin(p[1] * 7 - t * (mode === 'talk' ? 9 : 3)) * 0.5 + Math.sin(Math.atan2(p[2], p[0]) * 5 + t * 4) * 0.5;
        const r = rad * breath * (1 + wavy * 0.16 * band);
        let x = p[0] * cyw + p[2] * syw, z = -p[0] * syw + p[2] * cyw;
        const y = p[1] * cp - z * sp; z = p[1] * sp + z * cp;
        const px = cx + x * r * sx + shake, py = cy + y * r * sy;
        if (z < -0.15) { if (th(Math.floor(px), Math.floor(py)) < 0.5) put(px, py, 1); continue; }
        // Lit from the top left, brighter toward the viewer and on a ripple crest.
        const lam = clamp(-x * 0.45 - y * 0.6 + z * 0.66, 0, 1);
        const lv = 1 + lam * 1.6 + Math.max(0, band) * wavy * 1.4 + (z > 0.7 ? 0.4 : 0);
        put(px, py, clamp(Math.round(lv), 1, L - 1));
      }
      // The heart: a bright core that swells with the voice; it dims to a dot asleep and closes on a blink.
      const open = st.open, sleepy = st.sleepy > 0.5;
      const low = st.feel === 'sad' || st.feel === 'cry' || st.feel === 'tired'; // a sad voice: the heart shrinks
      const hr = Math.max(1, Math.round(rad * (sleepy ? 0.1 : 0.17 + v * 0.07) * (A === 'hype' ? 1.25 : low ? 0.75 : 1)));
      const hx = Math.round(cx + st.look[0] * rad * 0.18), hy = Math.round(cy + st.look[1] * rad * 0.14);
      const hh = Math.max(0, Math.round(hr * (st.wide > 0.5 ? 1.25 : Math.min(1, open))));
      for (let y = -hr - 1; y <= hr + 1; y++) for (let x = -hr - 1; x <= hr + 1; x++) {
        const d = Math.hypot(x / (hr + 0.5), y / (hh + 0.5 || 0.5));
        if (d > 1.35) continue;
        put(hx + x, hy + y, d < 0.55 ? L : d < 1 ? L - 1 : 2);
      }
      if (hh === 0) for (let x = -hr; x <= hr; x++) put(hx + x, hy, L);
      // Thinking: a short arc of light sweeping round the globe, like the HUD scanning.
      if (mode === 'think') for (let i = 0; i < 10; i++) {
        const a = t * 3.2 - i * 0.07;
        put(cx + Math.cos(a) * (rad + 2), cy + Math.sin(a) * (rad + 2) * 0.96, i < 3 ? L : i < 6 ? L - 1 : 2);
      }
    },

    // Cursor form: a HUD reticle round the body point (cx, cy), its lit heart in the middle and a tick at the
    // hotspot (hx, hy), where the arrow's tip would be. It holds still at rest (the native follower shows a still
    // picture of it while it follows); it turns while it thinks or talks.
    cursor(k, cx, cy, hx, hy, st) {
      if (k.ctx) return gyro(k.ctx, cx+3, cy+3, 10, st, true);
      const { put, L } = k, t = st.t, v = this.level(st), A = st.act;
      const busy = st.mode === 'think' || st.mode === 'talk' || st.mode === 'listen' || !!A;
      const spin = busy ? (st.spin = (st.spin ?? 0) + (st.mode === 'think' ? 2.4 : 0.9) * (st.dt ?? 0.016)) : (st.spin ?? 0);
      // Four ring arcs with gaps; the voice pushes them out a touch.
      const r = 4.6 + (st.mode === 'talk' || st.mode === 'listen' ? v * 1.1 : 0) + (A === 'hype' ? 0.8 * Math.abs(Math.sin(t * 6.5)) : 0);
      for (let i = 0; i < 64; i++) {
        if (((i + 4) % 16) < 3) continue;
        const a = (i / 64) * TAU + spin;
        put(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3);
      }
      // Bracket ticks at the diagonals.
      for (let q = 0; q < 4; q++) {
        const a = q * (TAU / 4) + TAU / 8 - spin * 0.3;
        for (let d = 6.4; d <= 7.4; d += 0.5) put(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2);
      }
      // The heart: a dot that closes to a line on a blink and dims asleep; a cross while it talks.
      const sleepy = st.sleepy > 0.5;
      if (sleepy) put(cx, cy, 2);
      else if (st.open < 0.35) { put(cx - 1, cy, L - 1); put(cx, cy, L); put(cx + 1, cy, L - 1); }
      else {
        put(cx, cy, L); put(cx + 1, cy, L - 1); put(cx - 1, cy, L - 1); put(cx, cy + 1, L - 1); put(cx, cy - 1, L - 1);
        if (st.mode === 'talk' && v > 0.55) for (const [dx, dy] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) put(cx + dx, cy + dy, 2);
      }
      // Dizzy: the heart wanders; happy: a little arc of light over it.
      if (st.happy > 0.5) for (let i = -2; i <= 2; i++) put(cx + i, cy - 2 - (Math.abs(i) === 2 ? 0 : 1), 3);
      // The hotspot: a short bright tick from the tip toward the ring, so it still reads as a pointer.
      const dx = cx - hx, dy = cy - hy, n = Math.hypot(dx, dy) || 1;
      for (let i = 0; i <= 2; i++) put(hx + (dx / n) * i, hy + (dy / n) * i, i === 0 ? L : L - 1);
      // Thinking: one bright dot chasing round the ring.
      if (st.mode === 'think') { const a = t * 5; put(cx + Math.cos(a) * r, cy + Math.sin(a) * r, L); }
    },

    // The blob's moments as HUD read-outs: a bracketed panel with the glyph, a pulsing ring and a short label.
    // Returns nothing; draws with put. gx, gy: the panel's bottom-centre cell.
    readout(k, gx, gy, icon, a, dur, small) {
      const { put, L } = k;
      const rows = GLYPH[icon];
      if (!rows) return;
      const sc = small ? 1 : 2, w = rows[0].length * sc, h = rows.length * sc;
      // Brackets fly out from the glyph and settle; they close again at the end.
      const open = smooth(a / 0.22) * (1 - smooth((a - (dur - 0.2)) / 0.2));
      if (open < 0.02) return;
      const pad = Math.round(2 + 2 * open), x0 = gx - Math.ceil(w / 2) - pad, x1 = gx + Math.floor(w / 2) + pad, y0 = gy - h - pad * 2, y1 = gy;
      const arm = Math.max(1, Math.round(3 * open));
      for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
        for (let i = 0; i <= arm; i++) { put(x + dx * i, y, L - 1); put(x, y + dy * i, L - 1); }
      }
      // A scan line drops through the panel as it opens.
      if (a < 0.4) { const sy = Math.round(y0 + (y1 - y0) * (a / 0.4)); for (let x = x0 + 1; x < x1; x++) put(x, sy, 2); }
      // The glyph: hot cells, flickering in like a projector for its first moment.
      if (a > 0.12) rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) if (row[i] === '#') {
          if (a < 0.3 && ((i * 7 + j * 3 + Math.floor(a * 40)) % 3) === 0) continue;
          for (let p = 0; p < sc; p++) for (let q = 0; q < sc; q++) put(gx - Math.ceil(w / 2) + i * sc + q, y0 + pad + j * sc + p, L);
        }
      });
      // A small bar under the panel fills over the moment, like a HUD timer.
      const fill = Math.round((x1 - x0 - 2) * clamp(a / dur, 0, 1));
      for (let x = 0; x <= x1 - x0 - 2; x++) put(x0 + 1 + x, y1 + 2, x <= fill ? 2 : 1);
    },
  };
})();
