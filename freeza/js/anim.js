// Toca as animações GeckoLib (.animation.json) do DragonMine Z nos ossos montados por geo.js.
// Rotação: X e Y invertidos (como o GeckoLib faz), em graus; posição em px com X invertido; escala direta.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const M = {
  sin: x => Math.sin(x * D2R), cos: x => Math.cos(x * D2R), abs: Math.abs, sqrt: Math.sqrt, pow: Math.pow,
  min: Math.min, max: Math.max, floor: Math.floor, round: Math.round, exp: Math.exp, pi: Math.PI,
  clamp: (v, a, b) => Math.min(b, Math.max(a, v)), lerp: (a, b, t) => a + (b - a) * t,
  random: (a, b) => a + Math.random() * (b - a), trunc: Math.trunc,
};
const molangCache = new Map();
function compile(v) {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return 0;
  const s = v.trim();
  if (s === '') return 0;
  if (!isNaN(+s)) return +s;
  if (molangCache.has(s)) return molangCache.get(s);
  let e = s.toLowerCase()
    .replace(/(query|q)\.anim_time/g, 't')
    .replace(/(query|q)\.[a-z_]+/g, '0')
    .replace(/(variable|v)\.[a-z_]+/g, '0')
    .replace(/math\./g, 'M.');
  let f;
  try { f = new Function('t', 'M', `return (${e});`); f(0, M); } catch (err) { f = 0; }
  molangCache.set(s, f);
  return f;
}
const ev = (c, t) => (typeof c === 'function' ? (+c(t, M) || 0) : c);

function vec(raw) {
  if (raw == null) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) raw = raw.vector ?? raw.post ?? raw.pre;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) raw = raw.vector;
  if (!Array.isArray(raw)) raw = [raw, raw, raw];
  return raw.map(compile);
}

// suavizações usadas pelo GeckoLib (só as comuns; o resto vira linear)
const EASE = {
  linear: x => x, step: x => (x < 1 ? 0 : 1),
  easeinsine: x => 1 - Math.cos((x * Math.PI) / 2), easeoutsine: x => Math.sin((x * Math.PI) / 2),
  easeinoutsine: x => -(Math.cos(Math.PI * x) - 1) / 2,
  easeinquad: x => x * x, easeoutquad: x => 1 - (1 - x) * (1 - x),
  easeinoutquad: x => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
  easeincubic: x => x * x * x, easeoutcubic: x => 1 - Math.pow(1 - x, 3),
  easeinoutcubic: x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  easeinexpo: x => (x === 0 ? 0 : Math.pow(2, 10 * x - 10)), easeoutexpo: x => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  easeinback: x => 2.70158 * x * x * x - 1.70158 * x * x,
  easeoutback: x => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2),
};

function buildTrack(ch, kind) {
  if (ch == null) return null;
  let entries;
  if (Array.isArray(ch) || typeof ch !== 'object' || ch.vector) entries = [['0', ch]];
  else entries = Object.entries(ch);
  const kfs = entries.map(([time, k]) => {
    const isObj = k && typeof k === 'object' && !Array.isArray(k);
    const pre = vec(isObj && k.pre !== undefined ? k.pre : k);
    const post = vec(isObj && k.post !== undefined ? k.post : k);
    return {
      t: +time, pre, post,
      lerp: isObj && k.lerp_mode === 'catmullrom' ? 'catmull' : 'linear',
      ease: isObj && k.easing ? EASE[String(k.easing).toLowerCase()] || null : null,
    };
  }).filter(k => k.pre && k.post).sort((a, b) => a.t - b.t);
  return kfs.length ? { kfs, kind } : null;
}

function evalVec(c, t, out) { out[0] = ev(c[0], t); out[1] = ev(c[1], t); out[2] = ev(c[2], t); return out; }
const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0], Dv = [0, 0, 0];
function catmull(p0, p1, p2, p3, x) {
  const x2 = x * x, x3 = x2 * x;
  return 0.5 * ((2 * p1) + (-p0 + p2) * x + (2 * p0 - 5 * p1 + 4 * p2 - p3) * x2 + (-p0 + 3 * p1 - 3 * p2 + p3) * x3);
}
function sample(track, t, out) {
  const k = track.kfs;
  if (t <= k[0].t || k.length === 1) return evalVec(k[0].pre, t, out);
  const last = k[k.length - 1];
  if (t >= last.t) return evalVec(last.post, t, out);
  let i = 0;
  while (i < k.length - 2 && t >= k[i + 1].t) i++;
  const a = k[i], b = k[i + 1];
  let x = (t - a.t) / Math.max(1e-6, b.t - a.t);
  if (b.ease) x = b.ease(x);
  evalVec(a.post, t, A); evalVec(b.pre, t, B);
  if (a.lerp === 'catmull' || b.lerp === 'catmull') {
    evalVec((k[i - 1] || a).post, t, C); evalVec((k[i + 2] || b).pre, t, Dv);
    for (let j = 0; j < 3; j++) out[j] = catmull(C[j], A[j], B[j], Dv[j], x);
  } else for (let j = 0; j < 3; j++) out[j] = A[j] + (B[j] - A[j]) * x;
  return out;
}

const compiledCache = new WeakMap();
function compileAnim(raw) {
  if (compiledCache.has(raw)) return compiledCache.get(raw);
  const bones = {};
  let maxT = 0;
  for (const [bn, ch] of Object.entries(raw.bones || {})) {
    const tr = { rot: buildTrack(ch.rotation, 'rot'), pos: buildTrack(ch.position, 'pos'), scl: buildTrack(ch.scale, 'scl') };
    for (const k of ['rot', 'pos', 'scl']) if (tr[k]) maxT = Math.max(maxT, tr[k].kfs[tr[k].kfs.length - 1].t);
    bones[bn] = tr;
  }
  const c = { bones, length: raw.animation_length || maxT, loop: raw.loop };
  compiledCache.set(raw, c);
  return c;
}

const tmp = [0, 0, 0];
// pose de uma animação num instante: {osso: {r:[x,y,z] rad, p:[x,y,z] blocos, s:[x,y,z]}}
function poseAt(anim, t, out) {
  for (const bn in anim.bones) {
    const tr = anim.bones[bn];
    const o = out[bn] || (out[bn] = { r: [0, 0, 0], p: [0, 0, 0], s: [1, 1, 1], has: 0 });
    o.has = 1;
    if (tr.rot) { sample(tr.rot, t, tmp); o.r[0] = -tmp[0] * D2R; o.r[1] = -tmp[1] * D2R; o.r[2] = tmp[2] * D2R; } else { o.r[0] = o.r[1] = o.r[2] = 0; }
    if (tr.pos) { sample(tr.pos, t, tmp); o.p[0] = -tmp[0] / 16; o.p[1] = tmp[1] / 16; o.p[2] = tmp[2] / 16; } else { o.p[0] = o.p[1] = o.p[2] = 0; }
    if (tr.scl) { sample(tr.scl, t, tmp); o.s[0] = tmp[0]; o.s[1] = tmp[1]; o.s[2] = tmp[2]; } else { o.s[0] = o.s[1] = o.s[2] = 1; }
  }
  return out;
}

export class Animator {
  constructor(model, lib) {
    this.model = model; this.lib = lib;
    this.cur = null; this.prev = null; this.fade = 0; this.fadeDur = 0;
    this.poseA = {}; this.poseB = {};
  }
  has(name) { return !!this.lib[name]; }
  /** opts: loop (true/false/'hold'), speed, fade, from, to (corta a animação em 'to' segundos), onEnd */
  play(name, opts = {}) {
    const raw = this.lib[name];
    if (!raw) { console.warn('animação não existe', name); return; }
    const anim = compileAnim(raw);
    const loop = opts.loop !== undefined ? opts.loop : (anim.loop === true ? true : anim.loop === 'hold_on_last_frame' ? 'hold' : false);
    if (this.cur) { this.prev = this.cur; this.fadeDur = opts.fade ?? 0.12; this.fade = this.fadeDur; }
    this.cur = { name, anim, t: opts.from || 0, speed: opts.speed || 1, loop, end: opts.to ?? (anim.length || 0), onEnd: opts.onEnd, done: false };
  }
  get name() { return this.cur && this.cur.name; }
  get done() { return !this.cur || this.cur.done; }
  advance(st, dt) {
    st.t += dt * st.speed;
    const L = st.end;
    if (L > 0 && st.t >= L) {
      if (st.loop === true) st.t = (st.t % L);
      else { st.t = L; if (!st.done) { st.done = true; if (st.onEnd) { const f = st.onEnd; st.onEnd = null; f(); } } }
    }
  }
  update(dt) {
    if (!this.cur) return;
    const cur = this.cur;
    this.advance(cur, dt);
    if (this.prev) { this.advance(this.prev, dt); this.fade -= dt; if (this.fade <= 0) this.prev = null; }
    for (const k in this.poseA) this.poseA[k].has = 0;
    for (const k in this.poseB) this.poseB[k].has = 0;
    poseAt(cur.anim, cur.t, this.poseA);
    const w = this.prev ? 1 - Math.max(0, this.fade) / this.fadeDur : 1;
    if (this.prev) poseAt(this.prev.anim, this.prev.t, this.poseB);
    const { bones, rest } = this.model;
    for (const bn in bones) {
      const a = this.poseA[bn], b = this.prev ? this.poseB[bn] : null;
      const ah = a && a.has, bh = b && b.has;
      const g = bones[bn], r = rest[bn];
      let rx = 0, ry = 0, rz = 0, px = 0, py = 0, pz = 0, sx = 1, sy = 1, sz = 1;
      if (ah) { rx = a.r[0] * w; ry = a.r[1] * w; rz = a.r[2] * w; px = a.p[0] * w; py = a.p[1] * w; pz = a.p[2] * w; sx = 1 + (a.s[0] - 1) * w; sy = 1 + (a.s[1] - 1) * w; sz = 1 + (a.s[2] - 1) * w; }
      if (bh) { const v = 1 - w; rx += b.r[0] * v; ry += b.r[1] * v; rz += b.r[2] * v; px += b.p[0] * v; py += b.p[1] * v; pz += b.p[2] * v; sx += (b.s[0] - 1) * v; sy += (b.s[1] - 1) * v; sz += (b.s[2] - 1) * v; }
      g.rotation.set(r.rot.x + rx, r.rot.y + ry, r.rot.z + rz);
      g.position.set(r.pos.x + px, r.pos.y + py, r.pos.z + pz);
      g.scale.set(sx, sy, sz);
    }
  }
}
