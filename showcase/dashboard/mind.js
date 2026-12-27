// Home's middle: a mind. Thousands of fibres wound over folded layers with dust lying on them, thoughts travelling along,
// and turning rings outside. What's late glows white on it (warn). One canvas of its own, drawn only while Home is open.
/** get: rest, listen, think or talk. level: how loud he or they are, 0 to 1. Null where there's no WebGL. */
export function startMind(cv, get, level = () => null) {
  const gl = cv.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false }); if (!gl) return null;
  let s = 77; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, V = [], add = (x, y, z, t, seed, kind, b) => V.push(x, y, z, t, seed, kind, b), pts = [];
  const n3 = (x, y, z) => Math.sin(1.7 * x + 2.3 * y) * Math.cos(1.9 * z - 1.1 * x) + .55 * Math.sin(3.7 * y - 2.9 * z + 1.3) * Math.cos(3.1 * x + .7) + .3 * Math.sin(6.1 * x + 4.3 * z) * Math.cos(5.3 * y);
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // Folded like a cortex: ridges, and a cleft down the middle.
  const skin = (d, r) => { const f = Math.sin(7 * n3(d[0] * .9, d[1] * .9, d[2] * .9)), cleft = Math.exp(-d[0] * d[0] * 38) * (d[1] > -.35 ? 1 : 0); const k = r * (1 + .075 * f - .2 * cleft * r); return [d[0] * k * 1.04, d[1] * k * .93, d[2] * k * 1.08]; };

  const sph = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)], ball = () => { const u = rnd() * 2 - 1, a = rnd() * 6.2832, q = Math.sqrt(1 - u * u); return [q * Math.cos(a), u, q * Math.sin(a)]; }, mul = (v, r) => v.map((x) => x * r);
  const RINGS = [[1.2, 260, .035, 9, .78], [1.235, 260, .0, 5, .6], [1.3, 180, .085, 4, .5], [1.38, 360, .02, 14, .86], [1.46, 120, .05, 3, .42]];
  const rings = () => RINGS.forEach(([r, n, tk, cuts, fr], ri) => { for (let i = 0; i < n; i++) { const a = i / n * 6.2832, a2 = (i + 1) / n * 6.2832, c = i / n * cuts % 1; if (c >= fr) continue; const at = (q, x, z = 0) => [q * Math.cos(x), q * Math.sin(x), z]; const L = (A, B, b) => { add(...A, i / n, ri, 10 + ri, b); add(...B, (i + 1) / n, ri, 10 + ri, b); }; L(at(r, a), at(r, a2), .8); if (tk) L(at(r, a), at(r - tk * (i % 10 ? .55 : 1.2), a), i % 10 ? .45 : 1); if (ri === 2) for (const z of [.02, .04, .06]) L(at(r, a, z), at(r, a2, z), .6); if (ri === 1 && c < .25) for (const d of [.008, .016, .024]) L(at(r + d, a), at(r + d, a2), .9); } });
  function weave(n, steps, h, r, li, bmin = .35) { for (let i = 0; i < n; i++) { let d = ball(); const seed = rnd(), b = bmin + (1 - bmin) * rnd(), m = Math.floor(steps * (.45 + .75 * rnd())); let p = skin(d, r); for (let k = 0; k < m; k++) { const e = .02, q = li * 3.1, f = (x, y, z) => n3(x * 1.5 + q, y * 1.5, z * 1.5 - q), f0 = f(...d), g = [f(d[0] + e, d[1], d[2]) - f0, f(d[0], d[1] + e, d[2]) - f0, f(d[0], d[1], d[2] + e) - f0], t = norm(cross(d, g)); d = norm(d.map((x, j) => x + t[j] * h)); const w = skin(d, r); add(...p, k / m, seed, li, b); add(...w, (k + 1) / m, seed, li, b); p = w; } if (rnd() < .2) pts.push(...p, 1, seed, li, b); } }
  const core = (r, n) => weave(n, 34, .06, r, 3, .6);
  /** Both: the scan's dust lying over the threads, on the same folds. */
  { for (let i = 0; i < 40000; i++) { const la = Math.asin(rnd() * 2 - 1), k = rnd(), r = k < .7 ? 1.015 : .8; pts.push(...skin(sph(la, rnd() * 6.2832), r), rnd(), rnd(), 6, .25 + .75 * rnd() * rnd()); } weave(560, 46, .021, 1, 0, .25); weave(300, 40, .026, .8, 1, .3); weave(200, 36, .034, .56, 2); weave(520, 34, .06, .3, 3, .5); rings(); }
  const nL = V.length / 7; const buf = new Float32Array(V.length + pts.length); for (let i = 0; i < V.length; i++) buf[i] = V[i]; for (let i = 0; i < pts.length; i++) buf[V.length + i] = pts[i]; const nP = pts.length / 7;
  const vs = `precision highp float;attribute vec3 p;attribute vec4 a;uniform float T,flow,amp,act,dpr,asp,pt;uniform mat3 M;uniform mat3 R[5];uniform vec3 H[4];uniform vec3 A[2];uniform vec2 W;uniform float G;varying float al;varying vec3 col;
  void main(){float t=a.x,seed=a.y,k=a.z,b=a.w;vec3 q=p;float hot=0.,run=0.,wa=0.;float gs=k<9.5?fract(seed*7.7)*.45:.5;float gr=smoothstep(gs,gs+.5,G);
   if(k<9.5){vec3 d=normalize(p+1e-4);for(int i=0;i<4;i++)hot+=smoothstep(.62,1.,dot(d,H[i]));hot*=act;wa=smoothstep(.86,.985,dot(d,A[0]))*W.x+smoothstep(.92,.992,dot(d,A[1]))*W.y;hot+=wa*.55;
    float wob=sin(T*.9+seed*6.28+p.y*3.)*.012+sin(T*.5+p.x*4.+p.z*3.)*.014;float snd=amp*(.55*sin(p.y*7.-T*9.)+.45*sin(p.x*9.+T*7.+p.z*5.));q=p*(1.+wob+.075*snd+.035*hot);
    float f=fract(t*.8-T*flow*(.35+seed*.7)+seed*13.);run=pow(f,14.)*step(fract(seed*57.3),.42+.5*hot);q=M*q;}
   else{int i=int(k-9.5);mat3 m=R[0];if(i==1)m=R[1];if(i==2)m=R[2];if(i==3)m=R[3];if(i==4)m=R[4];q=m*q;run=pow(fract(t-T*(.05+.03*seed)),22.)*.9;}
   q*=k<9.5?mix(.04,1.,gr):mix(1.7,1.,gr);float z=q.z;float w=1./(1.-z*.24);gl_Position=vec4(q.x*w*.56/asp,q.y*w*.56,0.,1.);
   float dep=smoothstep(-1.15,1.1,z);float inner=(k<3.5)?mix(1.,1.35,k/3.):1.;
   float base=k<9.5?(.03+.55*dep*dep*dep)*b*inner:(.16+.95*dep)*b;if(k>3.5&&k<4.5)base*=.32;
   float mid=(k>2.5&&k<3.5)?1.25:1.;al=base*mid*(1.+1.5*hot+amp*.7*mid)+run*(.35+.65*dep)*(k<9.5?1.:.6);
   col=mix(vec3(.03,.27,.66),vec3(.26,.74,1.),clamp(dep*.9+hot*.4,0.,1.));col=mix(col,vec3(.9,.98,1.),clamp(run*1.1+hot*.26+(k>2.5&&k<3.5?.1+amp*.45:0.),0.,1.));
   col=mix(col,vec3(.93,.985,1.),clamp(wa*1.1,0.,.9));al*=gr;
   float ed=smoothstep(1.,.86,length(gl_Position.xy));al*=ed;
   if(pt>.5&&k>5.5&&k<6.5){al*=1.7;gl_PointSize=dpr*(.85+.75*b+.9*hot)*w;}else if(pt>.5){al=ed*(.25+.75*dep)*(.35+hot+.5*step(.93,fract(seed*31.+T*.25)));gl_PointSize=dpr*(2.2+3.2*hot+2.*step(.93,fract(seed*31.+T*.25)))*w;}}`;
  const fs = `precision highp float;varying float al;varying vec3 col;uniform float pt;void main(){float a=al;if(pt>.5){float d=length(gl_PointCoord-.5)*2.;a*=smoothstep(1.,.1,d);}a=clamp(a,0.,1.);gl_FragColor=vec4(col*a,a*.5);}`;
  const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; }, pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW); for (const [n, c, o] of [['p', 3, 0], ['a', 4, 12]]) { const l = gl.getAttribLocation(pr, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 28, o); }
  const U = (n) => gl.getUniformLocation(pr, n), u = Object.fromEntries(['T', 'flow', 'amp', 'act', 'dpr', 'asp', 'pt', 'M', 'R', 'H', 'A', 'W', 'G'].map((n) => [n, U(n)])); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const rot = (x, y, z) => { const [a, b, c, d, e, f] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)]; return [c * e, b * d * e + a * f, -a * d * e + b * f, -c * f, -b * d * f + a * e, a * d * f + b * e, d, -b * c, a * c]; };
  const now = { flow: .3, amp: 0, act: .4, spin: .1, T: 0, turn: .5, ph: 0 }, WANT = { rest: [.22, 0, .45, .07], listen: [.34, .12, .55, .05], think: [1.05, .05, 1.25, .34], talk: [.5, .8, .8, .12] };
  const frame = (dt, mx = 0, my = 0, warn = [0, 0], grow = 1) => {
    const [f, a, c, sp] = WANT[get()], e = 1 - Math.exp(-dt * 3), voice = a && a * Math.min(1, (level() ?? 0) * 1.5); now.T += dt; now.ph += dt * now.flow; now.flow += (f - now.flow) * e; now.act += (c - now.act) * e; now.spin += (sp - now.spin) * e; now.amp += (voice - now.amp) * (1 - Math.exp(-dt * 16)); now.turn += now.spin * dt;
    const W = cv.width, HH = cv.height, T = now.T; gl.viewport(0, 0, W, HH); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(u.T, T); gl.uniform1f(u.flow, now.ph / Math.max(T, .001)); gl.uniform1f(u.amp, now.amp); gl.uniform1f(u.act, now.act); gl.uniform1f(u.dpr, W / 900 * 1.15); gl.uniform1f(u.asp, W / HH);
    gl.uniformMatrix3fv(u.M, false, rot(.28 + .1 * Math.sin(T * .21) + my * .25, now.turn + mx * .35, .06 * Math.sin(T * .17)));
    const k = now.turn; gl.uniformMatrix3fv(u.R, false, [rot(1.18 + .1 * Math.sin(T * .3), .3, k * 1.5), rot(.5, 1.02 + .12 * Math.sin(T * .23), -k * 1.1), rot(-.95, .42 + .1 * Math.sin(T * .19), k * .8), rot(.25, -.5, -k * 1.9), rot(1.42, -.62 + .14 * Math.sin(T * .27), k)].flat());
    const h = []; for (let i = 0; i < 4; i++) { const q = T * (.23 + i * .07) * (1 + now.act * .4) + i * 1.9, y = Math.sin(q * .7 + i * 2.1) * .85, r = Math.sqrt(1 - y * y); h.push(r * Math.cos(q), y, r * Math.sin(q)); } gl.uniform3fv(u.H, h);
    { const m = rot(.28 + .1 * Math.sin(T * .21) + my * .25, now.turn + mx * .35, .06 * Math.sin(T * .17)), back = (v) => [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]); gl.uniform3fv(u.A, [...back([-.62, .28, .73]), ...back([-.30, -.62, .72])]); const B = .8 + .2 * Math.sin(T * 2.1); gl.uniform2f(u.W, warn[0] * B, warn[1] * B); gl.uniform1f(u.G, grow); } gl.uniform1f(u.pt, 0); gl.drawArrays(gl.LINES, 0, nL); gl.uniform1f(u.pt, 1); gl.drawArrays(gl.POINTS, nL, nP);  return now;
  };
  return frame;
}
