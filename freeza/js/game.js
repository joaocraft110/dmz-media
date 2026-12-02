// Mini-luta do ZenkaiSMP: Goku x Freeza em Namek, com modelos, animações, aura e sons do DragonMine Z.
import * as THREE from 'three';
import { buildGeo, entityMaterial } from './geo.js';
import { Animator } from './anim.js';
import { buildWorld, ARENA_R } from './world.js';
import { Aura, FX, makeKiBall, Beam, glowTex } from './fx.js';
import { Sfx } from './audio.js';

const SOUNDS = ['punch1', 'punch2', 'punch3', 'punch4', 'critic_punch1', 'aura_start', 'ki_charge_loop', 'kiblast_shoot',
  'ki_explosion_impact', 'tp_short', 'zanzoken', 'knockback_character', 'evasion1', 'ki_kame_charge', 'ki_kame_fire',
  'ki_beam_charge', 'ki_beam_fire', 'transform_on', 'insta_form_on', 'fist_punch'];
const BASE = new URL('../demo/', import.meta.url).href;   // assets ao lado (jsDelivr)
const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

// cabelo do Super Saiyajin brilha um pouco (a luz verde de Namek deixava o amarelo com cara de bege)
function ssjMaterial(tex) {
  const mat = entityMaterial(tex), img = tex.image;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    const hair = px[i] > 240 && px[i + 1] > 210 && px[i + 2] > 130 && px[i + 2] < 185 && px[i + 3] > 0;
    px[i] = px[i + 1] = px[i + 2] = hair ? 255 : 0; px[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const glow = new THREE.CanvasTexture(c);
  glow.magFilter = THREE.NearestFilter; glow.minFilter = THREE.NearestFilter; glow.colorSpace = THREE.SRGBColorSpace;
  mat.emissiveMap = glow; mat.emissive = new THREE.Color(0xffc400); mat.emissiveIntensity = 0.5;
  return mat;
}

// ---------------- personagem ----------------
class Fighter {
  constructor(game, cfg) {
    this.game = game; this.cfg = cfg; this.name = cfg.name; this.isPlayer = !!cfg.isPlayer;
    this.group = new THREE.Group(); game.scene.add(this.group);
    this.forms = {};
    for (const [k, f] of Object.entries(cfg.forms)) {
      const m = buildGeo(f.geo, f.mat || entityMaterial(f.tex));
      const pivot = new THREE.Group(); pivot.rotation.y = Math.PI; pivot.add(m.root); pivot.visible = false;
      this.group.add(pivot);
      this.forms[k] = { m, pivot, anim: new Animator(m, game.lib) };
    }
    this.form = 'base'; this.forms.base.pivot.visible = true;
    this.pos = this.group.position; this.vel = new THREE.Vector3(); this.yaw = 0;
    this.maxHp = cfg.hp; this.hp = cfg.hp; this.ki = cfg.ki ?? 30; this.maxKi = 100;
    this.state = 'idle'; this.st = 0; this.combo = 0; this.queued = false; this.stun = 0; this.inv = 0; this.hitDone = false;
    this.aura = new Aura(game.scene, game.tex.aura, game.tex.spark, cfg.auraColor);
    this.hover = cfg.hover || 0; this.frozen = false; this.lastHitBy = 0; this.consecHits = 0;
    const sh = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshBasicMaterial({ color: 0x0a3a30, transparent: true, opacity: 0.35, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.renderOrder = 1; game.scene.add(sh); this.shadow = sh;
    this.play('base.idle', { loop: true });
  }
  get anim() { return this.forms[this.form].anim; }
  get bones() { return this.forms[this.form].m.bones; }
  get root() { return this.forms[this.form].m.root; }
  play(name, opts = {}) { this.anim.play(name, opts); this.curAnim = name; this.curOpts = opts; }
  setForm(f) {
    if (!this.forms[f] || f === this.form) return;
    this.forms[this.form].pivot.visible = false; this.form = f; this.forms[f].pivot.visible = true;
    this.anim.play(this.curAnim || 'base.idle', { ...(this.curOpts || {}), fade: 0 });
  }
  chest(out = new THREE.Vector3()) { return out.copy(this.pos).add(tmpV3.set(0, 1.25, 0)); }
  hands(out = new THREE.Vector3()) {
    const b = this.bones; const r = b.right_forearm || b.right_arm, l = b.left_forearm || b.left_arm;
    this.group.updateWorldMatrix(true, true);
    const a = r.localToWorld(tmpV.set(0, -0.38, 0)).clone(); const c = l.localToWorld(tmpV.set(0, -0.38, 0));
    return out.copy(a).add(c).multiplyScalar(0.5);
  }
  finger(out = new THREE.Vector3()) {
    const b = this.bones; const r = b.right_forearm || b.right_arm;
    this.group.updateWorldMatrix(true, true);
    return out.copy(r.localToWorld(tmpV.set(0, -0.45, 0)));
  }
  faceDir(x, z, dt, rate = 14) {
    const target = Math.atan2(x, z);
    this.yaw += angDiff(this.yaw, target) * Math.min(1, dt * rate);
  }
  forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  set(state) { this.state = state; this.st = 0; this.hitDone = false; }
}

// ---------------- jogo ----------------
export class Game {
  constructor(ui) { this.ui = ui; this.running = false; }
  tx(k, d) { return (this.ui.text && this.ui.text[k]) || d; }

  async load(onProgress) {
    const ui = this.ui;
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.mobile = coarse;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: !coarse, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.5 : 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    ui.stage.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.08, 400);
    this.sfx = new Sfx(BASE + 'sfx'); this.sfx.unlock();
    const tl = new THREE.TextureLoader();
    let done = 0; const total = 3 * 2 + 1 + 4 + 9 + SOUNDS.length;
    const tick = () => { done++; onProgress && onProgress(done / total); };
    const J = async u => { const j = await (await fetch(u)).json(); tick(); return j; };
    const T = async u => { const t = await tl.loadAsync(u); tick(); return t; };
    const [lib, gGoku, gSsj, gFrieza, tGoku, tSsj, tFrieza, tAura, tSpark, tWave, tBlast] = await Promise.all([
      J(BASE + 'anims.json'), J(BASE + 'geo/goku.json'), J(BASE + 'geo/goku_ssj.json'), J(BASE + 'geo/frieza.json'),
      T(BASE + 'tex/goku.png'), T(BASE + 'tex/goku_ssj.png'), T(BASE + 'tex/frieza.png'),
      T(BASE + 'fx/kakarot_aura.png'), T(BASE + 'fx/sparking_effects.png'), T(BASE + 'fx/kiwave.png'), T(BASE + 'fx/kiblast.png'),
    ]);
    this.lib = lib;
    for (const t of [tAura, tSpark]) { t.colorSpace = THREE.NoColorSpace; }
    tWave.colorSpace = THREE.SRGBColorSpace;
    this.tex = { aura: tAura, spark: tSpark, wave: tWave, blast: tBlast };
    const worldP = buildWorld(this.scene, { loadAsync: async u => { const t = await tl.loadAsync(u); tick(); return t; } });
    const sfxP = this.sfx.load(SOUNDS, tick);
    this.world = await worldP; await sfxP;
    this.rockMat = new THREE.MeshLambertMaterial({ color: 0x8a6440 });
    this.fx = new FX(this.scene, this.camera);
    this.player = new Fighter(this, { name: 'GOKU', isPlayer: true, hp: 1000, ki: 35, auraColor: 0xeaf4ff,
      forms: { base: { geo: gGoku, tex: tGoku }, ssj: { geo: gSsj, tex: tSsj, mat: ssjMaterial(tSsj) } } });
    this.enemy = new Fighter(this, { name: 'FRIEZA', hp: 1500, auraColor: 0xc06cff, hover: 0.22,
      forms: { base: { geo: gFrieza, tex: tFrieza } } });
    this.kameBall = makeKiBall(0x6fc8ff, 0.3); this.kameBall.visible = false; this.scene.add(this.kameBall);
    this.beam = new Beam(this.scene, 0x5ab8ff, 0.55, tWave);
    this.deathBeam = new Beam(this.scene, 0xff5ad2, 0.09, tWave);
    this.projectiles = [];
    this.input = { mx: 0, mz: 0, punch: false, kiDown: false, kiHeld: false, kiT: 0, special: false, dodge: false, transform: false };
    this.bindInput();
    this.resize(); addEventListener('resize', this._rs = () => this.resize());
    this.reset();
  }

  reset() {
    const p = this.player, e = this.enemy;
    p.setForm('base'); p.aura.setColor(0xeaf4ff); p.aura.target = 0; p.aura.size = 1;
    p.pos.set(0, 0, -4.5); p.yaw = 0; p.hp = p.maxHp; p.ki = 35; p.set('idle'); p.play('base.idle', { loop: true });
    e.pos.set(0, 0, 4.5); e.yaw = Math.PI; e.hp = e.maxHp; e.set('idle'); e.play('base.idle', { loop: true }); e.aura.target = 0;
    for (const f of [p, e]) { f.vel.set(0, 0, 0); f.inv = 0; f.stun = 0; f.frozen = false; f.combo = 0; }
    this.projectiles.forEach(pr => this.scene.remove(pr.mesh)); this.projectiles = [];
    this.beam.hide(); this.deathBeam.hide(); this.kameBall.visible = false;
    this.ssjReady = false; this.ssjPrompted = false; this.finisherPrompted = false; this.kiHinted = false;
    this.timeScale = 1; this.hitstop = 0; this.shake = 0; this.comboCount = 0; this.comboT = 0;
    this.ai = { think: 1.2, cd: { beam: 5, volley: 2 }, plan: null, planT: 0 };
    this.fightT = 0; this.phase = 'intro'; this.phaseT = 0; this.chargeSnd = null; this.kameSnd = null;
    this.camPos = new THREE.Vector3(0, 3.5, 12); this.camLook = new THREE.Vector3(0, 1.2, 0); this.camSnapped = false; this.endShown = false; this.cine = null; this.koA = undefined;
    this.ui.reset();
    this.ui.banner('FRIEZA', this.tx('namek', 'Planet Namek'), 1.8);
  }

  start() {
    this.running = true; let last = performance.now();
    this.renderer.setAnimationLoop(() => {
      const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (this.running) this.update(dt);
    });
  }
  stop() { this.running = false; this.renderer.setAnimationLoop(null); }
  destroy() {
    this.stop(); removeEventListener('resize', this._rs); this.unbindInput && this.unbindInput();
    if (this.chargeSnd) this.chargeSnd.stop();
    this.renderer.dispose(); this.renderer.domElement.remove();
  }

  resize() {
    const w = this.ui.stage.clientWidth || innerWidth, h = this.ui.stage.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.portrait = h > w;
    this.camera.fov = this.portrait ? 68 : 52; this.camera.updateProjectionMatrix();
  }

  // ---------------- entrada ----------------
  bindInput() {
    const inp = this.input, keys = this.keys = {};
    const kd = e => {
      if (!this.running || e.repeat) return; const k = e.key.toLowerCase(); keys[k] = true;
      if (k === 'j') inp.punch = true;
      if (k === 'k') { inp.kiDown = true; inp.kiHeld = true; inp.kiT = 0; }
      if (k === 'l') inp.special = true;
      if (k === ' ' || k === 'shift') { inp.dodge = true; e.preventDefault(); }
      if (k === 't') inp.transform = true;
    };
    const ku = e => { if (!this.running) return; const k = e.key.toLowerCase(); keys[k] = false; if (k === 'k') this.kiRelease(); };
    const md = e => { if (!this.running) return; if (e.target !== this.renderer.domElement) return; if (e.button === 0) inp.punch = true; if (e.button === 2) { inp.kiDown = true; inp.kiHeld = true; inp.kiT = 0; } };
    const mu = e => { if (e.button === 2) this.kiRelease(); };
    const cm = e => { if (e.target === this.renderer.domElement) e.preventDefault(); };
    addEventListener('keydown', kd); addEventListener('keyup', ku);
    addEventListener('mousedown', md); addEventListener('mouseup', mu); addEventListener('contextmenu', cm);
    this.unbindInput = () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('mousedown', md); removeEventListener('mouseup', mu); removeEventListener('contextmenu', cm); };
    this.ui.bindTouch(inp, () => this.kiRelease());
  }
  kiRelease() {
    const inp = this.input;
    if (!inp.kiHeld) return;
    if (inp.kiT < 0.22) inp.kiTap = true;
    inp.kiHeld = false;
  }
  moveVector(out) {
    const k = this.keys, inp = this.input;
    let x = inp.mx, z = inp.mz;
    if (k.w || k.arrowup) z += 1; if (k.s || k.arrowdown) z -= 1; if (k.a || k.arrowleft) x -= 1; if (k.d || k.arrowright) x += 1;
    const len = Math.hypot(x, z); if (len > 1) { x /= len; z /= len; }
    // relativo à câmera (frente = em direção ao Freeza)
    const f = tmpV2.copy(this.camLook).sub(this.camPos); f.y = 0; f.normalize();
    const right = tmpV3.crossVectors(f, UP).normalize();
    return out.set(0, 0, 0).addScaledVector(f, z).addScaledVector(right, x);
  }

  // ---------------- laço ----------------
  update(rdt) {
    let dt = rdt;
    if (this.hitstop > 0) { this.hitstop -= rdt; dt *= 0.05; }
    dt *= this.timeScale;
    const p = this.player, e = this.enemy;
    this.phaseT += rdt;
    if (this.phase === 'intro') {
      if (this.phaseT > 2.4) {
        this.phase = 'fight'; this.ui.banner(this.tx('fight', 'FIGHT!'), '', 0.9, true); this.ui.showControls();
        setTimeout(() => { if (this.phase === 'fight' && !this.comboCount) this.ui.prompt(this.mobile ? this.tx('hintPunchTouch', 'Move with the stick and hit PUNCH!') : this.tx('hintPunchKeys', 'Get close and PUNCH (J or click)!'), '', 3); }, 900);
      }
    }
    else if (this.phase === 'fight') {
      this.fightT += dt;
      this.updatePlayer(dt);
      this.updateEnemy(dt);
      // dicas na hora certa
      const p = this.player, e = this.enemy;
      if (!this.kiHinted && this.fightT > 9 && p.ki < 50 && p.form === 'base') { this.kiHinted = true; this.ui.prompt(this.mobile ? this.tx('hintKiTouch', 'Hold KI to charge your energy') : this.tx('hintKiKeys', 'Hold K to charge your energy'), '', 2.6); }
      if (!this.finisherPrompted && p.form === 'ssj' && e.hp / e.maxHp < 0.4 && p.ki >= 50 && p.state !== 'transform') {
        this.finisherPrompted = true; this.ui.finisher(true);
        this.ui.prompt(this.mobile ? this.tx('finishTouch', 'FINISH HIM — tap KAMEHAMEHA!') : this.tx('finishKeys', 'FINISH HIM — press L for KAMEHAMEHA!'), 'gold', 3.5);
      }
    } else if (this.phase === 'ko') {
      this.updatePlayer(dt, true); this.updateEnemy(dt);
      if (this.phaseT > 3.0 && !this.endShown) { this.endShown = true; this.ui.end(this.winner === 'player', this.fightT); }
    }
    for (const f of [p, e]) this.physics(f, dt);
    this.separate(p, e);
    this.updateProjectiles(dt);
    for (const f of [p, e]) {
      if (!f.frozen) f.anim.update(dt);
      f.group.rotation.y = f.yaw;
      f.aura.update(dt, f.pos, this.camera, f.state === 'charge' ? 1.6 : 1);
      f.shadow.position.set(f.pos.x, 0.02, f.pos.z);
      const hgt = Math.max(0, f.pos.y); f.shadow.scale.setScalar(Math.max(0.4, 1 - hgt * 0.15)); f.shadow.material.opacity = 0.35 * Math.max(0.3, 1 - hgt * 0.2);
    }
    this.fx.update(dt);
    this.updateCamera(rdt);
    this.ui.hud(p, e, this.comboCount, this.comboT > 0);
    if (!this.noRender) this.renderer.render(this.scene, this.camera);
    // entradas de um quadro
    const inp = this.input; inp.punch = inp.special = inp.dodge = inp.transform = inp.kiDown = inp.kiTap = false;
    if (inp.kiHeld) inp.kiT += rdt;
  }

  physics(f, dt) {
    const ground = f.hover && f.state !== 'knock' && f.state !== 'ko' ? f.hover + Math.sin(this.phaseT * 2.2) * 0.06 : 0;
    if (f.state === 'knock' || f.pos.y > ground + 0.01 || f.vel.y > 0) {
      f.vel.y -= 24 * dt;
      f.pos.addScaledVector(f.vel, dt);
      if (f.pos.y <= ground && f.vel.y <= 0) {
        f.pos.y = ground;
        if (f.state === 'knock') this.land(f);
        f.vel.y = 0;
      }
    } else {
      f.pos.x += f.vel.x * dt; f.pos.z += f.vel.z * dt;
      f.pos.y += (ground - f.pos.y) * Math.min(1, dt * 10);
    }
    const d = Math.hypot(f.pos.x, f.pos.z), lim = ARENA_R - 0.6;
    if (d > lim) { f.pos.x *= lim / d; f.pos.z *= lim / d; if (f.state === 'knock') { f.vel.x *= -0.2; f.vel.z *= -0.2; } }
  }
  separate(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.9 && d > 1e-4) { const push = (0.9 - d) / 2; a.pos.x -= dx / d * push; a.pos.z -= dz / d * push; b.pos.x += dx / d * push; b.pos.z += dz / d * push; }
  }
  land(f) {
    f.vel.set(0, 0, 0);
    this.fx.dust(f.pos, 9); this.sfx.play('knockback_character', { vol: 0.6 });
    this.shake = Math.max(this.shake, 0.18);
    if (f.hp <= 0) { f.set('ko'); f.play('base.faint_horizontal', { loop: 'hold', fade: 0.1 }); return; }
    f.set('getup'); f.play('base.landing', { speed: 1.4 }); f.inv = 0.6;
  }

  // ---------------- combate ----------------
  dist() { return Math.hypot(this.enemy.pos.x - this.player.pos.x, this.enemy.pos.z - this.player.pos.z); }
  dirTo(a, b, out = new THREE.Vector3()) { out.set(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z); const l = out.length() || 1; return out.multiplyScalar(1 / l); }

  damage(att, def, amount, heavy, at) {
    if (def.hp <= 0) return false;
    if (def.inv > 0 || def.state === 'ko' || def.state === 'knock') return false;
    // Freeza esquiva às vezes no meio do combo (zanzoken) — mas nunca no Kamehameha
    if (!def.isPlayer && def.consecHits >= 3 && !at?.noEvade && Math.random() < 0.28) { this.zanzoken(def, att, true); def.consecHits = 0; return false; }
    if (def.isPlayer && def.hp / def.maxHp < 0.3) amount *= 0.6;          // demo: ajuda quem está perdendo
    amount = Math.round(amount * rand(0.92, 1.08));
    def.hp = Math.max(0, def.hp - amount);
    def.consecHits++; def.lastHitBy = 0;
    const where = at?.pos || def.chest(tmpV2).clone();
    this.fx.hit(where, att.isPlayer ? (this.player.form === 'ssj' ? 0xffe26b : 0xffffff) : 0xff8be8, heavy);
    this.ui.dmg(where, amount, att.isPlayer, heavy, this.camera);
    if (!at?.silent) this.sfx.play(heavy ? 'critic_punch1' : pick(['punch1', 'punch2', 'punch3', 'punch4']), { vol: heavy ? 0.9 : 0.75, rate: rand(0.94, 1.08) });
    this.hitstop = Math.max(this.hitstop, heavy ? 0.11 : 0.055);
    this.shake = Math.max(this.shake, heavy ? 0.3 : 0.1);
    if (att.isPlayer) { this.comboCount++; this.comboT = 1.6; att.ki = Math.min(att.maxKi, att.ki + (heavy ? 6 : 4)); }
    const dir = this.dirTo(att, def, tmpV);
    def.faceDir(-dir.x, -dir.z, 1, 1);
    if (def.state === 'charge') this.stopCharge(def);
    if (def.state === 'kameCast' || def.state === 'kameFire') { this.kameBall.visible = false; this.beam.hide(); if (this.kameSnd) this.kameSnd.stop(); }
    if (heavy || def.hp <= 0) {
      def.set('knock'); def.play('base.flyback', { loop: 'hold', fade: 0.05 });
      def.vel.set(dir.x * (at?.knock ?? 11), at?.lift ?? 5.5, dir.z * (at?.knock ?? 11));
      def.consecHits = 0;
      if (def.hp <= 0) this.ko(def);
    } else {
      def.set('hurt'); def.stun = at?.stun ?? 0.34;
      def.play(pick(['base.hurt_top', 'base.hurt_left', 'base.hurt_right', 'base.hurt_top2']), { fade: 0.04, speed: 1.1 });
      def.vel.set(dir.x * 2.2, 0, dir.z * 2.2);
    }
    if (!def.isPlayer && this.player.form === 'base' && !this.ssjReady && (def.hp / def.maxHp < 0.68 || this.fightT > 16)) this.unlockSSJ();
    return true;
  }
  ko(f) {
    if (this.phase === 'ko') return;
    this.phase = 'ko'; this.phaseT = 0; this.winner = f.isPlayer ? 'enemy' : 'player';
    this.timeScale = 0.35; setTimeout(() => { this.timeScale = 1; }, 1300);
    this.stopCharge(this.player); this.beam.hide(); this.deathBeam.hide(); this.kameBall.visible = false;
    this.ui.prompt(''); this.ui.banner(f.isPlayer ? this.tx('defeated', 'DEFEATED') : this.tx('ko', 'K.O.!'), '', 1.6, true);
    this.ui.flash(0.5);
  }
  unlockSSJ() {
    this.ssjReady = true;
    this.ui.setTransform(true);
    this.ui.prompt(this.mobile ? this.tx('ssjTouch', 'Your power is rising! Tap SUPER SAIYAN') : this.tx('ssjKeys', 'Your power is rising! Press T to TRANSFORM'), 'gold');
  }
  zanzoken(f, around, counter) {
    this.fx.ghost(f.root);
    const d = this.dirTo(around, f, tmpV);
    const side = Math.random() < 0.5 ? 1 : -1;
    const behind = tmpV2.set(around.pos.x - d.x * 1.4 + d.z * 0.8 * side, f.pos.y, around.pos.z - d.z * 1.4 - d.x * 0.8 * side);
    f.pos.copy(behind); f.vel.set(0, 0, 0);
    this.sfx.play(pick(['zanzoken', 'tp_short']), { vol: 0.7 });
    f.set('idle'); f.play('base.idle', { loop: true, fade: 0 });
    const dd = this.dirTo(f, around, tmpV3); f.yaw = Math.atan2(dd.x, dd.z);
    f.inv = 0.25;
    if (counter && !f.isPlayer) { this.ai.think = 0.12; this.ai.forceMelee = true; }
  }
  stopCharge(f) { if (f.state === 'charge') f.set('idle'); if (f.isPlayer && this.chargeSnd) { this.chargeSnd.stop(0.2); this.chargeSnd = null; } f.aura.target = f.form === 'ssj' ? 0.55 : 0; f.aura.size = f.form === 'ssj' ? 1.15 : 1; f.aura.sparks = false; }

  fireKi(f, target, { dmg, color, size = 0.32, speed = 16, spread = 0 }) {
    const from = f.hands(new THREE.Vector3());
    const to = target.chest(new THREE.Vector3());
    if (spread) to.add(new THREE.Vector3(rand(-spread, spread), rand(-spread * 0.4, spread * 0.4), rand(-spread, spread)));
    const vel = to.sub(from).normalize().multiplyScalar(speed);
    const mesh = makeKiBall(color, size); mesh.position.copy(from); this.scene.add(mesh);
    this.projectiles.push({ mesh, vel, owner: f, target, dmg, life: 2.2, color, size });
    this.fx.sprite(from, color, glowTex(), 1.2, 0.15, { grow: 1.5 });
    this.sfx.play('kiblast_shoot', { vol: 0.55, rate: rand(0.95, 1.1) });
  }
  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt; pr.mesh.position.addScaledVector(pr.vel, dt);
      const s = pr.mesh.userData; s.glow.material.rotation += dt * 6; s.glow.scale.setScalar(s.size * 2.6 * (0.9 + Math.random() * 0.2));
      const t = pr.target; const c = t.chest(tmpV);
      let hit = false;
      if (pr.mesh.position.distanceTo(c) < 0.75) {
        if (t.inv > 0 || t.state === 'knock' || t.state === 'ko') { /* passou */ }
        else { hit = true; this.damage(pr.owner, t, pr.dmg, false, { pos: pr.mesh.position.clone(), stun: 0.3, silent: true }); }
      }
      if (hit || pr.life <= 0 || pr.mesh.position.y < 0) {
        this.fx.explosion(pr.mesh.position.clone(), pr.color, 0.45);
        this.sfx.play('ki_explosion_impact', { vol: hit ? 0.7 : 0.4, rate: rand(1.1, 1.3) });
        this.scene.remove(pr.mesh); this.projectiles.splice(i, 1);
      }
    }
  }

  // ---------------- jogador ----------------
  updatePlayer(dt, locked = false) {
    const p = this.player, e = this.enemy, inp = this.input;
    p.st += dt; if (p.inv > 0) p.inv -= dt;
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.comboCount = 0; }
    p.ki = Math.min(p.maxKi, p.ki + dt * 2.5);
    const toE = this.dirTo(p, e, new THREE.Vector3());
    const d = this.dist();
    const free = !locked && (p.state === 'idle' || p.state === 'run');
    if (p.state === 'ko' || p.state === 'knock') { p.vel.x *= 0.99; p.vel.z *= 0.99; return; }
    if (free) {
      if (inp.transform && this.ssjReady && p.form === 'base') return this.startTransform();
      if (inp.special) { if (p.ki >= 50) return this.startKame(); this.ui.nope('special'); }
      if (inp.dodge) return this.startDodge();
      if (inp.punch) return this.startAttack(0);
      if (inp.kiTap) { if (p.ki >= 6) return this.startBlast(); this.ui.nope('ki'); }
      if (inp.kiHeld && inp.kiT >= 0.22) return this.startCharge();
      const mv = this.moveVector(new THREE.Vector3());
      const spd = (p.form === 'ssj' ? 6.4 : 5.4);
      p.vel.x = mv.x * spd; p.vel.z = mv.z * spd;
      p.faceDir(toE.x, toE.z, dt);
      const moving = mv.lengthSq() > 0.04;
      if (moving && p.state !== 'run') { p.state = 'run'; p.play('base.run', { loop: true, fade: 0.12 }); }
      if (!moving && p.state !== 'idle') { p.state = 'idle'; p.play('base.idle', { loop: true, fade: 0.15 }); }
      return;
    }
    p.vel.x *= Math.pow(0.0005, dt); p.vel.z *= Math.pow(0.0005, dt);
    switch (p.state) {
      case 'attack': {
        p.faceDir(toE.x, toE.z, dt, 20);
        if (inp.punch && p.st > 0.12) p.queued = true;
        const L = p.atkLen;
        if (!p.hitDone && p.st >= L * 0.42) {
          p.hitDone = true;
          const facing = p.forward(tmpV).dot(toE);
          if (d < 2.0 && facing > 0.3) {
            const heavy = p.combo === 3;
            const base = p.form === 'ssj' ? 2.15 : 1;
            this.damage(p, e, (heavy ? 52 : 30) * base, heavy, { knock: heavy ? 12 : 0, lift: 5 });
          } else this.sfx.play('fist_punch', { vol: 0.35, rate: rand(1.1, 1.3) });
        }
        if (p.st >= L * (p.queued ? 0.72 : 1)) {
          if (p.queued && p.combo < 3) return this.startAttack(p.combo + 1);
          p.set('idle'); p.play('base.idle', { loop: true, fade: 0.12 });
        }
        break;
      }
      case 'blast':
        p.faceDir(toE.x, toE.z, dt, 20);
        if (!p.hitDone && p.st > 0.16) { p.hitDone = true; this.fireKi(p, e, { dmg: p.form === 'ssj' ? 55 : 30, color: p.form === 'ssj' ? 0xffe56b : 0x8fd3ff }); }
        if (p.st > 0.42) { if (inp.kiTap && p.ki >= 6) return this.startBlast(); p.set('idle'); p.play('base.idle', { loop: true, fade: 0.1 }); }
        break;
      case 'charge': {
        p.ki = Math.min(p.maxKi, p.ki + dt * 48);
        if (Math.random() < dt * 9) this.fx.rock(p.pos, this.rockMat);
        if (Math.random() < dt * 3) this.fx.dust(p.pos, 2, 0xffffff);
        const mv = this.moveVector(tmpV);
        if (!inp.kiHeld || mv.lengthSq() > 0.3 || inp.punch || inp.dodge) { this.stopCharge(p); p.play('base.idle', { loop: true, fade: 0.15 }); }
        else if (inp.special && p.ki >= 50) { this.stopCharge(p); return this.startKame(); }
        else if (inp.transform && this.ssjReady && p.form === 'base') { this.stopCharge(p); return this.startTransform(); }
        break;
      }
      case 'dodge':
        if (p.st > 0.24) { p.set('idle'); p.play('base.idle', { loop: true, fade: 0.1 }); }
        break;
      case 'hurt':
        p.stun -= dt; if (p.stun <= 0) { p.set('idle'); p.play('base.idle', { loop: true, fade: 0.12 }); }
        break;
      case 'getup':
        if (p.st > 0.42) { p.set('idle'); p.play('base.idle', { loop: true, fade: 0.12 }); }
        break;
      case 'transform': this.updateTransform(dt); break;
      case 'kameCast': case 'kameFire': this.updateKame(dt); break;
    }
  }
  startAttack(i) {
    const p = this.player, e = this.enemy;
    const names = ['base.jab_right', 'base.jab_left', 'combat.gutkick_right', 'base.charge_heavy_punch_fire'];
    const name = names[i];
    p.set('attack'); p.combo = i; p.queued = false;
    const spd = p.form === 'ssj' ? 1.35 : 1.2;
    p.play(name, { speed: spd, fade: 0.05 });
    p.atkLen = (this.lib[name].animation_length || 0.4) / spd;
    const d = this.dist();
    if (d > 1.25 && d < 4.2) { const dir = this.dirTo(p, e, tmpV); const v = Math.min(16, (d - 1.15) / 0.13); p.vel.set(dir.x * v, 0, dir.z * v); setTimeout(() => { if (p.state === 'attack') { p.vel.x *= 0.15; p.vel.z *= 0.15; } }, 130); }
    else p.vel.set(0, 0, 0);
    if (i === 0) this.sfx.play('fist_punch', { vol: 0.25, rate: 1.4 });
  }
  startBlast() {
    const p = this.player; p.ki -= 6;
    p.set('blast'); p.play('ki_blast', { speed: 1.25, fade: 0.05 }); p.vel.set(0, 0, 0);
  }
  startCharge() {
    const p = this.player; p.set('charge'); p.vel.set(0, 0, 0);
    p.play('base.ki_charge_saiyan', { loop: true, fade: 0.15 });
    p.aura.target = 1; p.aura.size = p.form === 'ssj' ? 1.45 : 1.3; p.aura.sparks = true;
    this.sfx.play('aura_start', { vol: 0.6 });
    this.chargeSnd = this.sfx.play('ki_charge_loop', { vol: 0.45, loop: true });
  }
  startDodge() {
    const p = this.player, e = this.enemy;
    this.fx.ghost(p.root);
    const mv = this.moveVector(new THREE.Vector3());
    if (mv.lengthSq() < 0.05) { const dir = this.dirTo(e, p, tmpV); mv.copy(dir).applyAxisAngle(UP, (Math.random() < 0.5 ? 1 : -1) * 1.2); }
    mv.normalize();
    p.set('dodge'); p.inv = 0.35;
    const toE = this.dirTo(p, e, tmpV2);
    const side = toE.x * mv.z - toE.z * mv.x;
    p.play(Math.abs(side) > 0.4 ? (side > 0 ? 'base.dash_left' : 'base.dash_right') : (mv.dot(toE) > 0 ? 'base.dash_front' : 'base.dash_back'), { speed: 1.6, fade: 0.04 });
    p.vel.set(mv.x * 15, 0, mv.z * 15);
    this.sfx.play('tp_short', { vol: 0.6 });
  }

  // transformação em Super Saiyajin (cena curta)
  startTransform() {
    const p = this.player, e = this.enemy;
    this.stopCharge(p);
    p.set('transform'); p.vel.set(0, 0, 0); p.inv = 9;
    p.play('transf.ssj', { loop: 'hold', fade: 0.1 });
    p.aura.target = 1; p.aura.size = 1.3; p.aura.sparks = true;
    e.frozen = true; e.vel.set(0, 0, 0);
    this.ui.setTransform(false); this.ui.prompt('');
    this.cine = { kind: 'transform', t: 0 };
    this.sfx.play('aura_start', { vol: 0.7 });
    this.chargeSnd = this.sfx.play('ki_charge_loop', { vol: 0.5, loop: true });
  }
  updateTransform(dt) {
    const p = this.player, e = this.enemy, c = this.cine;
    c.t += dt;
    if (Math.random() < dt * 14) this.fx.rock(p.pos, this.rockMat);
    if (c.t > 0.75 && !c.done) {
      c.done = true;
      p.setForm('ssj'); p.aura.setColor(0xffe657); p.aura.size = 1.55;
      this.ui.flash(0.55); this.shake = 0.5;
      this.fx.explosion(p.chest(new THREE.Vector3()), 0xffe657, 1.4);
      this.fx.dust(p.pos, 16, 0xfff3b0);
      this.sfx.play('transform_on', { vol: 0.9 }); this.sfx.play('insta_form_on', { vol: 0.8 });
      this.ui.banner(this.tx('ssj', 'SUPER SAIYAN'), '', 1.3, true);
      e.frozen = false; e.set('hurt'); e.stun = 0.5; e.play('base.hurt_top', { fade: 0.05 });
      const dir = this.dirTo(p, e, tmpV); e.vel.set(dir.x * 6, 0, dir.z * 6);
    }
    if (c.t > 2.1) {
      if (this.chargeSnd) { this.chargeSnd.stop(0.3); this.chargeSnd = null; }
      p.aura.target = 0.55; p.aura.size = 1.15; p.aura.sparks = false;
      p.inv = 0.3; p.ki = Math.max(p.ki, 60);
      p.set('idle'); p.play('base.idle', { loop: true, fade: 0.2 });
      this.cine = null; e.frozen = false;
      if (!this.finisherPrompted) this.ui.prompt(this.tx('ssjDone', 'You are a SUPER SAIYAN!'), 'gold', 2.2);
    }
  }

  // Kamehameha
  startKame() {
    const p = this.player, e = this.enemy;
    p.ki -= 50; p.set('kameCast'); p.vel.set(0, 0, 0); p.inv = 9;
    const castT = p.form === 'ssj' ? 0.85 : 1.05;
    p.play('ki.kameha_cast', { loop: 'hold', to: castT, fade: 0.1 });
    this.cine = { kind: 'kame', t: 0, cast: castT };
    this.kameBall.visible = true; this.kameBall.scale.setScalar(0.01);
    this.kameSnd = this.sfx.play('ki_kame_charge', { vol: 0.75 });
    this.ui.prompt(''); this.ui.finisher(false); this.ui.banner('KAMEHAMEHA', '', 1.0);
    p.aura.target = 1; p.aura.size = p.form === 'ssj' ? 1.5 : 1.3;
    p.aura.setColor(p.form === 'ssj' ? 0xffe657 : 0xbfe2ff);
    if (e.state !== 'knock' && e.state !== 'ko') { e.frozen = false; }
  }
  updateKame(dt) {
    const p = this.player, e = this.enemy, c = this.cine;
    c.t += dt;
    const toE = this.dirTo(p, e, tmpV); p.faceDir(toE.x, toE.z, dt, 10);
    const hands = p.hands(new THREE.Vector3());
    if (p.state === 'kameCast') {
      const k = Math.min(1, c.t / c.cast);
      this.kameBall.visible = true; this.kameBall.position.copy(hands);
      this.kameBall.scale.setScalar(0.4 + k * 1.6 + Math.sin(c.t * 50) * 0.05);
      if (c.t >= c.cast) {
        p.set('kameFire'); c.t = 0; c.fireLen = 1.35; c.len = 0; c.dealt = 0;
        p.play('ki.kameha_fire', { loop: 'hold', fade: 0.05 });
        this.sfx.play('ki_kame_fire', { vol: 0.95 });
        this.shake = 0.35; this.ui.flash(0.25);
      }
      return;
    }
    // disparando
    const ssj = p.form === 'ssj';
    this.kameBall.visible = true; this.kameBall.position.copy(hands); this.kameBall.scale.setScalar(2.2 + Math.sin(c.t * 60) * 0.15);
    const target = e.chest(new THREE.Vector3());
    const full = hands.distanceTo(target);
    c.len = Math.min(full, c.len + dt * 40);
    const alpha = c.t < c.fireLen - 0.2 ? 1 : Math.max(0, (c.fireLen - c.t) / 0.2);
    this.beam.radius = ssj ? 0.62 : 0.5;
    this.beam.t += dt; this.beam.set(hands, target, c.len, alpha);
    this.shake = Math.max(this.shake, 0.12);
    if (c.len >= full - 0.05 && e.hp > 0 && e.state !== 'ko') {
      const total = ssj ? 480 : 300;
      const tickDmg = total * dt / (c.fireLen - 0.2);
      if (e.state !== 'knock') {
        e.set('hurt'); e.stun = 0.25; if (e.curAnim !== 'base.hurt_top') e.play('base.hurt_top', { loop: true, fade: 0.05 });
        const push = this.dirTo(p, e, tmpV2); e.pos.addScaledVector(push, dt * 3.2);
        e.hp = Math.max(1, e.hp - tickDmg); c.dealt += tickDmg;
        if (Math.random() < dt * 14) this.fx.hit(target.clone().add(new THREE.Vector3(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3))), ssj ? 0xffe26b : 0x9ad8ff, false);
      }
    }
    if (c.t >= c.fireLen) {
      this.beam.hide(); this.kameBall.visible = false;
      if (c.dealt > 0 && e.state !== 'ko') {
        const fin = ssj ? 60 : 40;
        e.hp = Math.max(0, e.hp - fin);
        this.fx.explosion(e.chest(new THREE.Vector3()), ssj ? 0xffe26b : 0x7cc8ff, 1.6);
        this.sfx.play('ki_explosion_impact', { vol: 0.95 });
        this.ui.dmg(e.chest(new THREE.Vector3()), Math.round(c.dealt + fin), true, true, this.camera);
        this.comboCount += 1; this.comboT = 1.6;
        const dir = this.dirTo(p, e, tmpV2);
        e.set('knock'); e.play('base.flyback', { loop: 'hold', fade: 0.05 }); e.vel.set(dir.x * 13, 6, dir.z * 13);
        if (e.hp <= 0) this.ko(e);
        this.shake = 0.45;
      }
      this.cine = null; p.inv = 0.2;
      p.aura.target = ssj ? 0.55 : 0; p.aura.size = ssj ? 1.15 : 1; p.aura.setColor(ssj ? 0xffe657 : 0xeaf4ff);
      p.set('idle'); p.play('base.idle', { loop: true, fade: 0.2 });
    }
  }

  // ---------------- Freeza (IA) ----------------
  updateEnemy(dt) {
    const e = this.enemy, p = this.player, ai = this.ai;
    e.st += dt; if (e.inv > 0) e.inv -= dt;
    if (e.frozen) return;
    for (const k in ai.cd) ai.cd[k] -= dt;
    const toP = this.dirTo(e, p, new THREE.Vector3());
    const d = this.dist();
    if (e.state === 'ko') return;
    if (e.state === 'knock') return;
    e.vel.x *= Math.pow(0.002, dt); e.vel.z *= Math.pow(0.002, dt);
    const busyPlayer = p.state === 'transform' || p.state === 'kameCast' || p.state === 'kameFire';
    switch (e.state) {
      case 'idle': case 'run': {
        e.faceDir(toP.x, toP.z, dt, 8);
        if (this.phase !== 'fight' || p.state === 'ko') { if (e.state !== 'idle') { e.state = 'idle'; e.play('base.idle', { loop: true, fade: 0.2 }); } return; }
        ai.think -= dt;
        if (ai.plan === 'approach') {
          const spd = 4.6; e.vel.x = toP.x * spd; e.vel.z = toP.z * spd;
          if (e.state !== 'run') { e.state = 'run'; e.play('fly', { loop: true, fade: 0.15 }); }
          ai.planT -= dt; if (d < 1.9 || ai.planT <= 0) { ai.plan = null; ai.think = 0; }
          return;
        }
        if (ai.plan === 'strafe') {
          const side = ai.side; e.vel.x = (-toP.z * side) * 3.2 + toP.x * (d > 5 ? 1.2 : -0.6); e.vel.z = (toP.x * side) * 3.2 + toP.z * (d > 5 ? 1.2 : -0.6);
          if (e.state !== 'run') { e.state = 'run'; e.play('fly', { loop: true, fade: 0.15 }); }
          ai.planT -= dt; if (ai.planT <= 0) { ai.plan = null; ai.think = 0; }
          return;
        }
        if (e.state !== 'idle') { e.state = 'idle'; e.play('base.idle', { loop: true, fade: 0.2 }); }
        e.vel.x = 0; e.vel.z = 0;
        if (ai.think > 0 || busyPlayer) return;
        const r = Math.random();
        if (ai.forceMelee && d < 2.4) { ai.forceMelee = false; return this.enemyMelee(0); }
        ai.forceMelee = false;
        if (d <= 2.2) { if (r < 0.72) return this.enemyMelee(0); ai.plan = 'strafe'; ai.side = Math.random() < 0.5 ? 1 : -1; ai.planT = 0.7; return; }
        if (d > 6.5) {
          if (r < 0.4) { ai.plan = 'approach'; ai.planT = 1.6; return; }
          if (r < 0.72 && ai.cd.volley <= 0) return this.enemyVolley();
          if (ai.cd.beam <= 0) return this.enemyDeathBeam();
          ai.plan = 'approach'; ai.planT = 1.2; return;
        }
        if (r < 0.5) { ai.plan = 'approach'; ai.planT = 1.0; return; }
        if (r < 0.7 && ai.cd.volley <= 0) return this.enemyVolley();
        if (r < 0.82 && ai.cd.beam <= 0) return this.enemyDeathBeam();
        ai.plan = 'strafe'; ai.side = Math.random() < 0.5 ? 1 : -1; ai.planT = 0.9;
        return;
      }
      case 'eattack': {
        e.faceDir(toP.x, toP.z, dt, 16);
        const L = e.atkLen;
        if (!e.hitDone && e.st >= L * 0.45) {
          e.hitDone = true;
          if (d < 2.1 && e.forward(tmpV).dot(toP) > 0.3) {
            const heavy = e.combo === 2;
            this.damage(e, p, heavy ? 58 : 32, heavy, { knock: 10, lift: 4.5 });
          } else this.sfx.play('fist_punch', { vol: 0.3, rate: rand(0.9, 1.05) });
        }
        if (e.st >= L) {
          if (e.combo < 2 && d < 2.3 && p.state !== 'knock' && Math.random() < 0.8) return this.enemyMelee(e.combo + 1);
          e.set('idle'); e.play('base.idle', { loop: true, fade: 0.12 }); ai.think = rand(0.5, 0.9);
        }
        break;
      }
      case 'volley':
        e.faceDir(toP.x, toP.z, dt, 16);
        if (e.st > e.nextShot && e.shots > 0) {
          e.shots--; e.nextShot = e.st + 0.32;
          e.play('ki_blast', { speed: 1.4, fade: 0.04 });
          this.fireKi(e, p, { dmg: 28, color: 0xff7ae0, size: 0.26, speed: 14, spread: 0.6 });
        }
        if (e.shots <= 0 && e.st > e.nextShot) { e.set('idle'); e.play('base.idle', { loop: true, fade: 0.15 }); ai.think = rand(0.5, 1); }
        break;
      case 'beamCharge': {
        e.faceDir(toP.x, toP.z, dt, 10);
        const f = e.finger(new THREE.Vector3());
        if (!e.beamGlow) { e.beamGlow = this.fx.sprite(f, 0xff4fd0, glowTex(), 0.5, 0.75, { grow: 2.2, fade: false }); }
        e.beamGlow.position.copy(f);
        if (e.st > 0.7) {
          e.set('beamFire'); e.beamGlow = null;
          e.play('ki.laser_fire', { fade: 0.04 });
          this.sfx.play('ki_beam_fire', { vol: 0.7 });
          const aim = p.chest(new THREE.Vector3());
          e.beamAim = aim; e.beamHit = false;
        }
        break;
      }
      case 'beamFire': {
        const f = e.finger(new THREE.Vector3());
        const dirB = tmpV2.copy(e.beamAim).sub(f).normalize();
        const end = f.clone().addScaledVector(dirB, 30);
        // acerta se o Goku estiver perto da linha e não estiver esquivando
        const pc = p.chest(tmpV3);
        const t = Math.max(0, pc.clone().sub(f).dot(dirB));
        const closest = f.clone().addScaledVector(dirB, t);
        const near = closest.distanceTo(pc) < 0.75;
        let len = 30;
        if (near && p.inv <= 0 && p.state !== 'knock' && p.state !== 'ko') {
          len = t;
          if (!e.beamHit) { e.beamHit = true; this.damage(e, p, 85, true, { knock: 9, lift: 4, pos: pc.clone() }); }
        }
        this.deathBeam.t += dt; this.deathBeam.set(f, end, len, Math.max(0, 1 - e.st / 0.35));
        if (e.st > 0.4) { this.deathBeam.hide(); e.set('idle'); e.play('base.idle', { loop: true, fade: 0.15 }); ai.think = rand(0.6, 1.1); }
        break;
      }
      case 'hurt':
        e.stun -= dt; if (e.stun <= 0) { e.set('idle'); e.play('base.idle', { loop: true, fade: 0.12 }); ai.think = rand(0.15, 0.4); if (Math.random() < 0.35) ai.forceMelee = true; }
        if (e.lastHitBy !== undefined) e.lastHitBy += dt;
        break;
      case 'getup':
        if (e.st > 0.45) { e.set('idle'); e.play('base.idle', { loop: true, fade: 0.12 }); ai.think = 0.25; e.consecHits = 0; }
        break;
    }
    if (e.state !== 'hurt' && e.state !== 'eattack') e.consecHits = Math.max(0, e.consecHits - dt * 0.8);
  }
  enemyMelee(i) {
    const e = this.enemy, p = this.player;
    const names = ['attack1_1', 'attack2_1', 'attack3_1'];
    e.set('eattack'); e.combo = i;
    e.play(names[i], { speed: 1.25, fade: 0.05 });
    e.atkLen = (this.lib[names[i]].animation_length || 0.5) / 1.25;
    const d = this.dist();
    if (d > 1.2 && d < 3.5) { const dir = this.dirTo(e, p, tmpV); const v = Math.min(12, (d - 1.15) / 0.15); e.vel.set(dir.x * v, 0, dir.z * v); }
  }
  enemyVolley() { const e = this.enemy; e.set('volley'); e.shots = 2 + (Math.random() < 0.5 ? 1 : 0); e.nextShot = 0.15; this.ai.cd.volley = rand(2.5, 4); }
  enemyDeathBeam() {
    const e = this.enemy; e.set('beamCharge'); e.play('ki_laser', { loop: 'hold', fade: 0.1 }); e.beamGlow = null;
    this.ai.cd.beam = rand(6, 9);
    this.sfx.play('ki_beam_charge', { vol: 0.55 });
  }

  // ---------------- câmera ----------------
  updateCamera(dt) {
    const p = this.player, e = this.enemy, cam = this.camera;
    const pc = p.chest(new THREE.Vector3()), ec = e.chest(new THREE.Vector3());
    let want = new THREE.Vector3(), look = new THREE.Vector3();
    const lockDir = tmpV.set(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z); if (lockDir.lengthSq() < 1e-4) lockDir.set(0, 0, -1); lockDir.normalize();
    const right = tmpV2.crossVectors(UP, lockDir).normalize();
    const sep = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    if (this.phase === 'intro') {
      // close no Freeza e depois a câmera vai para trás do Goku
      const k = this.phaseT / 2.4;
      if (k < 0.55) {
        const toP = tmpV3.set(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z).normalize();
        const sideE = new THREE.Vector3().crossVectors(UP, toP).normalize();
        want.copy(e.pos).addScaledVector(toP, 3.8 - k * 1.2).addScaledVector(sideE, 1.1).add(new THREE.Vector3(0, 1.45, 0));
        look.copy(ec).add(new THREE.Vector3(0, 0.25, 0));
        if (!this.camSnapped) { this.camSnapped = true; this.camPos.copy(want); this.camLook.copy(look); }
        this.camPos.lerp(want, 1 - Math.exp(-dt * 5)); this.camLook.lerp(look, 1 - Math.exp(-dt * 8));
      } else {
        want.copy(p.pos).addScaledVector(lockDir, 6).addScaledVector(right, 1.8).add(new THREE.Vector3(0, 2.6, 0));
        look.copy(pc).lerp(ec, 0.62);
        this.camPos.lerp(want, 1 - Math.exp(-dt * 3.2)); this.camLook.lerp(look, 1 - Math.exp(-dt * 4));
      }
    } else if (this.cine && this.cine.kind === 'transform') {
      const a = this.cine.t * 1.1 + 0.6, R = 3.1;
      want.set(p.pos.x + Math.sin(a) * R, 0.7 + this.cine.t * 0.35, p.pos.z + Math.cos(a) * R);
      look.set(p.pos.x, 1.3, p.pos.z);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 7)); this.camLook.lerp(look, 1 - Math.exp(-dt * 9));
    } else if (this.cine && this.cine.kind === 'kame') {
      const mid = pc.clone().lerp(ec, 0.5);
      const side = right.clone().multiplyScalar(this.portrait ? 6.5 : 5.2 + sep * 0.25);
      want.copy(mid).add(side).add(tmpV3.set(0, 1.1, 0)).addScaledVector(lockDir, 1.2);
      look.copy(mid);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 4)); this.camLook.lerp(look, 1 - Math.exp(-dt * 6));
    } else if (this.phase === 'ko') {
      const f = this.winner === 'player' ? e : p;
      // começa do lado em que a câmera já está, gira devagar em volta de quem caiu
      if (this.koA === undefined) this.koA = Math.atan2(this.camPos.x - f.pos.x, this.camPos.z - f.pos.z);
      const a = this.koA + this.phaseT * 0.35, R = 5.6;
      want.set(f.pos.x + Math.sin(a) * R, 2.1, f.pos.z + Math.cos(a) * R);
      look.set(f.pos.x, 0.7, f.pos.z);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 2.5)); this.camLook.lerp(look, 1 - Math.exp(-dt * 4));
    } else {
      // câmera atrás e de lado (uns 30°) para o Freeza não ficar escondido atrás do Goku
      const dist = (this.portrait ? 7.4 : 6.0) + Math.max(0, sep - 4) * 0.3;
      const h = (this.portrait ? 3.2 : 2.6) + Math.max(0, sep - 6) * 0.12;
      const ang = (this.portrait ? 0.38 : 0.52) * (sep < 3 ? 1.15 : 1);
      const dir = lockDir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(right, Math.sin(ang));
      want.copy(p.pos).addScaledVector(dir, dist).add(tmpV3.set(0, h, 0));
      look.copy(pc).lerp(ec, 0.5); look.y = Math.max(1.0, look.y);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 6)); this.camLook.lerp(look, 1 - Math.exp(-dt * 8));
    }
    // a câmera não sai do anel livre da arena (as pedras começam depois do raio 15)
    const cr = Math.hypot(this.camPos.x, this.camPos.z), CAM_R = 14.2;
    if (cr > CAM_R) { this.camPos.x *= CAM_R / cr; this.camPos.z *= CAM_R / cr; this.camPos.y = Math.max(this.camPos.y, 3.2); }
    cam.position.copy(this.camPos);
    if (this.shake > 0.001) {
      cam.position.add(tmpV3.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(this.shake * 0.25));
      this.shake *= Math.pow(0.02, dt);
    }
    cam.lookAt(this.camLook);
  }
}
