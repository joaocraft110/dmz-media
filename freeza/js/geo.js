// Carrega modelos GeckoLib/Bedrock (.geo.json) do DragonMine Z como THREE.Group com um Object3D por osso.
// Coordenadas internas = as do Blockbench/GeckoLib (o X do Bedrock é invertido), 1 bloco = 1 unidade (16 px).
import * as THREE from 'three';

const PX = 1 / 16;

// cantos "naturais" de cada face: [topo-esq, topo-dir, baixo-dir, baixo-esq] (x0/x1, y0/y1, z0/z1 -> 0/1)
const CORNERS = {
  north: [[1, 1, 0], [0, 1, 0], [0, 0, 0], [1, 0, 0]],
  south: [[0, 1, 1], [1, 1, 1], [1, 0, 1], [0, 0, 1]],
  east:  [[1, 1, 1], [1, 1, 0], [1, 0, 0], [1, 0, 1]],
  west:  [[0, 1, 0], [0, 1, 1], [0, 0, 1], [0, 0, 0]],
  up:    [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]],
  down:  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
};
const NORMALS = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };

function boxUV(u, v, w, h, d, mirror) {
  const r = {
    east: [u, v + d, u + d, v + d + h],
    north: [u + d, v + d, u + d + w, v + d + h],
    west: [u + d + w, v + d, u + 2 * d + w, v + d + h],
    south: [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h],
    up: [u + d + w, v + d, u + d, v],
    down: [u + d + 2 * w, v, u + d + w, v + d],
  };
  if (mirror) {
    for (const k in r) { const a = r[k]; r[k] = [a[2], a[1], a[0], a[3]]; }
    const e = r.east; r.east = r.west; r.west = e;
  }
  return r;
}

const D2R = Math.PI / 180;

// geometria de um cubo (coordenadas internas, em px) relativa ao pivô do osso
function cubeGeometry(cube, bonePivot, tw, th, out) {
  const [ox, oy, oz] = cube.origin;
  const [w, h, d] = cube.size;
  const inf = cube.inflate || 0;
  // Bedrock -> interno: x vai de -(ox+w) a -ox
  const x0 = -(ox + w) - inf, x1 = -ox + inf;
  const y0 = oy - inf, y1 = oy + h + inf;
  const z0 = oz - inf, z1 = oz + d + inf;
  const X = [x0, x1], Y = [y0, y1], Z = [z0, z1];

  let rects;
  if (Array.isArray(cube.uv)) rects = boxUV(cube.uv[0], cube.uv[1], w, h, d, !!cube.mirror);
  else {
    rects = {};
    for (const f in (cube.uv || {})) {
      const fu = cube.uv[f]; if (!fu || !fu.uv) continue;
      const s = fu.uv_size || [0, 0];
      rects[f] = [fu.uv[0], fu.uv[1], fu.uv[0] + s[0], fu.uv[1] + s[1]];
    }
  }

  // rotação do próprio cubo em torno do pivô dele
  let m = null;
  if (cube.rotation && (cube.rotation[0] || cube.rotation[1] || cube.rotation[2])) {
    const p = cube.pivot || [0, 0, 0];
    const piv = new THREE.Vector3(-p[0], p[1], p[2]);
    const e = new THREE.Euler(-cube.rotation[0] * D2R, -cube.rotation[1] * D2R, cube.rotation[2] * D2R, 'ZYX');
    m = new THREE.Matrix4().makeTranslation(piv.x, piv.y, piv.z)
      .multiply(new THREE.Matrix4().makeRotationFromEuler(e))
      .multiply(new THREE.Matrix4().makeTranslation(-piv.x, -piv.y, -piv.z));
  }
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  const nm = m ? new THREE.Matrix3().getNormalMatrix(m) : null;

  for (const face in CORNERS) {
    const r = rects[face];
    if (!r || (r[0] === r[2] && r[1] === r[3])) continue;
    // face sem área no cubo (plano) só entra se tiver UV
    const c = CORNERS[face];
    const uvs = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    const base = out.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      v.set(X[c[i][0]], Y[c[i][1]], Z[c[i][2]]);
      if (m) v.applyMatrix4(m);
      out.pos.push((v.x - bonePivot.x) * PX, (v.y - bonePivot.y) * PX, (v.z - bonePivot.z) * PX);
      n.fromArray(NORMALS[face]); if (nm) n.applyMatrix3(nm).normalize();
      out.nor.push(n.x, n.y, n.z);
      out.uv.push(uvs[i][0] / tw, 1 - uvs[i][1] / th);
    }
    out.idx.push(base, base + 3, base + 2, base, base + 2, base + 1);
  }
}

/** json = conteúdo do .geo.json; material = THREE.Material com a textura. Retorna {root, bones, rest}. */
export function buildGeo(json, material) {
  const geo = (json['minecraft:geometry'] || [])[0];
  const tw = geo.description.texture_width, th = geo.description.texture_height;
  const root = new THREE.Group();
  const bones = {}, pivots = {}, rest = {};
  for (const b of geo.bones) {
    const p = b.pivot || [0, 0, 0];
    pivots[b.name] = new THREE.Vector3(-p[0], p[1], p[2]);
  }
  for (const b of geo.bones) {
    const g = new THREE.Group();
    g.name = b.name;
    const piv = pivots[b.name];
    const parentPiv = b.parent && pivots[b.parent] ? pivots[b.parent] : new THREE.Vector3();
    g.position.set((piv.x - parentPiv.x) * PX, (piv.y - parentPiv.y) * PX, (piv.z - parentPiv.z) * PX);
    const r = b.rotation || [0, 0, 0];
    g.rotation.set(-r[0] * D2R, -r[1] * D2R, r[2] * D2R, 'ZYX');
    rest[b.name] = { pos: g.position.clone(), rot: new THREE.Vector3(g.rotation.x, g.rotation.y, g.rotation.z) };
    if (b.cubes && b.cubes.length) {
      const out = { pos: [], nor: [], uv: [], idx: [] };
      for (const c of b.cubes) cubeGeometry(c, piv, tw, th, out);
      if (out.idx.length) {
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
        bg.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
        bg.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
        bg.setIndex(out.idx);
        const mesh = new THREE.Mesh(bg, material);
        mesh.name = b.name + '_mesh';
        g.add(mesh);
      }
    }
    bones[b.name] = g;
  }
  for (const b of geo.bones) {
    const g = bones[b.name];
    if (b.parent && bones[b.parent]) bones[b.parent].add(g);
    else root.add(g);
  }
  return { root, bones, rest };
}

/** material padrão de entidade: textura pixelada, transparência recortada */
export function entityMaterial(tex) {
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
}
