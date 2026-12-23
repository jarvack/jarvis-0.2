// Editing a photo or video: what has been asked for, kept as a list of settings and never burned into the original. The
// dashboard draws the same settings live (dashboard/edit.js); a finished video is made from them by FFmpeg (ffmpegArgs).
// Everything typed, said or sent by the AI comes in as one of the operations in applyEdit, which checks it.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), num = (v) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n)) throw new Error('That needs a number.'); return n; }, r3 = (n) => Math.round(n * 1000) / 1000;
export const LEVELS = { light: 'Brightness', contrast: 'Contrast', color: 'Color', warmth: 'Warmth', sharpen: 'Sharpness', blur: 'Blur', vignette: 'Vignette' };
const ONEWAY = new Set(['sharpen', 'blur', 'vignette']);
export const LOOKS = { natural: { name: 'Natural', set: {} }, vivid: { name: 'Vivid', set: { color: 35, contrast: 18 } }, bw: { name: 'Black and white', set: { color: -100, contrast: 15 } }, film: { name: 'Film', set: { color: -18, contrast: -12, warmth: 22, vignette: 25 } }, cool: { name: 'Cool', set: { warmth: -35, contrast: 8 } }, golden: { name: 'Golden hour', set: { warmth: 45, light: 8, color: 12 } }, moody: { name: 'Moody', set: { light: -18, contrast: 28, color: -25, vignette: 40 } } };
export const RATIOS = { square: 1, '1:1': 1, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9, '9:16': 9 / 16, '4:5': 4 / 5, '3:4': 3 / 4, '2:3': 2 / 3, '21:9': 21 / 9 };
export const blank = () => ({ crop: null, turn: 0, flipH: false, flipV: false, tilt: 0, light: 0, contrast: 0, color: 0, warmth: 0, sharpen: 0, blur: 0, vignette: 0, look: 'natural', texts: [], start: 0, end: null, cuts: [], speed: 1, volume: 100 });

/** The shape of the picture once turned, before cropping. */
const frame = (s, i) => (s.turn % 180 ? { w: i.h, h: i.w } : { w: i.w, h: i.h });
/** Seconds of the original that are kept: [[from, to], …]. */
export function kept(s, length) {
  let out = [[s.start, Math.min(s.end ?? length, length)]];
  for (const [a, b] of s.cuts) out = out.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]])).filter(([x, y]) => y - x > 0.05);
  return out;
}
export const lasts = (s, length) => kept(s, length).reduce((t, [a, b]) => t + b - a, 0) / s.speed;

/** One change. info: { kind: 'image' | 'video', w, h, length }. → the new settings; throws in plain words when it can't be done. */
export function applyEdit(state, op, info) {
  const s = structuredClone(state), video = info.kind === 'video', only = () => { if (!video) throw new Error('That’s for videos. This is a photo.'); }, L = info.length ?? 0;
  switch (op?.do) {
    case 'crop': {
      const f = frame(s, info);
      if (op.box) { const { x, y, w, h } = Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, num(op.box[k])])), b = { x: clamp(x, 0, 0.98), y: clamp(y, 0, 0.98) }; b.w = clamp(w, 0.02, 1 - b.x); b.h = clamp(h, 0.02, 1 - b.y); s.crop = b.w > 0.995 && b.h > 0.995 ? null : Object.fromEntries(Object.entries(b).map(([k, v]) => [k, r3(v)])); break; }
      if (op.ratio === 'none' || op.ratio === 'full') { s.crop = null; break; }
      const m = /^(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)$/.exec(String(op.ratio ?? '')), want = RATIOS[op.ratio] ?? (m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : null); if (!want || want > 10 || want < 0.1) throw new Error('Which shape? Square, 16:9, 4:5…');
      // The biggest one of that shape around the middle of what's showing.
      const c = s.crop ?? { x: 0, y: 0, w: 1, h: 1 }, shape = want * (f.h / f.w); let w = c.w, h = w / shape; if (h > c.h) { h = c.h; w = h * shape; }
      s.crop = { x: r3(c.x + (c.w - w) / 2), y: r3(c.y + (c.h - h) / 2), w: r3(w), h: r3(h) }; break;
    }
    case 'zoom': { const by = clamp(num(op.by ?? 1.2), 0.2, 5), c = s.crop ?? { x: 0, y: 0, w: 1, h: 1 }, w = clamp(c.w / by, 0.05, 1), h = clamp(c.h / by, 0.05, 1), x = clamp(c.x + (c.w - w) / 2, 0, 1 - w), y = clamp(c.y + (c.h - h) / 2, 0, 1 - h); s.crop = w > 0.995 && h > 0.995 ? null : { x: r3(x), y: r3(y), w: r3(w), h: r3(h) }; break; }
    case 'turn': { const by = (((Math.round(num(op.by ?? 90) / 90) * 90) % 360) + 360) % 360; s.turn = (s.turn + by) % 360; const c = s.crop; if (c) for (let k = 0; k < by / 90; k++) { const { x, y, w, h } = s.crop; s.crop = { x: r3(1 - y - h), y: x, w: h, h: w }; } if (by % 180) [s.flipH, s.flipV] = [s.flipV, s.flipH]; break; }
    case 'flip': { const v = op.way === 'vertical'; s[v ? 'flipV' : 'flipH'] = !s[v ? 'flipV' : 'flipH']; const c = s.crop; if (c) { if (v) c.y = r3(1 - c.y - c.h); else c.x = r3(1 - c.x - c.w); } break; }
    case 'tilt': s.tilt = clamp(Math.round((op.by != null ? s.tilt + num(op.by) : num(op.to)) * 10) / 10, -45, 45); break;
    case 'set': case 'change': { if (!Object.hasOwn(LEVELS, op.key)) throw new Error('I can’t adjust that.'); const v = op.do === 'set' ? num(op.value) : s[op.key] + num(op.by); s[op.key] = Math.round(clamp(v, ONEWAY.has(op.key) ? 0 : -100, 100)); break; }
    case 'look': { if (!Object.hasOwn(LOOKS, op.name)) throw new Error('I don’t have that look.'); for (const k of Object.keys(LEVELS)) if (k !== 'sharpen' && k !== 'blur') s[k] = 0; Object.assign(s, LOOKS[op.name].set, { look: op.name }); break; }
    case 'text': { const t = String(op.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160); if (!t) throw new Error('What should it say?'); if (s.texts.length >= 12) throw new Error('That’s enough text for one picture.'); s.texts.push({ id: (s.texts.at(-1)?.id ?? 0) + 1, text: t, x: clamp(num(op.x ?? 0.5), 0, 1), y: clamp(num(op.y ?? 0.88), 0, 1), size: clamp(num(op.size ?? 7), 2, 40), color: /^#[0-9a-f]{6}$/i.test(op.color ?? '') ? op.color : '#ffffff' }); break; }
    case 'text_edit': { const t = s.texts.find((x) => x.id === num(op.id)); if (!t) throw new Error('That text is gone.'); if (op.text != null) t.text = String(op.text).slice(0, 160); for (const [k, a, b] of [['x', 0, 1], ['y', 0, 1], ['size', 2, 40]]) if (op[k] != null) t[k] = r3(clamp(num(op[k]), a, b)); if (/^#[0-9a-f]{6}$/i.test(op.color ?? '')) t.color = op.color; break; }
    case 'text_remove': s.texts = op.id == null ? [] : s.texts.filter((x) => x.id !== num(op.id)); break;
    case 'trim': { only(); const a = op.start != null ? num(op.start) : s.start, b = op.end != null ? num(op.end) : s.end ?? L; if (!(clamp(a, 0, L) < clamp(b, 0, L) - 0.1)) throw new Error('That would leave nothing.'); s.start = r3(clamp(a, 0, L)); s.end = clamp(b, 0, L) >= L - 0.02 ? null : r3(clamp(b, 0, L)); break; }
    // "Take the last 5 seconds off": from what's kept now.
    case 'trim_by': { only(); const n = num(op.seconds), k = kept(s, L), full = k.reduce((t, [a, b]) => t + b - a, 0); if (n <= 0 || n >= full - 0.1) throw new Error('That would leave nothing.'); let left = n; if (op.from === 'end') { for (const [a, b] of k.reverse()) { if (b - a > left) { s.end = r3(b - left); break; } left -= b - a; } } else for (const [a, b] of k) { if (b - a > left) { s.start = r3(a + left); break; } left -= b - a; } break; }
    case 'cut': { only(); const a = clamp(num(op.from), 0, L), b = clamp(num(op.to), 0, L); if (b - a < 0.05) throw new Error('Cut from when to when?'); if (s.cuts.length >= 60) throw new Error('That’s a lot of cuts. Export this one first.'); const next = { ...s, cuts: [...s.cuts, [r3(a), r3(b)]].sort((x, y) => x[0] - y[0]).reduce((l, c) => { const p = l.at(-1); if (p && c[0] <= p[1]) p[1] = Math.max(p[1], c[1]); else l.push([...c]); return l; }, []) }; if (!kept(next, L).length) throw new Error('That would leave nothing.'); return next; }
    case 'uncut': only(); s.cuts = op.index == null ? [] : s.cuts.filter((_, i) => i !== num(op.index)); break;
    case 'speed': only(); s.speed = clamp(Math.round(num(op.to) * 100) / 100, 0.25, 4); break;
    case 'volume': only(); s.volume = Math.round(clamp(op.by != null ? s.volume + num(op.by) : num(op.to), 0, 300)); break;
    case 'reset': return blank();
    default: throw new Error('I don’t know that edit.');
  }
  return s;
}

/** The settings as numbers both the screen and FFmpeg use, so what's seen is what comes out. */
export function fx(s) {
  const b = 1 + s.light * 0.006, c = 1 + s.contrast * 0.006, w = s.warmth * 0.0022;
  return { r: r3(b * (1 + w)), g: r3(b), b: r3(b * (1 - w)), contrast: r3(c), saturate: r3(1 + s.color / 100), blur: r3(s.blur * 0.0002), sharpen: r3(s.sharpen * 0.012), vignette: r3(s.vignette / 100) };
}
/** How much a tilted picture grows so no corner is empty. */
export const cover = (w, h, deg) => { const a = Math.abs(deg) * Math.PI / 180; return Math.cos(a) + Math.max(w / h, h / w) * Math.sin(a); };

// ---------- a finished video ----------
const esc = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\\\\\''");
/** textFile(i): where the words of text i were written, so nothing typed ever becomes part of the command. */
export function ffmpegArgs(s, info, { input, output, audio = true, font, textFile = () => '', height = 0, fast = false }) {
  const f = fx(s), v = [], parts = kept(s, info.length), fr = frame(s, info);
  if (s.turn) v.push(...{ 90: ['transpose=1'], 180: ['hflip', 'vflip'], 270: ['transpose=2'] }[s.turn]);
  if (s.flipH) v.push('hflip'); if (s.flipV) v.push('vflip');
  if (s.tilt) { const z = cover(fr.w, fr.h, s.tilt).toFixed(4); v.push(`rotate=${(s.tilt * Math.PI / 180).toFixed(5)}:ow=iw:oh=ih:c=black`, `crop=iw/${z}:ih/${z}`); }
  if (s.crop) v.push(`crop=iw*${s.crop.w}:ih*${s.crop.h}:iw*${s.crop.x}:ih*${s.crop.y}`);
  v.push(height ? `scale=-2:'min(${height},trunc(ih/2)*2)'` : 'scale=trunc(iw/2)*2:trunc(ih/2)*2', 'setsar=1');
  if (f.r !== 1 || f.g !== 1 || f.b !== 1 || f.contrast !== 1) v.push(`lutrgb=${['r', 'g', 'b'].map((k) => `${k}='clip((val*${f[k]}-128)*${f.contrast}+128,0,255)'`).join(':')}`);
  if (f.saturate !== 1) v.push(`hue=s=${f.saturate}`);
  if (f.blur) { const w = fr.w * (s.crop?.w ?? 1), h = fr.h * (s.crop?.h ?? 1); v.push(`gblur=sigma=${Math.max(0.3, f.blur * Math.min(w, h)).toFixed(2)}`); }
  if (f.sharpen) v.push(`unsharp=5:5:${f.sharpen}`);
  if (f.vignette) v.push(`vignette=angle=${(f.vignette * 0.9).toFixed(3)}`);
  s.texts.forEach((t, i) => v.push(`drawtext=${font ? `fontfile='${esc(font)}':` : ''}textfile='${esc(textFile(i))}':expansion=none:fontcolor=${t.color.replace('#', '0x')}:fontsize=h*${(t.size / 100).toFixed(3)}:x=w*${t.x}-tw/2:y=h*${t.y}-th/2:shadowcolor=black@0.6:shadowx=2:shadowy=2`));
  const pace = []; for (let k = s.speed; Math.abs(k - 1) > 0.001;) { const n = clamp(k, 0.5, 2); pace.push(`atempo=${n}`); k = Math.round((k / n) * 1e4) / 1e4; }
  const sound = audio && s.volume > 0, g = [], n = parts.length;
  parts.forEach(([a, b], i) => { g.push(`[0:v]trim=start=${r3(a)}:end=${r3(b)},setpts=PTS-STARTPTS[v${i}]`); if (sound) g.push(`[0:a]atrim=start=${r3(a)}:end=${r3(b)},asetpts=PTS-STARTPTS[a${i}]`); });
  g.push(`${parts.map((_, i) => `[v${i}]${sound ? `[a${i}]` : ''}`).join('')}concat=n=${n}:v=1:a=${sound ? 1 : 0}[v]${sound ? '[a]' : ''}`, `[v]${[...(s.speed !== 1 ? [`setpts=PTS/${s.speed}`] : []), ...v, 'format=yuv420p'].join(',')}[vo]`);
  if (sound) g.push(`[a]${[...pace, `volume=${s.volume / 100}`].join(',')}[ao]`);
  return ['-hide_banner', '-nostdin', '-y', '-i', input, '-filter_complex', g.join(';'), '-map', '[vo]', ...(sound ? ['-map', '[ao]', '-c:a', 'aac', '-b:a', '192k'] : []), '-c:v', 'libx264', '-preset', fast ? 'veryfast' : 'medium', '-crf', fast ? '26' : '19', '-movflags', '+faststart', '-progress', 'pipe:1', output];
}

// ---------- in plain words ----------
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, sixty: 60, a: 1, an: 1, half: 0.5 };
const N = `(\\d+(?:\\.\\d+)?|\\d+:\\d\\d|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})`;
const n = (t) => (t == null ? null : /:/.test(t) ? t.split(':').reduce((a, b) => a * 60 + Number(b), 0) : WORDS[t] ?? Number(t));
const LEVEL = { bright: 'light', brightness: 'light', light: 'light', exposure: 'light', contrast: 'contrast', color: 'color', colour: 'color', colors: 'color', colours: 'color', saturation: 'color', vibrance: 'color', warmth: 'warmth', temperature: 'warmth', sharpness: 'sharpen', blur: 'blur', vignette: 'vignette' };
const MORE = { brighter: ['light', 1], lighter: ['light', 1], darker: ['light', -1], dimmer: ['light', -1], warmer: ['warmth', 1], cooler: ['warmth', -1], colder: ['warmth', -1], sharper: ['sharpen', 1], blurrier: ['blur', 1], softer: ['blur', 0.5], punchier: ['contrast', 1], 'more colorful': ['color', 1], 'more vivid': ['color', 1], 'less colorful': ['color', -1], 'more contrasty': ['contrast', 1] };
const LOOK = { 'black and white': 'bw', 'b and w': 'bw', monochrome: 'bw', grayscale: 'bw', greyscale: 'bw', vivid: 'vivid', film: 'film', vintage: 'film', cool: 'cool', golden: 'golden', 'golden hour': 'golden', moody: 'moody', cinematic: 'moody', natural: 'natural' };
/** What was said while editing → { ops } | { act: 'undo' | 'redo' | 'export' | 'play' | 'pause' | 'compare' | 'close' }, or null: one for the AI. */
export function editCommand(text) {
  const t = String(text ?? '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9:.'%+\- ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:(?:hey |ok |okay )?jarvis )/, '').replace(/^(?:(?:can|could|would|will) you |please |now |and |then |go ahead and )+/, '').replace(/(?: please| for me| sir| now)+$/, '').replace(/\.(?=\s|$)/g, '').replace(/\s+/g, ' ').trim(), it = '(?: (?:it|this|that|(?:the|this|my) (?:image|picture|photo|pic|video|clip|shot|frame)))?', one = (op) => ({ ops: [op] }); let m;
  if (/^(?:undo|undo (?:that|it)|go back|take that back)$/.test(t)) return { act: 'undo' }; if (/^redo(?: (?:that|it))?$/.test(t)) return { act: 'redo' };
  if (new RegExp(`^(?:export|save|render|finish)${it}$`).test(t)) return { act: 'export' }; if (/^(?:play|play (?:it|the video))$/.test(t)) return { act: 'play' }; if (/^(?:pause|stop the video)$/.test(t)) return { act: 'pause' };
  if (/^(?:show me )?(?:the )?(?:before(?: and after)?|original)$/.test(t)) return { act: 'compare' }; if (/^(?:start over|reset(?: (?:it|everything))?|undo everything)$/.test(t)) return one({ do: 'reset' });
  if ((m = new RegExp(`^(?:crop|cut|make|resize)${it} (?:to |into |in )?(?:an? |the )?(square|\\d+(?:\\.\\d+)?(?: ?: ?| by | x | to )\\d+(?:\\.\\d+)?|widescreen|vertical|portrait|landscape|story|tiktok|reel|shorts?|youtube|instagram)(?: (?:shape|format|size|ratio))?$`).exec(t))) { const r = m[1].replace(/ by | x | to | ?: ?/, ':'); return one({ do: 'crop', ratio: { widescreen: '16:9', landscape: '16:9', youtube: '16:9', vertical: '9:16', story: '9:16', tiktok: '9:16', reel: '9:16', short: '9:16', shorts: '9:16', portrait: '4:5', instagram: '4:5' }[r] ?? r }); }
  if (new RegExp(`^(?:uncrop|remove the crop|undo the crop)${it}$`).test(t)) return one({ do: 'crop', ratio: 'none' });
  if ((m = /^zoom (in|out)(?: (a (?:little|bit)|a lot))?$/.exec(t))) { const k = m[2] === 'a lot' ? 1.6 : m[2] ? 1.12 : 1.25; return one({ do: 'zoom', by: m[1] === 'in' ? k : 1 / k }); }
  if ((m = new RegExp(`^(?:rotate|turn)${it}(?: (?:to the )?(left|right|clockwise|counterclockwise|counter clockwise|upside down|around))?(?: (?:by )?(\\d+)(?: degrees)?)?$`).exec(t)) && (m[1] || m[2] || /^rotate/.test(t))) { const d = m[2] ? Number(m[2]) : /upside|around/.test(m[1] ?? '') ? 180 : 90, s = /left|counter/.test(m[1] ?? '') ? -1 : 1; return one(d % 90 ? { do: 'tilt', by: s * d } : { do: 'turn', by: s * d }); }
  if ((m = new RegExp(`^(?:flip|mirror)${it}(?: (horizontally|vertically|upside down))?$`).exec(t))) return one({ do: 'flip', way: /vert|upside/.test(m[1] ?? '') ? 'vertical' : 'horizontal' });
  if ((m = new RegExp(`^(?:straighten|tilt)${it}(?: (left|right))?(?: (?:by )?${N}(?: degrees?)?)?$`).exec(t)) && (m[1] || m[2])) return one({ do: 'tilt', by: (m[1] === 'left' ? -1 : 1) * (n(m[2]) ?? 1) });
  if ((m = new RegExp(`^(?:make${it} )?(?:(a (?:little|bit|tad)|slightly|much|a lot|way|even) )?(?:bit )?(${Object.keys(MORE).join('|')})(?: (?:by )?(\\d+)%?)?$`).exec(t))) { const [k, s] = MORE[m[2]]; return one({ do: 'change', key: k, by: Math.round(s * (m[3] ? Number(m[3]) : /little|bit|tad|slight/.test(m[1] ?? '') ? 8 : /much|lot|way/.test(m[1] ?? '') ? 35 : 18)) }); }
  if ((m = new RegExp(`^(?:(increase|raise|boost|add|more|turn up|bump up|lower|reduce|decrease|less|turn down) )(?:the |some |a (?:little|bit of) )?(${Object.keys(LEVEL).join('|')})(?: (?:by )?(\\d+)%?)?$`).exec(t))) return one({ do: 'change', key: LEVEL[m[2]], by: (/lower|reduce|decrease|less|down/.test(m[1]) ? -1 : 1) * (m[3] ? Number(m[3]) : 18) });
  if ((m = new RegExp(`^(?:set |put )?(?:the )?(${Object.keys(LEVEL).join('|')}) (?:to|at) (minus |-)?(\\d+)%?$`).exec(t))) return one({ do: 'set', key: LEVEL[m[1]], value: (m[2] ? -1 : 1) * Number(m[3]) });
  if ((m = new RegExp(`^(?:(?:make|turn|give|put)${it} )?(?:in |into |a |the )*(${Object.keys(LOOK).join('|')})(?: (?:look|filter|style))?(?: on(?: it)?)?$`).exec(t))) return one({ do: 'look', name: LOOK[m[1]] });
  if ((m = /^(?:add|put|write)(?: the)?(?: (?:text|words?|title|caption))?(?: (?:that says|saying))? (.{1,160}?)(?: (?:at|on|in) the (top|bottom|middle|center))$/i.exec(String(text).trim().replace(/[.!]$/, '').replace(/^(?:hey |ok )?jarvis,? /i, '').replace(/^(?:can you |please )/i, ''))) || (m = /^(?:add|put|write)(?: the)? (?:text|words?|title|caption)(?: (?:that says|saying))? (.{1,160})$/i.exec(String(text).trim().replace(/[.!]$/, '')))) return one({ do: 'text', text: m[1].replace(/^["“']|["”']$/g, ''), y: { top: 0.12, middle: 0.5, center: 0.5 }[m[2]?.toLowerCase()] ?? 0.88 });
  if (/^(?:remove|delete|take off) (?:the |all (?:the )?)?(?:text|title|caption|words)$/.test(t)) return one({ do: 'text_remove' });
  if ((m = new RegExp(`^(?:trim|cut|remove|delete|take|chop)(?: off)? (?:the )?(first|last) ${N}(?: and a half)? ?(?:s|secs?|seconds?|minutes?)(?: off)?$`).exec(t))) return one({ do: 'trim_by', from: m[1] === 'last' ? 'end' : 'start', seconds: (n(m[2]) + (/and a half/.test(t) ? 0.5 : 0)) * (/minute/.test(t) ? 60 : 1) });
  if ((m = new RegExp(`^(?:trim|cut)(?: off)? ${N} ?(?:s|secs?|seconds?) (?:off|from) (?:the )?(start|beginning|front|end)$`).exec(t))) return one({ do: 'trim_by', from: m[2] === 'end' ? 'end' : 'start', seconds: n(m[1]) });
  if ((m = new RegExp(`^(?:keep|trim(?: it)?(?: to)?)(?: only)?(?: from)? ${N}(?: ?(?:s|seconds?))? (?:to|through|until) ${N}(?: ?(?:s|seconds?))?$`).exec(t))) return one({ do: 'trim', start: n(m[1]), end: n(m[2]) });
  if ((m = new RegExp(`^(?:cut|remove|delete|take)(?: out)? (?:from |between )?${N}(?: ?(?:s|seconds?))? (?:to|through|and|until) ${N}(?: ?(?:s|seconds?))?(?: out)?$`).exec(t))) return one({ do: 'cut', from: n(m[1]), to: n(m[2]) });
  if ((m = new RegExp(`^(?:speed${it} up|make${it} faster)(?: (?:to |by )?${N}(?: ?x| times)?)?$`).exec(t))) return one({ do: 'speed', to: n(m[1]) ?? 1.5 });
  if ((m = new RegExp(`^(?:slow${it} down|slow motion|make${it} (?:slower|slow motion))(?: (?:to |by )?${N}(?: ?x| times)?)?$`).exec(t))) return one({ do: 'speed', to: m[1] ? (n(m[1]) > 1 ? 1 / n(m[1]) : n(m[1])) : 0.5 });
  if (/^(?:normal|regular) speed$/.test(t)) return one({ do: 'speed', to: 1 }); if (/^(?:mute(?: (?:it|the (?:video|sound|audio)))?|remove the (?:sound|audio)|no sound)$/.test(t)) return one({ do: 'volume', to: 0 }); if (/^unmute(?: it)?$/.test(t)) return one({ do: 'volume', to: 100 });
  if ((m = /^(?:make (?:it|the (?:video|sound|audio)) )?(louder|quieter)$/.exec(t))) return one({ do: 'volume', by: m[1] === 'louder' ? 40 : -40 });
  return null;
}
/** What was done, in a few words. */
export function editText(op, s) {
  const seconds = (x) => `${Math.floor(x / 60)}:${String(Math.round((x % 60) * 10) / 10).padStart(2, '0')}`;
  switch (op.do) {
    case 'crop': return op.ratio === 'none' || op.ratio === 'full' ? 'Uncropped.' : op.ratio ? `Cropped to ${op.ratio}.` : 'Cropped.'; case 'zoom': return op.by > 1 ? 'Closer.' : 'Wider.'; case 'turn': return 'Turned.'; case 'flip': return 'Flipped.'; case 'tilt': return 'Tilted.';
    case 'set': case 'change': return `${LEVELS[op.key]} ${s[op.key] > 0 ? '+' : ''}${s[op.key]}.`; case 'look': return `${LOOKS[op.name].name}.`; case 'text': return 'Text added.'; case 'text_edit': return 'Text changed.'; case 'text_remove': return 'Text removed.';
    case 'trim': case 'trim_by': return 'Trimmed.'; case 'cut': return `Cut ${seconds(Number(op.from))} to ${seconds(Number(op.to))}.`; case 'uncut': return 'Put back.'; case 'speed': return s.speed === 1 ? 'Normal speed.' : `${s.speed} times the speed.`; case 'volume': return s.volume ? `Sound at ${s.volume}%.` : 'Sound off.'; default: return 'Back to the original.';
  }
}
