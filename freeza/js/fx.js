// Efeitos: aura do DMZ (shader portado do aura.fsh do mod), ki, Kamehameha, impactos, pedras, imagem residual.
import * as THREE from 'three';

// ---------- texturas geradas (leves, sem download) ----------
const texCache = {};
function canvasTex(key, size, draw) {
  if (texCache[key]) return texCache[key];
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); texCache[key] = t; return t;
}
export const glowTex = () => canvasTex('glow', 128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});
export const starTex = () => canvasTex('star', 128, (g, s) => {
  g.translate(s / 2, s / 2); g.fillStyle = '#fff';
  for (let i = 0; i < 8; i++) {
    g.rotate(Math.PI / 4); const L = i % 2 ? s * 0.28 : s * 0.48;
    g.beginPath(); g.moveTo(-s * 0.035, 0); g.lineTo(0, -L); g.lineTo(s * 0.035, 0); g.closePath(); g.fill();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.18); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, s * 0.18, 0, 7); g.fill();
});
export const ringTex = () => canvasTex('ring', 128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, s * 0.30, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});

const add = (color, tex, opacity = 1) => new THREE.SpriteMaterial({
  map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
});

// ---------- aura ----------
const AURA_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const AURA_FS = `
uniform sampler2D map; uniform float speed; uniform float alp1;
uniform vec4 color1; uniform vec4 color2; uniform vec4 color3; uniform vec4 color4;
varying vec2 vUv;
vec4 adjustColor(vec4 c){
  float i = c.r; vec3 col = vec3(0.0); float a = 0.0;
  if (i >= 0.97) { col = color1.rgb; a = color1.a; }
  else if (i >= 0.7) { col = color2.rgb; a = color2.a; }
  else if (i > 0.5) { col = color3.rgb; a = color3.a; }
  else if (i > 0.0) { col = color4.rgb; a = color4.a; }
  return vec4(col, a * i);
}
void main(){
  float fw = 0.25;
  float ci = floor(mod(speed, 4.0)); float ni = floor(mod(speed + 1.0, 4.0));
  vec4 a = adjustColor(texture2D(map, vec2(vUv.x * fw + ci * fw, vUv.y)));
  vec4 b = adjustColor(texture2D(map, vec2(vUv.x * fw + ni * fw, vUv.y)));
  vec4 f = mix(a, b, fract(speed));
  if (f.a < 0.01 || alp1 < 0.01) discard;
  gl_FragColor = vec4(f.rgb, f.a * alp1);
}`;
function auraColors(u, hex) {
  const c = new THREE.Color(hex); // em sRGB como no jogo
  const r = c.r, g = c.g, b = c.b;
  u.color1.value.set(r + (1 - r) * 0.55, g + (1 - g) * 0.55, b + (1 - b) * 0.55, 1);
  u.color2.value.set(r * 1.75, g * 1.75, b * 1.75, 1);
  u.color3.value.set(r * 1.45, g * 1.45, b * 1.45, 0.95);
  u.color4.value.set(r * 1.1, g * 1.1, b * 1.1, 0.8);
}
function auraMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex }, speed: { value: 0 }, alp1: { value: 0 },
      color1: { value: new THREE.Vector4() }, color2: { value: new THREE.Vector4() },
      color3: { value: new THREE.Vector4() }, color4: { value: new THREE.Vector4() },
    },
    vertexShader: AURA_VS, fragmentShader: AURA_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}
export class Aura {
  constructor(scene, texAura, texSpark, color) {
    this.group = new THREE.Group(); scene.add(this.group);
    const quad = new THREE.PlaneGeometry(2, 2);
    this.matA = auraMaterial(texAura); this.matS = auraMaterial(texSpark);
    this.meshA = new THREE.Mesh(quad, this.matA); this.meshS = new THREE.Mesh(quad, this.matS);
    this.meshA.renderOrder = 5; this.meshS.renderOrder = 6;
    this.glow = new THREE.Sprite(add(color, glowTex(), 0)); this.glow.renderOrder = 4;
    this.group.add(this.glow, this.meshA, this.meshS);
    this.setColor(color);
    this.alpha = 0; this.target = 0; this.size = 1; this.phase = Math.random() * 4; this.sparks = false;
  }
  setColor(hex) { auraColors(this.matA.uniforms, hex); auraColors(this.matS.uniforms, hex); this.glow.material.color.set(hex); }
  update(dt, pos, camera, speedMul = 1) {
    this.alpha += (this.target - this.alpha) * Math.min(1, dt * 8);
    this.phase += dt * 10 * speedMul;
    const vis = this.alpha > 0.01;
    this.group.visible = vis; if (!vis) return;
    this.group.position.copy(pos);
    const yaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z);
    const sx = 1.25 * this.size, sy = 1.55 * this.size;
    for (const m of [this.meshA, this.meshS]) m.rotation.set(0, yaw, 0);
    this.meshA.scale.set(sx, sy, 1); this.meshA.position.set(0, 0.05 + 0.7 * sy, 0);
    const pulse = 1 + Math.sin(this.phase * 0.4) * 0.05;
    this.meshS.scale.set(sx * 0.8 * pulse, sy * 0.65 * pulse, 1); this.meshS.position.set(0, 0.05 + 0.7 * sy - 0.25 * sy, 0);
    this.matA.uniforms.speed.value = this.phase; this.matS.uniforms.speed.value = this.phase * 1.3;
    this.matA.uniforms.alp1.value = this.alpha; this.matS.uniforms.alp1.value = this.sparks ? this.alpha * 0.8 : 0;
    this.glow.position.set(0, 1.0, 0); this.glow.scale.setScalar(3.2 * this.size); this.glow.material.opacity = this.alpha * 0.35;
  }
}

// ---------- sistema simples de partículas/efeitos com tempo de vida ----------
export class FX {
  constructor(scene, camera) { this.scene = scene; this.camera = camera; this.items = []; }
  push(obj, life, update) { this.scene.add(obj); this.items.push({ obj, life, max: life, update }); return obj; }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; it.life -= dt;
      const k = 1 - Math.max(0, it.life) / it.max;
      if (it.update) it.update(it.obj, k, dt);
      if (it.life <= 0) { this.scene.remove(it.obj); this.items.splice(i, 1); }
    }
  }
  sprite(pos, color, tex, size, life, { grow = 1.6, fade = true, opacity = 1, vel = null } = {}) {
    const s = new THREE.Sprite(add(color, tex, opacity)); s.position.copy(pos); s.scale.setScalar(size); s.renderOrder = 10;
    return this.push(s, life, (o, k, dt) => {
      o.scale.setScalar(size * (1 + (grow - 1) * k)); if (fade) o.material.opacity = opacity * (1 - k);
      if (vel) o.position.addScaledVector(vel, dt);
    });
  }
  hit(pos, color = 0xffffff, big = false) {
    this.sprite(pos, 0xffffff, starTex(), big ? 1.5 : 0.9, big ? 0.22 : 0.15, { grow: 1.5 });
    this.sprite(pos, color, glowTex(), big ? 2.4 : 1.4, 0.2, { grow: 1.8, opacity: 0.8 });
    this.sprite(pos, color, ringTex(), big ? 1.2 : 0.6, big ? 0.35 : 0.25, { grow: big ? 4 : 3, opacity: 0.9 });
  }
  explosion(pos, color, scale = 1) {
    this.sprite(pos, 0xffffff, glowTex(), 2.5 * scale, 0.35, { grow: 2.4 });
    this.sprite(pos, color, glowTex(), 4 * scale, 0.6, { grow: 2.2, opacity: 0.9 });
    this.sprite(pos, color, ringTex(), 2 * scale, 0.5, { grow: 5, opacity: 0.9 });
    for (let i = 0; i < 10; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 5);
      this.sprite(pos.clone(), color, glowTex(), 0.5 * scale, 0.45 + Math.random() * 0.3, { grow: 0.3, vel: v });
    }
  }
  dust(pos, n = 6, color = 0xd8f0d8) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a) * 2.5, 0.6 + Math.random(), Math.sin(a) * 2.5);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity: 0.55, depthWrite: false }));
      s.position.copy(pos).add(new THREE.Vector3(0, 0.15, 0)); s.scale.setScalar(0.7);
      this.push(s, 0.6, (o, k, dt) => { o.position.addScaledVector(v, dt * (1 - k)); o.scale.setScalar(0.7 + k * 1.4); o.material.opacity = 0.55 * (1 - k); });
    }
  }
  // pedras que sobem do chão quando o personagem carrega o ki (como no jogo)
  rock(pos, mat) {
    const s = 0.08 + Math.random() * 0.14;
    const m = new THREE.Mesh(rockGeo, mat); m.scale.setScalar(s);
    const a = Math.random() * Math.PI * 2, d = 0.8 + Math.random() * 1.6;
    m.position.set(pos.x + Math.cos(a) * d, pos.y + 0.05, pos.z + Math.sin(a) * d);
    const vy = 1.2 + Math.random() * 1.8, spin = new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(4);
    this.push(m, 1.2 + Math.random() * 0.6, (o, k, dt) => { o.position.y += vy * dt * (1 - k * 0.7); o.rotation.x += spin.x * dt; o.rotation.y += spin.y * dt; if (k > 0.85) o.scale.setScalar(s * (1 - (k - 0.85) / 0.15)); });
  }
  // imagem residual do zanzoken: cópia do modelo em branco que some
  ghost(sourceRoot, color = 0xbfe8ff) {
    const g = sourceRoot.clone(true);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    g.traverse(o => { if (o.isMesh) o.material = mat; });
    sourceRoot.updateWorldMatrix(true, true);
    g.matrixAutoUpdate = false; g.matrix.copy(sourceRoot.matrixWorld);
    this.push(g, 0.35, (o, k) => { mat.opacity = 0.55 * (1 - k); });
  }
}
const rockGeo = new THREE.BoxGeometry(1, 1, 1);

// ---------- bola de ki ----------
export function makeKiBall(color, size = 0.5) {
  const g = new THREE.Group();
  const glow = new THREE.Sprite(add(color, glowTex(), 0.95)); glow.scale.setScalar(size * 2.6);
  const core = new THREE.Sprite(add(0xffffff, glowTex(), 1)); core.scale.setScalar(size * 1.1);
  glow.renderOrder = core.renderOrder = 9;
  g.add(glow, core); g.userData = { glow, core, size };
  return g;
}

// ---------- raio (Kamehameha / raio da morte) ----------
export class Beam {
  constructor(scene, color, radius, waveTex) {
    this.group = new THREE.Group(); scene.add(this.group);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true); cyl.rotateX(Math.PI / 2); cyl.translate(0, 0, 0.5);
    // três camadas: halo colorido, corpo colorido e miolo branco (aditivo, sem textura = sem faixas)
    const mk = (c, o, side = THREE.FrontSide) => new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side }));
    this.halo = mk(color, 0.35, THREE.DoubleSide); this.outer = mk(color, 0.8); this.inner = mk(0xffffff, 0.95);
    this.head = new THREE.Sprite(add(color, glowTex(), 1)); this.head2 = new THREE.Sprite(add(0xffffff, glowTex(), 1));
    this.base = new THREE.Sprite(add(color, glowTex(), 1));
    for (const o of [this.halo, this.outer, this.inner, this.head, this.head2, this.base]) { o.renderOrder = 11; this.group.add(o); }
    this.radius = radius; this.len = 0; this.group.visible = false; this.t = 0;
  }
  set(from, to, len, alpha = 1) {
    this.group.visible = alpha > 0.01;
    this.group.position.copy(from); this.group.lookAt(to);
    const r = this.radius * (0.92 + Math.sin(this.t * 40) * 0.08);
    this.halo.scale.set(r * 1.6, r * 1.6, len); this.outer.scale.set(r, r, len); this.inner.scale.set(r * 0.5, r * 0.5, len);
    this.head.position.set(0, 0, len); this.head.scale.setScalar(r * 5.5); this.head2.position.set(0, 0, len); this.head2.scale.setScalar(r * 2.6);
    this.base.scale.setScalar(r * 4.5);
    this.halo.material.opacity = 0.3 * alpha; this.outer.material.opacity = 0.75 * alpha; this.inner.material.opacity = 0.95 * alpha;
    this.head.material.opacity = alpha; this.head2.material.opacity = alpha; this.base.material.opacity = alpha;
  }
  hide() { this.group.visible = false; }
  dispose(scene) { scene.remove(this.group); }
}
