// Arena de Namek em blocos (texturas do DragonMine Z): ilha com grama azul, pedras pontudas, árvores ajissa e mar.
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function noise2(x, z) { return Math.sin(x * 0.37 + Math.cos(z * 0.21) * 2.1) * 0.5 + Math.sin(z * 0.29 - x * 0.13) * 0.5; }

export const ARENA_R = 12.5;   // área plana da luta

export async function buildWorld(scene, tl) {
  const load = n => tl.loadAsync(new URL(`../demo/blocks/${n}.png`, import.meta.url).href).then(t => {
    // de perto pixelado como no Minecraft; de longe com mipmap para a grama não "chiar"
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; return t;
  });
  const [gTop, gSide, dirt, stone, cobble, logS, logT, leaves] = await Promise.all(
    ['namek_grass_block_top', 'namek_grass_block_side', 'namek_dirt', 'namek_stone', 'namek_cobblestone',
     'namek_ajissa_log', 'namek_ajissa_log_top', 'namek_ajissa_leaves'].map(load));
  const lam = (t, o = {}) => new THREE.MeshLambertMaterial({ map: t, ...o });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mats = {
    grass: [lam(gSide), lam(gSide), lam(gTop), lam(dirt), lam(gSide), lam(gSide)],
    dirt: lam(dirt), stone: lam(stone), cobble: lam(cobble),
    log: [lam(logS), lam(logS), lam(logT), lam(logT), lam(logS), lam(logS)],
    leaves: lam(leaves, { alphaTest: 0.5, side: THREE.DoubleSide }),
  };
  const lists = { grass: [], dirt: [], stone: [], cobble: [], log: [], leaves: [] };
  const R = 27, rnd = rng(7);
  const heightAt = (x, z) => {
    const d = Math.hypot(x, z);
    const edge = R - 2 + noise2(x * 1.7, z * 1.7) * 2.5;
    if (d > edge) return null;                              // mar
    if (d < ARENA_R + 0.5) return 0;                        // chão plano da luta
    const t = (d - ARENA_R) / (edge - ARENA_R);
    let h = Math.round(noise2(x, z) * 1.6 + 1.2 - t * 2.4);
    return Math.max(-1, Math.min(3, h));
  };
  const hmap = new Map();
  for (let x = -R; x <= R; x++) for (let z = -R; z <= R; z++) {
    const h = heightAt(x, z); if (h === null) continue;
    hmap.set(x + ',' + z, h);
    lists.grass.push([x, h - 1, z]);
  }
  // terra só onde aparece (beirada e degraus): bem menos triângulos no celular
  for (const [key, h] of hmap) {
    const [x, z] = key.split(',').map(Number);
    let low = h - 1;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = hmap.get((x + dx) + ',' + (z + dz));
      low = Math.min(low, n === undefined ? -3 : n - 1);
    }
    for (let y = h - 2; y >= low; y--) lists.dirt.push([x, y, z]);
  }
  // pedras pontudas de Namek em volta da arena
  const spires = [];
  for (let i = 0; i < 13; i++) {
    const a = i / 13 * Math.PI * 2 + rnd() * 0.3, d = 17.5 + rnd() * 6.5;
    const cx = Math.round(Math.cos(a) * d), cz = Math.round(Math.sin(a) * d);
    const base = hmap.get(cx + ',' + cz); if (base === undefined) continue;
    const H = 4 + Math.floor(rnd() * 9), r0 = 1 + rnd() * 1.4;
    spires.push([cx, cz]);
    for (let y = 0; y < H; y++) {
      const r = r0 * (1 - y / (H + 1.5)) + 0.35;
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++)
        if (dx * dx + dz * dz <= r * r) lists[(y + dx + dz) % 5 === 0 ? 'cobble' : 'stone'].push([cx + dx, base + y, cz + dz]);
    }
  }
  // árvores ajissa
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2, d = 17 + rnd() * 7;
    const tx = Math.round(Math.cos(a) * d), tz = Math.round(Math.sin(a) * d);
    const base = hmap.get(tx + ',' + tz); if (base === undefined) continue;
    if (spires.some(([sx, sz]) => Math.hypot(sx - tx, sz - tz) < 3.5)) continue;
    const H = 3 + Math.floor(rnd() * 2);
    for (let y = 0; y < H; y++) lists.log.push([tx, base + y, tz]);
    const cy = base + H + 0.5;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
      const q = dx * dx + dz * dz + (dy - 0.3) * (dy - 0.3) * 1.6;
      if (q <= 5.2 && !(dx === 0 && dz === 0 && dy < 0)) lists.leaves.push([tx + dx, Math.round(cy + dy), tz + dz]);
    }
  }
  // tufos de grama de Namek (plantinha em X) espalhados para o chão não ficar liso
  const grassTex = await load('namek_grass');
  const tuftGeo = new THREE.PlaneGeometry(1, 1); tuftGeo.translate(0, 0.5, 0);
  const tuftMat = new THREE.MeshLambertMaterial({ map: grassTex, alphaTest: 0.5, side: THREE.DoubleSide });
  const tufts = [];
  for (const [key, h] of hmap) {
    const [x, z] = key.split(',').map(Number);
    if (rnd() > (Math.hypot(x, z) < ARENA_R ? 0.08 : 0.22)) continue;
    tufts.push([x + rnd() * 0.6 - 0.3, h, z + rnd() * 0.6 - 0.3, rnd() * Math.PI]);
  }
  const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, tufts.length * 2);
  const q = new THREE.Quaternion(), sc = new THREE.Vector3(0.8, 0.8, 0.8), pv = new THREE.Vector3();
  tufts.forEach((t, i) => {
    for (let j = 0; j < 2; j++) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t[3] + j * Math.PI / 2);
      tuftMesh.setMatrixAt(i * 2 + j, new THREE.Matrix4().compose(pv.set(t[0], t[1], t[2]), q, sc));
    }
  });
  scene.add(tuftMesh);
  const m4 = new THREE.Matrix4();
  for (const k in lists) {
    const arr = lists[k]; if (!arr.length) continue;
    const im = new THREE.InstancedMesh(box, mats[k], arr.length);
    arr.forEach((p, i) => { m4.makeTranslation(p[0], p[1] + 0.5, p[2]); im.setMatrixAt(i, m4); });
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  }
  // mar verde-azulado de Namek
  const water = new THREE.Mesh(new THREE.CircleGeometry(260, 48),
    new THREE.MeshLambertMaterial({ color: 0x5fd7c3, emissive: 0x0f4f48, transparent: true, opacity: 0.9 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -1.15; scene.add(water);
  // ilhas distantes (pilares baixos de pedra, a névoa esconde o resto)
  const far = new THREE.InstancedMesh(box, mats.stone, 40);
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, d = 55 + rnd() * 90, h = 4 + rnd() * 18, w = 2 + rnd() * 5;
    m4.compose(new THREE.Vector3(Math.cos(a) * d, h / 2 - 1.2, Math.sin(a) * d), new THREE.Quaternion(), new THREE.Vector3(w, h, w));
    far.setMatrixAt(i, m4);
  }
  scene.add(far);
  // céu verde de Namek
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#5fbf86'); gr.addColorStop(0.55, '#a8e3b4'); gr.addColorStop(1, '#d8f4d6');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const sky = new THREE.CanvasTexture(c); sky.colorSpace = THREE.SRGBColorSpace;
  scene.background = sky;
  scene.fog = new THREE.Fog(0xb9ebc4, 35, 150);
  // luz
  scene.add(new THREE.HemisphereLight(0xf2fff4, 0x2e7a6a, 1.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(18, 30, 10); scene.add(sun);
  return { heightAt: (x, z) => hmap.get(Math.round(x) + ',' + Math.round(z)) ?? 0 };
}
