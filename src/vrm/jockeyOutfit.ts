// Jockey outfit add-ons for the V_horse VRM avatar (public/avatar/vrm/V_horse_avatar.vrm).
// These parts are not in the VRM file; they are built at runtime and attached to its bones:
//   buildHat()               jockey helmet + goggles (attach to the head bone yourself)
//   buildAccessories(vrm)    earrings, hip pouch, glove cuffs (attaches itself)
//   buildClothingAddons(vrm) gloves, shorts, skirt frill (skinned copies; follow the body)
// Call all three right after the VRM loads, before the first vrm.update(), while the model
// is still in its rest pose. Positions are tuned for this specific model.
import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';

type Rgb = THREE.Color;
type SurfaceFn = (u: number, v: number) => { p: number[]; c: Rgb };

const C = {
  pink: new THREE.Color('#f58fa6'),
  pinkDark: new THREE.Color('#e06d89'),
  white: new THREE.Color('#fbf7f8'),
  green: new THREE.Color('#2e9a5a'),
  orange: new THREE.Color('#f39a5c'),
  red: new THREE.Color('#e8546e'),
  frame: new THREE.Color('#f4f1f3'),
  frameShade: new THREE.Color('#c9c3cc'),
  lens: new THREE.Color('#cfe8e4'),
};

function toonGradient() {
  const d = new Uint8Array([150, 150, 150, 255, 235, 235, 235, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}
const grad = toonGradient();
const toon = (opts: THREE.MeshToonMaterialParameters = {}) => new THREE.MeshToonMaterial({ gradientMap: grad, vertexColors: true, side: THREE.DoubleSide, ...opts });
const outlineMat = new THREE.MeshBasicMaterial({ color: '#5a2a35', side: THREE.BackSide });

// grid surface helper: f(u,v) -> {p:[x,y,z], c:Color}
function surface(nu: number, nv: number, f: SurfaceFn) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const { p, c } = f(i / nu, j / nv); pos.push(...p); col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function withOutline(mesh: THREE.Mesh, w = 0.0025) {
  const o = new THREE.Mesh(mesh.geometry.clone(), outlineMat);
  const pos = o.geometry.attributes.position, nor = o.geometry.attributes.normal;
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + nor.getX(i) * w, pos.getY(i) + nor.getY(i) * w, pos.getZ(i) + nor.getZ(i) * w);
  const g = new THREE.Group(); g.add(mesh, o); return g;
}

export function buildHat({ center = [0, 1.50, -0.018], rx = 0.130, ry = 0.142, rz = 0.140 } = {}) {
  const [cx, cy, cz] = center;
  const hat = new THREE.Group(); hat.name = 'JockeyHelmet';
  // azimuth a: 0 = front (+z). Edge polar angle grows toward the back.
  const thetaMax = (a: number) => { const f = Math.pow((1 + Math.cos(a)) / 2, 1.3); return THREE.MathUtils.degToRad(117 - 33 * f); };
  const shellPt = (theta: number, a: number, s = 1): number[] => [cx + Math.sin(theta) * Math.sin(a) * rx * s, cy + Math.cos(theta) * ry * s, cz + Math.sin(theta) * Math.cos(a) * rz * s];

  // 1. shell: pink with a white centre panel running front to back
  const shell = surface(96, 40, (u, v) => {
    const a = u * Math.PI * 2 - Math.PI, th = v * thetaMax(a), p = shellPt(th, a);
    return { p, c: C.pink };
  });
  hat.add(withOutline(new THREE.Mesh(shell, toon())));

  // 1b. white centre panel: a strip laid over the shell from the front edge, over the top, to the back edge
  const meridianPt = (psi: number, x: number, s: number): number[] => { // psi: 0 = top, + toward front, - toward back
    const k = Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
    return [cx + x * s, cy + Math.cos(psi) * ry * k * s, cz + Math.sin(psi) * rz * k * s];
  };
  const psiFront = thetaMax(0) - 0.02, psiBack = -(thetaMax(Math.PI) - 0.02);
  const panel = surface(8, 60, (u, v) => {
    const psi = psiBack + (psiFront - psiBack) * v, w = 0.040 * (0.75 + 0.25 * Math.cos(psi));
    return { p: meridianPt(psi, (u * 2 - 1) * w, 1.006), c: C.white };
  });
  hat.add(new THREE.Mesh(panel, toon()));

  // 2. band around the lower edge: orange / green / white stripes
  const band = surface(96, 6, (u, v) => {
    const a = u * Math.PI * 2 - Math.PI, tm = thetaMax(a), th = tm - 0.30 * (1 - v);
    const c = v < 0.2 ? C.orange : v < 0.75 ? C.green : C.white;
    return { p: shellPt(th, a, 1.012), c };
  });
  hat.add(new THREE.Mesh(band, toon()));

  // 3. top button
  const btn = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 10), toon({ vertexColors: false, color: C.red }));
  btn.position.set(cx, cy + ry - 0.004, cz); btn.scale.y = 0.55; hat.add(btn);

  // 4. visor (brim): forward-pointing curved plate at the front edge
  const brim = surface(48, 8, (u, v) => {
    const a = (u - 0.5) * THREE.MathUtils.degToRad(170), tm = thetaMax(a);
    const e = shellPt(tm, a, 1.0);
    const reach = 0.072 * Math.pow(Math.max(0, Math.cos(a)), 2.4) * v;
    const dirx = Math.sin(a), dirz = Math.cos(a);
    const p = [e[0] + dirx * reach, e[1] - reach * 0.22, e[2] + dirz * reach];
    return { p, c: v > 0.85 ? C.pinkDark : C.pink };
  });
  hat.add(withOutline(new THREE.Mesh(brim, toon()), 0.0018));

  // 5. goggles resting on the front of the helmet, above the visor
  const gog = new THREE.Group(); gog.name = 'Goggles';
  const gy0 = cy + 0.020, gy1 = cy + 0.072; // vertical extent
  const lensShape = (u: number, v: number, s: number, inset: number) => { // u:-1..1 across, v:0..1 up
    const a = u * THREE.MathUtils.degToRad(58);
    const y = gy0 + (gy1 - gy0) * v;
    const th = Math.acos(THREE.MathUtils.clamp((y - cy) / ry, -1, 1));
    return shellPt(th, a, s + inset);
  };
  const frame = surface(60, 10, (u, v) => ({ p: lensShape(u * 2 - 1, v, 1.045, 0), c: (v < 0.12 || v > 0.88) ? C.frameShade : C.frame }));
  gog.add(withOutline(new THREE.Mesh(frame, toon()), 0.0018));
  // two lenses with a bridge gap
  for (const side of [-1, 1]) {
    const lens = surface(30, 8, (u, v) => {
      const uu = side > 0 ? 0.10 + u * 0.82 : -0.92 + u * 0.82;
      const vv = 0.16 + v * 0.68;
      const shine = (u > 0.15 && u < 0.35 && v > 0.45) ? C.white : (v < 0.35 ? C.green.clone().lerp(C.lens, 0.55) : C.lens);
      return { p: lensShape(uu, vv, 1.052, 0), c: shine };
    });
    gog.add(new THREE.Mesh(lens, toon({ transparent: true, opacity: 0.92 })));
  }
  hat.add(gog);
  return hat;
}

// ---- extra accessories: earrings, hip pouch, glove cuffs -------------------------------
// Call right after the VRM loads (rest pose). Each piece is built in world space and then
// attached to its bone so it follows the animation.
export function buildAccessories(vrm: VRM) {
  const raw = (n: Parameters<VRM['humanoid']['getRawBoneNode']>[0]) => vrm.humanoid.getRawBoneNode(n)!;
  vrm.scene.updateMatrixWorld(true);
  const parts = new THREE.Group(); parts.name = 'Accessories';
  const attach = (obj: THREE.Object3D, bone: THREE.Object3D) => { vrm.scene.add(obj); obj.updateMatrixWorld(true); bone.attach(obj); };

  // earrings: hang from the ear lobe (hidden under the hair) so the drop and pearl show below the hair ends
  const headW = raw('head').getWorldPosition(new THREE.Vector3());
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const gold = toon({ vertexColors: false, color: '#e2b04a' });
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.0040, 0.0012, 6, 16), gold);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.030, 6), gold);
    chain.position.y = -0.019;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 10, 8), gold); cap.position.y = -0.034;
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.0058, 14, 10), toon({ vertexColors: false, color: C.orange }));
    drop.scale.set(1, 1.35, 1); drop.position.y = -0.042;
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.0064, 14, 10), toon({ vertexColors: false, color: '#fffaf3' }));
    pearl.position.y = -0.057;
    g.add(hook, chain, cap, drop, pearl);
    // ear lobe: just outside the cheek, a little behind the face plane
    g.position.set(headW.x + s * 0.094, headW.y + 0.010, headW.z + 0.004);
    attach(g, raw('head'));
  }

  // hip pouch / card holder on the character's left hip, hanging from the belt
  const hips = raw('hips');
  const pouch = new THREE.Group(); pouch.name = 'HipPouch';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.078, 0.012), toon({ vertexColors: false, color: '#fbf8f8' }));
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.058), toon({ vertexColors: false, color: '#ffffff' }));
  inner.position.z = 0.0065;
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.064), new THREE.MeshBasicMaterial({ color: '#3a3438' }));
  frame.position.z = 0.0062;
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.040, 0.006), toon({ vertexColors: false, color: C.pinkDark }));
  strap.position.set(-0.018, 0.055, 0);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0016, 6, 16), toon({ vertexColors: false, color: '#c9c3cc' }));
  ring.position.set(-0.018, 0.075, 0);
  pouch.add(body, frame, inner, strap, ring);
  const ang = THREE.MathUtils.degToRad(48);
  pouch.position.set(Math.sin(ang) * 0.175, 0.955, Math.cos(ang) * 0.150);
  pouch.rotation.set(0.08, ang, -0.10);
  pouch.add(withOutline(new THREE.Mesh(body.geometry, body.material), 0.0015));
  attach(pouch, hips);

  // glove cuffs: white frilled ring with a pink band, around each wrist
  for (const side of ['left', 'right'] as const) {
    const hand = raw(`${side}Hand`), lower = raw(`${side}LowerArm`);
    const hp = hand.getWorldPosition(new THREE.Vector3()), lp = lower.getWorldPosition(new THREE.Vector3());
    const dir = hp.clone().sub(lp).normalize();
    const cuff = new THREE.Group();
    const frill = surface(48, 3, (u, v) => {
      const a = u * Math.PI * 2, r = 0.034 + 0.004 * Math.sin(a * 12) * v;
      return { p: [Math.cos(a) * r, -0.010 + 0.022 * v, Math.sin(a) * r], c: v > 0.6 ? C.white : C.frame };
    });
    const band = surface(48, 1, (u, v) => {
      const a = u * Math.PI * 2, r = 0.0335;
      return { p: [Math.cos(a) * r, -0.016 + 0.006 * v, Math.sin(a) * r], c: C.pink };
    });
    cuff.add(new THREE.Mesh(frill, toon()), new THREE.Mesh(band, toon()));
    cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    cuff.position.copy(hp).addScaledVector(dir, -0.012);
    attach(cuff, hand);
  }
  return parts;
}

// ---- skinned add-ons: gloves, shorts, skirt frill ----------------------------------
// Each is a copy of part of an existing skinned mesh (same skeleton and weights), so it
// bends with the hands, legs and swaying skirt.
function skinnedShell(
  src: THREE.SkinnedMesh,
  keepTri: (a: number, b: number, c: number) => boolean,
  move: (v: THREE.Vector3, n: THREE.Vector3, i: number) => void,
  material: THREE.Material,
) {
  const g = src.geometry, pos = g.attributes.position, nor = g.attributes.normal;
  const idx = g.index!.array;
  const grp = g.groups.length ? g.groups[0] : { start: 0, count: idx.length };
  const keep: number[] = [];
  for (let t = grp.start; t < grp.start + grp.count; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (keepTri(a, b, c)) keep.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  const p = Float32Array.from(pos.array as ArrayLike<number>), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i); n.fromBufferAttribute(nor, i);
    move(v, n, i); p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z;
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  out.setAttribute('normal', nor.clone());
  out.setAttribute('skinIndex', g.attributes.skinIndex.clone());
  out.setAttribute('skinWeight', g.attributes.skinWeight.clone());
  out.setIndex(keep); out.computeVertexNormals();
  const m = new THREE.SkinnedMesh(out, material);
  m.bind(src.skeleton, src.bindMatrix); m.frustumCulled = false;
  src.parent!.add(m); return m;
}

export function buildClothingAddons(vrm: VRM) {
  let body: THREE.SkinnedMesh | undefined, skirt: THREE.SkinnedMesh | undefined;
  vrm.scene.traverse(o => {
    if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
    const sm = o as THREE.SkinnedMesh;
    const names = (Array.isArray(sm.material) ? sm.material : [sm.material]).map(m => m.name).join('|');
    if (/Body_00_SKIN/.test(names) && !body) body = sm;
    if (/Bottoms/.test(names) && !skirt) skirt = sm;
  });
  const made: Record<string, THREE.SkinnedMesh> = {};
  const plain = (color: THREE.ColorRepresentation) => new THREE.MeshToonMaterial({ gradientMap: grad, color, side: THREE.DoubleSide });
  if (body) {
    const g = body.geometry, pos = g.attributes.position, si = g.attributes.skinIndex as THREE.BufferAttribute, sw = g.attributes.skinWeight as THREE.BufferAttribute;
    const bones = body.skeleton.bones;
    // gloves: vertices mostly weighted to the hands or fingers
    const handSet = new Set<THREE.Object3D>();
    for (const s of ['left', 'right'] as const) vrm.humanoid.getRawBoneNode(`${s}Hand`)!.traverse(b => handSet.add(b));
    const handW = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) for (let k = 0; k < 4; k++)
      if (handSet.has(bones[si.getComponent(i, k)])) handW[i] += sw.getComponent(i, k);
    made.gloves = skinnedShell(body, (a, b, c) => handW[a] > 0.5 && handW[b] > 0.5 && handW[c] > 0.5,
      (v, n) => v.addScaledVector(n, 0.0016), plain('#fbf8fa'));
    // shorts: hips and upper thighs, with a turned-up cuff at the bottom
    const inShorts = (i: number) => { const y = pos.getY(i); return y > 0.728 && y < 1.02 && Math.abs(pos.getX(i)) < 0.2 && handW[i] < 0.1; };
    made.shorts = skinnedShell(body, (a, b, c) => inShorts(a) && inShorts(b) && inShorts(c),
      (v, n) => v.addScaledVector(n, 0.0065), plain('#fbf8fa'));
    // cuff: the lowest row of the shorts, pushed out a little further
    let sb = Infinity; { const ix = made.shorts.geometry.index!.array; for (let k = 0; k < ix.length; k++) sb = Math.min(sb, pos.getY(ix[k])); }
    made.cuffs = skinnedShell(body, (a, b, c) => inShorts(a) && inShorts(b) && inShorts(c) && Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) < sb + 0.004,
      (v, n) => v.addScaledVector(n, 0.0105), plain('#efe8ee'));
  }
  if (skirt) {
    // frill: the bottom band of the skirt, copied a little lower and outward, in white
    const pos = skirt.geometry.attributes.position;
    let ymin = Infinity; for (let i = 0; i < pos.count; i++) ymin = Math.min(ymin, pos.getY(i));
    const lowRow = (a: number, b: number, c: number) => Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) < ymin + 0.004;
    made.frill = skinnedShell(skirt, lowRow, v => {
      const r = Math.hypot(v.x, v.z) || 1, a = Math.atan2(v.x, v.z);
      const out = -0.003 + 0.004 * Math.cos(a * 12);
      v.x += v.x / r * out; v.z += v.z / r * out; v.y -= 0.026 + 0.006 * Math.sin(a * 12);
    }, plain('#ffffff'));
    made.frill.renderOrder = -1;
  }
  return made;
}
