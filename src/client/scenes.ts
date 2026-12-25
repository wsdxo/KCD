import * as THREE from 'three';
import type { PoiDef, WorldLayoutDef, InteractableDef } from '../data/world.ts';
import { interactableWorldPos } from '../data/world.ts';
import { addLawLandmarks } from './lawLandmarks.ts';

export interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface WorldSceneHandle {
  scene: THREE.Scene;
  colliders: Collider[];
  worldRoot: THREE.Group;
  update(time: number, dt: number): void;
  sky: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
}

export interface ArenaSceneHandle {
  scene: THREE.Scene;
  update(time: number, dt: number): void;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MatOpts {
  rough?: number;
  metal?: number;
  emissive?: number;
  emissiveColor?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

function makeMatCache() {
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  return (color: number, opts: MatOpts = {}): THREE.MeshStandardMaterial => {
    const key = `${color}|${opts.rough ?? 0.78}|${opts.metal ?? 0.08}|${opts.emissive ?? 0}|${opts.emissiveColor ?? 0}|${opts.side ?? THREE.FrontSide}|${opts.transparent ?? false}|${opts.opacity ?? 1}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.78,
      metalness: opts.metal ?? 0.08,
      side: opts.side ?? THREE.FrontSide,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
    });
    if (opts.emissive) {
      m.emissive = new THREE.Color(opts.emissiveColor ?? color);
      m.emissiveIntensity = opts.emissive;
    }
    cache.set(key, m);
    return m;
  };
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  opts: { cast?: boolean; receive?: boolean; rotX?: number; rotY?: number; rotZ?: number; sx?: number; sy?: number; sz?: number } = {},
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rotX != null) m.rotation.x = opts.rotX;
  if (opts.rotY != null) m.rotation.y = opts.rotY;
  if (opts.rotZ != null) m.rotation.z = opts.rotZ;
  if (opts.sx != null || opts.sy != null || opts.sz != null) m.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? false;
  parent.add(m);
  return m;
}

function makeSky(opts: {
  top: number;
  mid: number;
  horizon: number;
  below: number;
  fog: number;
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  cloudColor: number;
  cloudAmount: number;
}): THREE.Mesh {
  const u = {
    uTop: { value: new THREE.Color(opts.top) },
    uMid: { value: new THREE.Color(opts.mid) },
    uHor: { value: new THREE.Color(opts.horizon) },
    uBelow: { value: new THREE.Color(opts.below) },
    uSunDir: { value: new THREE.Vector3(...opts.sunDir).normalize() },
    uSunCol: { value: new THREE.Vector3(...opts.sunColor) },
    uCloud: { value: new THREE.Color(opts.cloudColor) },
    uCloudAmt: { value: opts.cloudAmount },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uHor, uBelow, uSunDir, uSunCol, uCloud; uniform float uCloudAmt, uTime;
      varying vec3 vDir;
      float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vnoise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float s=0.0; float a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+vec2(13.1,7.7); a*=0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.3, h));
        col = mix(col, uTop, smoothstep(0.25, 0.92, h));
        col = mix(col, uBelow, smoothstep(0.0, -0.28, h));
        vec3 sd = normalize(uSunDir);
        float s = max(dot(d, sd), 0.0);
        float disc = smoothstep(0.99925, 0.99965, s);
        col += uSunCol * (disc * 4.5 + pow(s, 120.0) * 0.55 + pow(s, 12.0) * 0.16);
        // soft cloud bands near horizon
        vec2 cuv = d.xz / (h + 0.22);
        float cl = fbm(cuv * vec2(0.55, 1.2) + vec2(uTime * 0.003, 0.0));
        cl = smoothstep(0.46, 0.78, cl);
        float band = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.35, 0.7, h));
        float sunThrough = 0.55 + 0.65 * pow(s, 5.0);
        col = mix(col, uCloud * sunThrough + uSunCol * pow(s, 24.0) * 0.25, cl * band * uCloudAmt);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(340, 32, 18), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -20;
  (mesh.userData as { u: typeof u }).u = u;
  return mesh;
}

function makeWorldGroundTexture(layout: WorldLayoutDef): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const R = 95;
  const u = (x: number) => ((x + R) / (R * 2)) * size;
  const v = (z: number) => ((z + R) / (R * 2)) * size;
  const rnd = mulberry32(9173);

  g.fillStyle = '#4d5940';
  g.fillRect(0, 0, size, size);
  // mottled grass / dirt patches
  const patchCols = ['#586347', '#43503a', '#5c6044', '#6c6248', '#3d4935'];
  for (let i = 0; i < 420; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 12 + rnd() * 55;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const col = patchCols[Math.floor(rnd() * patchCols.length)]!;
    grd.addColorStop(0, col + '88');
    grd.addColorStop(1, col + '00');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // road network between POIs
  const route = ['village', 'camp', 'abbey', 'arena', 'beacon', 'village'];
  const pts = route
    .map((id) => layout.pois.find((p) => p.id === id))
    .filter((p): p is PoiDef => !!p)
    .map((p) => ({ x: u(p.pos.x), y: v(p.pos.z) }));
  const drawPath = (width: number, color: string) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) g.moveTo(p.x, p.y);
      else {
        const prev = pts[i - 1]!;
        const mx = (prev.x + p.x) / 2 + Math.sin(i * 2.7) * 26;
        const my = (prev.y + p.y) / 2 + Math.cos(i * 1.9) * 26;
        g.quadraticCurveTo(mx, my, p.x, p.y);
      }
    });
    g.stroke();
  };
  drawPath(42, '#6f654f');
  drawPath(26, '#8a7b5e');
  drawPath(8, '#a39270');
  // POI dirt / cobble aprons
  for (const poi of layout.pois) {
    const x = u(poi.pos.x);
    const y = v(poi.pos.z);
    const r = (poi.radius + 4) * (size / (R * 2));
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    if (poi.kind === 'village') {
      grd.addColorStop(0, '#8f836d');
      grd.addColorStop(0.72, '#7b6f5b');
      grd.addColorStop(1, '#6b644faa');
    } else if (poi.kind === 'arena') {
      grd.addColorStop(0, '#8a8780');
      grd.addColorStop(0.8, '#6e6b66');
      grd.addColorStop(1, '#5b574e00');
    } else if (poi.kind === 'abbey') {
      grd.addColorStop(0, '#6f6a68');
      grd.addColorStop(0.75, '#5f5b52');
      grd.addColorStop(1, '#4e514500');
    } else {
      grd.addColorStop(0, '#6c5d44');
      grd.addColorStop(0.7, '#5d5540');
      grd.addColorStop(1, '#4d523b00');
    }
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // fine grain specks
  for (let i = 0; i < 6000; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    g.fillStyle = rnd() < 0.5 ? 'rgba(20,24,16,.12)' : 'rgba(220,205,160,.07)';
    g.fillRect(x, y, 1 + rnd() * 2.4, 1 + rnd() * 2.4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeArenaTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const rnd = mulberry32(4477);
  g.fillStyle = '#595755';
  g.fillRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;
  // noise blocks
  for (let i = 0; i < 2200; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * size * 0.5;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const s = 4 + rnd() * 14;
    g.fillStyle = rnd() < 0.5 ? 'rgba(30,30,34,.10)' : 'rgba(200,190,170,.06)';
    g.fillRect(x - s / 2, y - s / 2, s, s * (0.5 + rnd()));
  }
  // concentric stone rings
  for (let ring = 1; ring <= 9; ring++) {
    const r = (ring / 9) * (size * 0.49);
    g.strokeStyle = 'rgba(24,23,26,.48)';
    g.lineWidth = ring % 3 === 0 ? 9 : 5;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(210,200,180,.08)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, r + 4, 0, Math.PI * 2);
    g.stroke();
  }
  // radial joints
  const spokes = 28;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2 + 0.06;
    g.strokeStyle = 'rgba(22,21,24,.38)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * size * 0.07, cy + Math.sin(a) * size * 0.07);
    g.lineTo(cx + Math.cos(a) * size * 0.49, cy + Math.sin(a) * size * 0.49);
    g.stroke();
  }
  // center duel emblem: gold ring + crossed lines
  g.strokeStyle = 'rgba(211,166,88,.5)';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(cx, cy, size * 0.065, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.arc(cx, cy, size * 0.085, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(211,166,88,.25)';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(cx - 38, cy - 38);
  g.lineTo(cx + 38, cy + 38);
  g.moveTo(cx + 38, cy - 38);
  g.lineTo(cx - 38, cy + 38);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildWorldScene(layout: WorldLayoutDef, opts: { low?: boolean } = {}): WorldSceneHandle {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xb39a86, 0.0072);
  const worldRoot = new THREE.Group();
  scene.add(worldRoot);
  const M = makeMatCache();
  const rnd = mulberry32(20261223);
  const colliders: Collider[] = [];
  const flickers: { light?: THREE.PointLight; obj: THREE.Object3D; base: number; phase: number; kind: 'flame' | 'cloth' }[] = [];

  const sunDir: [number, number, number] = [-0.55, 0.42, -0.72];
  const sky = makeSky({
    top: 0x324562,
    mid: 0x8d7a86,
    horizon: 0xe8ad76,
    below: 0x544b44,
    fog: 0xb39a86,
    sunDir,
    sunColor: [1.9, 1.1, 0.62],
    cloudColor: 0xb5948d,
    cloudAmount: 0.55,
  });
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xc7d4ee, 0x4f4538, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc78f, 2.5);
  sun.position.set(sunDir[0] * 55, sunDir[1] * 55 + 20, sunDir[2] * 55);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.low ? 1024 : 2048, opts.low ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -64;
  sc.right = 64;
  sc.top = 64;
  sc.bottom = -64;
  sc.near = 1;
  sc.far = 180;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0x7b91c7, 0.35);
  fill.position.set(40, 25, 35);
  scene.add(fill);

  // Ground
  const groundTex = makeWorldGroundTexture(layout);
  const ground = addMesh(
    worldRoot,
    new THREE.CircleGeometry(95, 72),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0 }),
    0,
    0,
    0,
    { rotX: -Math.PI / 2, cast: false, receive: true },
  );
  ground.name = 'world-ground';

  const poiCenter = (id: string) => layout.pois.find((p) => p.id === id) ?? layout.pois[0]!;

  // ---------- Helpers for POI props ----------
  const addCampfire = (parent: THREE.Group, x: number, z: number, size = 1) => {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    parent.add(grp);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      addMesh(grp, new THREE.DodecahedronGeometry(0.23 * size, 0), M(0x66625e, { rough: 0.95 }), Math.cos(a) * 0.78 * size, 0.16, Math.sin(a) * 0.78 * size, { cast: false });
    }
    addMesh(grp, new THREE.CylinderGeometry(0.12 * size, 0.14 * size, 1.1 * size, 6), M(0x38271c, { rough: 0.95 }), 0, 0.16, 0, { rotZ: Math.PI / 2, rotY: 0.5 });
    addMesh(grp, new THREE.CylinderGeometry(0.12 * size, 0.14 * size, 1.1 * size, 6), M(0x35251b, { rough: 0.95 }), 0, 0.18, 0, { rotZ: Math.PI / 2, rotY: -0.7 });
    const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 1.35, 0.35), transparent: true, opacity: 0.92 });
    const flame = addMesh(grp, new THREE.ConeGeometry(0.36 * size, 1.05 * size, 7), flameMat, 0, 0.68 * size, 0, { cast: false });
    const inner = addMesh(grp, new THREE.ConeGeometry(0.2 * size, 0.72 * size, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(5, 3.1, 1.1) }), 0, 0.6 * size, 0, { cast: false });
    const light = new THREE.PointLight(0xffa04e, 14 * size, 13 * size, 2);
    light.position.set(0, 1.3, 0);
    grp.add(light);
    flickers.push({ light, obj: flame, base: 14 * size, phase: rnd() * 10, kind: 'flame' });
    flickers.push({ obj: inner, base: 1, phase: rnd() * 10, kind: 'flame' });
  };

  const addBanner = (parent: THREE.Group, x: number, y: number, z: number, color: number, rotY = 0, h = 2.0) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    parent.add(grp);
    addMesh(grp, new THREE.CylinderGeometry(0.045, 0.045, h + 0.6, 6), M(0x3b2c20, { rough: 0.85 }), 0, 0, 0);
    addMesh(grp, new THREE.BoxGeometry(0.82, h, 0.035), M(color, { rough: 0.92, side: THREE.DoubleSide }), 0.45, 0.05, 0, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(0.1, h * 0.78, 0.05), M(0xd7ad55, { rough: 0.55, metal: 0.35 }), 0.45, 0.05, 0.015, { cast: false });
    flickers.push({ obj: grp, base: 1, phase: rnd() * 9, kind: 'cloth' });
    return grp;
  };

  const addCottage = (parent: THREE.Group, x: number, z: number, rot: number, scale = 1) => {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = rot;
    grp.scale.setScalar(scale);
    parent.add(grp);
    addMesh(grp, new THREE.BoxGeometry(4.4, 2.6, 3.4), M(0x8f8676, { rough: 0.92 }), 0, 1.3, 0);
    for (const sx of [-1, 1]) {
      addMesh(grp, new THREE.BoxGeometry(0.24, 2.62, 3.46), M(0x4a3524, { rough: 0.9 }), sx * 2.05, 1.3, 0);
      addMesh(grp, new THREE.BoxGeometry(4.5, 2.64, 0.26), M(0x4a3524, { rough: 0.9 }), 0, 1.3, sx * 1.55);
    }
    addMesh(grp, new THREE.ConeGeometry(3.5, 2.5, 4), M(0x4a2e26, { rough: 0.95 }), 0, 3.78, 0, { rotY: Math.PI / 4, sz: 0.86 });
    addMesh(grp, new THREE.BoxGeometry(0.9, 1.65, 0.16), M(0x2b1d15, { rough: 0.9 }), 0, 0.84, 1.76);
    addMesh(grp, new THREE.BoxGeometry(0.84, 0.74, 0.08), M(0xffc36b, { emissive: 1.4, emissiveColor: 0xff9b3f, rough: 0.6 }), 1.35, 1.45, 1.76, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(0.08, 0.76, 0.84), M(0xffc36b, { emissive: 1.2, emissiveColor: 0xff9b3f, rough: 0.6 }), 2.24, 1.45, 0, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(0.62, 1.7, 0.62), M(0x625b57, { rough: 0.95 }), 1.55, 4.0, -0.5);
    // small fence
    for (let i = -2; i <= 2; i++) {
      addMesh(grp, new THREE.BoxGeometry(0.12, 0.75, 0.12), M(0x4b3827, { rough: 0.95 }), 3.25, 0.37, i * 0.55, { cast: false });
    }
    addMesh(grp, new THREE.BoxGeometry(0.08, 0.09, 2.4), M(0x4b3827, { rough: 0.95 }), 3.25, 0.55, 0, { cast: false });
  };

  // ---------- Village ----------
  {
    const poi = poiCenter('village');
    const vx = poi.pos.x;
    const vz = poi.pos.z;
    const grp = new THREE.Group();
    worldRoot.add(grp);
    addCottage(grp, vx - 5.5, vz - 2.5, 1.15);
    addCottage(grp, vx + 2.5, vz - 6.5, -0.25, 0.95);
    addCottage(grp, vx - 1.5, vz + 5.8, 2.9, 0.9);
    addCottage(grp, vx + 6.8, vz - 1.8, -1.1, 0.85);
    colliders.push({ x: vx - 5.5, z: vz - 2.5, r: 2.6 }, { x: vx + 2.5, z: vz - 6.5, r: 2.4 }, { x: vx - 1.5, z: vz + 5.8, r: 2.3 }, { x: vx + 6.8, z: vz - 1.8, r: 2.2 });
    // well
    addMesh(grp, new THREE.CylinderGeometry(1.05, 1.1, 0.8, 12), M(0x77706a, { rough: 0.95 }), vx - 1.5, 0.4, vz - 2.5);
    addMesh(grp, new THREE.CylinderGeometry(0.86, 0.86, 0.82, 12), M(0x1d2a37, { rough: 0.4 }), vx - 1.5, 0.41, vz - 2.5, { cast: false });
    for (const sx of [-1, 1]) addMesh(grp, new THREE.BoxGeometry(0.12, 2.1, 0.12), M(0x4a3524), vx - 1.5 + sx * 0.9, 1.25, vz - 2.5);
    addMesh(grp, new THREE.ConeGeometry(1.45, 0.9, 4), M(0x4b2f27), vx - 1.5, 2.65, vz - 2.5, { rotY: Math.PI / 4 });
    colliders.push({ x: vx - 1.5, z: vz - 2.5, r: 1.25 });

    // Notice board
    const noticePos = interactableWorldPos(layout, layout.interactables.find((i) => i.id === 'village.notice')!);
    const nb = new THREE.Group();
    nb.position.set(noticePos.x, 0, noticePos.z);
    nb.rotation.y = 0.35;
    grp.add(nb);
    for (const sx of [-1, 1]) addMesh(nb, new THREE.BoxGeometry(0.16, 2.1, 0.16), M(0x453123, { rough: 0.95 }), sx * 1.05, 1.05, 0);
    addMesh(nb, new THREE.BoxGeometry(2.45, 1.35, 0.16), M(0x5c412c, { rough: 0.92 }), 0, 1.55, 0);
    addMesh(nb, new THREE.BoxGeometry(2.15, 1.05, 0.18), M(0xbfa77d, { rough: 0.95 }), 0, 1.55, 0.015, { cast: false });
    addMesh(nb, new THREE.BoxGeometry(0.55, 0.42, 0.03), M(0xe7dab4, { rough: 0.95 }), -0.55, 1.62, 0.12, { cast: false });
    addMesh(nb, new THREE.BoxGeometry(0.52, 0.34, 0.03), M(0xd9c79c, { rough: 0.95 }), 0.48, 1.48, 0.12, { cast: false });
    addMesh(nb, new THREE.ConeGeometry(1.55, 0.55, 4), M(0x4b2e26), 0, 2.6, 0, { rotY: Math.PI / 4, sz: 0.5 });
    colliders.push({ x: noticePos.x, z: noticePos.z, r: 0.9 });

    // Clock tower
    const clockPos = interactableWorldPos(layout, layout.interactables.find((i) => i.id === 'village.clock')!);
    const ct = new THREE.Group();
    ct.position.set(clockPos.x, 0, clockPos.z);
    grp.add(ct);
    const stone = M(0x716e70, { rough: 0.94 });
    addMesh(ct, new THREE.BoxGeometry(3.3, 8.6, 3.3), stone, 0, 4.3, 0);
    addMesh(ct, new THREE.BoxGeometry(3.7, 0.5, 3.7), M(0x5c595c, { rough: 0.95 }), 0, 8.55, 0);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      addMesh(ct, new THREE.BoxGeometry(0.65, 0.6, 0.65), stone, sx * 1.4, 9.05, sz * 1.4);
    }
    addMesh(ct, new THREE.ConeGeometry(2.6, 2.8, 4), M(0x3d2a28, { rough: 0.95 }), 0, 10.55, 0, { rotY: Math.PI / 4 });
    // clock face facing +Z
    addMesh(ct, new THREE.CylinderGeometry(1.12, 1.12, 0.14, 24), M(0x1e1c1a, { rough: 0.8 }), 0, 6.8, 1.69, { rotX: Math.PI / 2, cast: false });
    addMesh(ct, new THREE.CylinderGeometry(0.98, 0.98, 0.17, 24), M(0xe9d6a2, { rough: 0.7, emissive: 0.25, emissiveColor: 0xe1b567 }), 0, 6.8, 1.72, { rotX: Math.PI / 2, cast: false });
    addMesh(ct, new THREE.BoxGeometry(0.08, 0.6, 0.04), M(0x2a1d18), 0.0, 7.02, 1.83, { rotZ: 0.35, cast: false });
    addMesh(ct, new THREE.BoxGeometry(0.07, 0.42, 0.04), M(0x2a1d18), 0.16, 6.8, 1.83, { rotZ: -1.2, cast: false });
    // glowing cellar door at ground
    addMesh(ct, new THREE.BoxGeometry(1.25, 1.85, 0.2), M(0x2c1e18, { rough: 0.85 }), 0, 0.93, 1.68);
    addMesh(ct, new THREE.BoxGeometry(1.0, 1.5, 0.08), M(0x4d3528, { rough: 0.8, emissive: 0.3, emissiveColor: 0xe0a34e }), 0, 0.85, 1.8, { cast: false });
    addMesh(ct, new THREE.TorusGeometry(0.52, 0.055, 6, 18, Math.PI), M(0xd6aa57, { metal: 0.5, rough: 0.45, emissive: 0.8, emissiveColor: 0x9c6e2e }), 0, 1.65, 1.82, { cast: false });
    colliders.push({ x: clockPos.x, z: clockPos.z, r: 2.15 });

    // Armory rack
    const armPos = interactableWorldPos(layout, layout.interactables.find((i) => i.id === 'village.armory')!);
    const ar = new THREE.Group();
    ar.position.set(armPos.x, 0, armPos.z);
    ar.rotation.y = -0.4;
    grp.add(ar);
    for (const sx of [-1, 1]) addMesh(ar, new THREE.BoxGeometry(0.14, 2.2, 0.14), M(0x453123), sx * 1.2, 1.1, 0);
    addMesh(ar, new THREE.BoxGeometry(2.55, 0.12, 0.12), M(0x453123), 0, 1.75, 0);
    addMesh(ar, new THREE.BoxGeometry(2.55, 0.12, 0.12), M(0x453123), 0, 0.8, 0);
    // displayed blade & mace, shield
    addMesh(ar, new THREE.BoxGeometry(0.09, 1.42, 0.035), M(0xcbd4e2, { metal: 0.85, rough: 0.25, emissive: 0.35, emissiveColor: 0x9fb8e8 }), -0.55, 1.3, 0.05, { rotZ: 0.05, cast: false });
    addMesh(ar, new THREE.BoxGeometry(0.34, 0.06, 0.07), M(0xd0a34e, { metal: 0.6, rough: 0.4 }), -0.55, 0.98, 0.05, { cast: false });
    addMesh(ar, new THREE.CylinderGeometry(0.035, 0.035, 0.78, 6), M(0x5c3f29), 0.3, 1.3, 0.05, { cast: false });
    addMesh(ar, new THREE.IcosahedronGeometry(0.16, 0), M(0x9a9ca4, { metal: 0.75, rough: 0.3 }), 0.3, 1.74, 0.05, { cast: false });
    addMesh(ar, new THREE.CylinderGeometry(0.43, 0.43, 0.06, 16), M(0x244c82, { rough: 0.85 }), 0.95, 1.35, 0.08, { rotX: Math.PI / 2, cast: false });
    addMesh(ar, new THREE.TorusGeometry(0.43, 0.04, 6, 16), M(0xd3a649, { metal: 0.5 }), 0.95, 1.35, 0.1, { cast: false });
    colliders.push({ x: armPos.x, z: armPos.z, r: 1.1 });
    const firePos = interactableWorldPos(layout, layout.interactables.find((i) => i.id === 'village.fire')!);
    addCampfire(grp, firePos.x, firePos.z, 1.15);
    colliders.push({ x: firePos.x, z: firePos.z, r: 0.9 });
    addBanner(grp, vx + 0.5, 4.2, vz - 3.8, 0x244c82, 0.2, 2.2);
    addBanner(grp, vx - 3.4, 4.0, vz + 0.8, 0x244c82, -0.4, 2.0);
  }

  // ---------- Bandit camp ----------
  {
    const poi = poiCenter('camp');
    const cx = poi.pos.x;
    const cz = poi.pos.z;
    const grp = new THREE.Group();
    worldRoot.add(grp);
    // palisade posts around radius ~9.2 with opening toward village (southwest)
    const n = 30;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (i === 22 || i === 23) continue; // opening
      const x = cx + Math.cos(a) * 9.4;
      const z = cz + Math.sin(a) * 9.4;
      const h = 2.1 + (i % 3) * 0.28;
      addMesh(grp, new THREE.CylinderGeometry(0.22, 0.28, h, 6), M(0x4b3322, { rough: 0.96 }), x, h / 2, z, { rotZ: (rnd() - 0.5) * 0.12 });
    }
    // two tents off-center (clear center for encounter)
    const tent = (x: number, z: number, col: number, s = 1) => {
      addMesh(grp, new THREE.ConeGeometry(2.1 * s, 2.5 * s, 5), M(col, { rough: 0.92, side: THREE.DoubleSide }), x, 1.25 * s, z);
      addMesh(grp, new THREE.BoxGeometry(0.12, 2.55 * s, 0.12), M(0x3b291c), x, 1.3 * s, z);
      addMesh(grp, new THREE.BoxGeometry(0.9 * s, 1.15 * s, 0.1), M(0x1b1412), x, 0.58 * s, z + 1.15 * s);
      colliders.push({ x, z, r: 1.75 * s });
    };
    tent(cx - 6.2, cz - 4.2, 0x5c2d27, 1);
    tent(cx + 6.4, cz - 3.0, 0x4d332a, 0.92);
    tent(cx + 4.8, cz + 5.2, 0x563327, 0.85);
    // crates/barrels
    const crate = (x: number, z: number, s = 1) => {
      addMesh(grp, new THREE.BoxGeometry(1.05 * s, 1.05 * s, 1.05 * s), M(0x5f452d, { rough: 0.94 }), x, 0.52 * s, z, { rotY: rnd() * 1.4 });
      addMesh(grp, new THREE.BoxGeometry(1.1 * s, 0.1 * s, 1.1 * s), M(0x38281b), x, 0.78 * s, z, { rotY: rnd() * 1.4, cast: false });
    };
    crate(cx - 5.2, cz + 4.4, 1.0);
    crate(cx - 4.1, cz + 5.6, 0.8);
    crate(cx + 7.2, cz + 1.4, 1.05);
    for (const [bx, bz] of [[cx + 6.4, cz + 2.6], [cx - 7.0, cz + 1.6]] as const) {
      addMesh(grp, new THREE.CylinderGeometry(0.45, 0.45, 0.95, 10), M(0x4d3523), bx, 0.48, bz);
      addMesh(grp, new THREE.CylinderGeometry(0.48, 0.48, 0.09, 10), M(0x23201d, { metal: 0.5 }), bx, 0.66, bz, { cast: false });
    }
    addCampfire(grp, cx, cz, 1.25);
    colliders.push({ x: cx, z: cz, r: 1.1 });
    addBanner(grp, cx - 2.2, 3.0, cz - 4.4, 0x7a241e, 0.4, 1.8);
    // warning stakes
    for (const [sx, sz] of [[-2.6, 5.2], [2.8, 5.4]] as const) {
      addMesh(grp, new THREE.CylinderGeometry(0.06, 0.08, 1.9, 6), M(0x3f2b1d), cx + sx, 0.95, cz + sz);
      addMesh(grp, new THREE.BoxGeometry(0.5, 0.36, 0.06), M(0xcfc39d, { rough: 0.95 }), cx + sx, 1.65, cz + sz, { cast: false });
    }
  }

  // ---------- Abbey ----------
  {
    const poi = poiCenter('abbey');
    const ax = poi.pos.x;
    const az = poi.pos.z;
    const grp = new THREE.Group();
    worldRoot.add(grp);
    const stone = M(0x6b696b, { rough: 0.96 });
    const stoneDark = M(0x4f4d51, { rough: 0.97 });
    // broken perimeter walls with large gaps (ruin)
    const wall = (x: number, z: number, w: number, h: number, d = 0.9, rotY = 0) => {
      addMesh(grp, new THREE.BoxGeometry(w, h, d), stone, x, h / 2, z, { rotY });
      addMesh(grp, new THREE.BoxGeometry(w + 0.3, 0.28, d + 0.3), stoneDark, x, h + 0.1, z, { rotY });
    };
    wall(ax, az - 10, 13, 3.8);
    wall(ax - 9.5, az - 4.5, 1.0, 3.2, 6.5);
    wall(ax - 9.5, az + 6.0, 1.0, 2.0, 4.0);
    wall(ax + 9.5, az - 2.0, 1.0, 2.4, 5.2);
    wall(ax + 9.5, az + 6.0, 1.0, 3.5, 4.5);
    // entrance arch pillars to south-west
    for (const s of [-1, 1]) {
      addMesh(grp, new THREE.BoxGeometry(1.3, 4.3, 1.3), stone, ax - 4.0 + s * 2.2, 2.15, az + 9.8);
      addMesh(grp, new THREE.BoxGeometry(1.7, 0.45, 1.7), stoneDark, ax - 4.0 + s * 2.2, 4.5, az + 9.8);
    }
    addMesh(grp, new THREE.BoxGeometry(5.9, 0.8, 1.5), stone, ax - 4.0, 5.0, az + 9.8);
    // side library shelves
    const libPos = interactableWorldPos(layout, layout.interactables.find((i) => i.id === 'abbey.library')!);
    const lib = new THREE.Group();
    lib.position.set(libPos.x, 0, libPos.z);
    lib.rotation.y = -0.6;
    grp.add(lib);
    for (const sx of [-1.6, 1.6]) {
      addMesh(lib, new THREE.BoxGeometry(1.9, 3.1, 0.7), M(0x4b3525, { rough: 0.92 }), sx, 1.55, 0);
      for (let r = 0; r < 3; r++) {
        addMesh(lib, new THREE.BoxGeometry(1.72, 0.07, 0.74), M(0x2d1e16), sx, 0.62 + r * 0.85, 0.02, { cast: false });
        for (let k = 0; k < 5; k++) {
          const cols = [0x6d2d2c, 0x2f4a6c, 0x756039, 0x3f5a43, 0x5b3b63];
          addMesh(lib, new THREE.BoxGeometry(0.18, 0.58, 0.5), M(cols[(k + r + (sx > 0 ? 2 : 0)) % cols.length]!, { rough: 0.9 }), sx - 0.55 + k * 0.27, 0.97 + r * 0.85, 0.08, { cast: false });
        }
      }
    }
    addMesh(lib, new THREE.BoxGeometry(1.5, 0.85, 0.8), M(0x513925, { rough: 0.9 }), 0, 0.43, 0.9);
    addMesh(lib, new THREE.BoxGeometry(1.25, 0.08, 0.75), M(0xdcc9a1, { rough: 0.95 }), 0, 0.9, 0.9, { rotX: 0.18, cast: false });
    addMesh(lib, new THREE.CylinderGeometry(0.05, 0.05, 0.34, 6), M(0xe8dfc8), -0.45, 1.08, 0.95, { cast: false });
    addMesh(lib, new THREE.ConeGeometry(0.06, 0.14, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.5, 2.0, 0.6) }), -0.45, 1.34, 0.95, { cast: false });
    colliders.push({ x: libPos.x, z: libPos.z, r: 1.9 });

    // Seven lock cloister ring around locks interactable
    const lockPos = interactableWorldPos(layout, layout.interactables.find((i) => i.id === 'abbey.locks')!);
    const cl = new THREE.Group();
    cl.position.set(lockPos.x, 0, lockPos.z);
    grp.add(cl);
    addMesh(cl, new THREE.CylinderGeometry(3.5, 3.6, 0.14, 28), M(0x5c5a5e, { rough: 0.95 }), 0, 0.07, 0, { cast: false, receive: true });
    addMesh(cl, new THREE.TorusGeometry(3.15, 0.045, 6, 40), M(0xb99a5a, { metal: 0.5, rough: 0.5, emissive: 0.45, emissiveColor: 0xb97a32 }), 0, 0.16, 0, { rotX: Math.PI / 2, cast: false });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      const px = Math.cos(a) * 2.55;
      const pz = Math.sin(a) * 2.55;
      addMesh(cl, new THREE.CylinderGeometry(0.24, 0.34, 1.05, 6), M(0x5d5a5c, { rough: 0.95 }), px, 0.52, pz);
      addMesh(cl, new THREE.TorusGeometry(0.2, 0.05, 6, 12), M(i % 2 ? 0xa88448 : 0x7d6aa8, { metal: 0.55, rough: 0.45, emissive: 0.35, emissiveColor: i % 2 ? 0x9b6b2b : 0x5c4b9a }), px, 1.16, pz, { rotX: Math.PI / 2, cast: false });
    }
    // central stone lectern
    addMesh(cl, new THREE.CylinderGeometry(0.55, 0.75, 1.1, 8), M(0x565359, { rough: 0.94 }), 0, 0.55, 0);
    addMesh(cl, new THREE.BoxGeometry(1.3, 0.12, 0.9), M(0x4a4438, { rough: 0.8 }), 0, 1.16, 0, { rotX: 0.22 });
    addMesh(cl, new THREE.BoxGeometry(0.95, 0.05, 0.68), M(0xe4d3ad, { rough: 0.95 }), 0, 1.24, 0.02, { rotX: 0.22, cast: false });
    colliders.push({ x: lockPos.x, z: lockPos.z, r: 0.85 });
    // broken bell arch & pillars
    for (const [px, pz, ph] of [[ax - 6, az - 6, 6.2], [ax + 6, az - 6, 5.4], [ax + 1, az - 7, 3.2]] as const) {
      addMesh(grp, new THREE.CylinderGeometry(0.62, 0.78, ph, 8), stone, px, ph / 2, pz);
      addMesh(grp, new THREE.BoxGeometry(1.7, 0.5, 1.7), stoneDark, px, ph + 0.15, pz);
    }
    addBanner(grp, ax - 4.0, 6.2, az + 9.0, 0x5d3e88, 0, 2.4);
    addBanner(grp, ax + 4.4, 4.6, az + 8.2, 0x5d3e88, -0.3, 2.0);
  }

  // ---------- Beacon hill ----------
  {
    const poi = poiCenter('beacon');
    const bx = poi.pos.x;
    const bz = poi.pos.z;
    const grp = new THREE.Group();
    worldRoot.add(grp);
    addMesh(grp, new THREE.CylinderGeometry(5.4, 6.0, 0.16, 24), M(0x6f6b66, { rough: 0.96 }), bx, 0.08, bz, { cast: false, receive: true });
    addMesh(grp, new THREE.TorusGeometry(4.6, 0.07, 6, 40), M(0xb88d4a, { metal: 0.5, rough: 0.5, emissive: 0.4, emissiveColor: 0xaa6d2e }), bx, 0.18, bz, { rotX: Math.PI / 2, cast: false });
    const wood = M(0x4a3321, { rough: 0.95 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const px = bx + Math.cos(a) * 1.45;
      const pz = bz + Math.sin(a) * 1.45;
      addMesh(grp, new THREE.CylinderGeometry(0.14, 0.2, 6.3, 6), wood, px, 3.15, pz, { rotZ: Math.cos(a) * 0.08, rotX: -Math.sin(a) * 0.08 });
      colliders.push({ x: px, z: pz, r: 0.35 });
    }
    addMesh(grp, new THREE.BoxGeometry(3.1, 0.22, 0.24), wood, bx, 3.4, bz);
    addMesh(grp, new THREE.BoxGeometry(0.24, 0.22, 3.1), wood, bx, 3.4, bz);
    addMesh(grp, new THREE.CylinderGeometry(1.05, 0.8, 0.62, 12), M(0x3e3a38, { metal: 0.4, rough: 0.6 }), bx, 6.35, bz);
    addMesh(grp, new THREE.CylinderGeometry(1.16, 1.16, 0.14, 12), M(0x8a6a3b, { metal: 0.55, rough: 0.5 }), bx, 6.68, bz, { cast: false });
    const bf1 = addMesh(grp, new THREE.ConeGeometry(0.6, 1.75, 7), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(4.2, 1.75, 0.42) }), bx, 7.5, bz, { cast: false });
    const bf2 = addMesh(grp, new THREE.ConeGeometry(0.32, 1.1, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(6, 3.8, 1.3) }), bx, 7.3, bz, { cast: false });
    const light = new THREE.PointLight(0xff9c48, 28, 24, 2);
    light.position.set(bx, 7.6, bz);
    grp.add(light);
    flickers.push({ light, obj: bf1, base: 28, phase: 2, kind: 'flame' });
    flickers.push({ obj: bf2, base: 1, phase: 4, kind: 'flame' });
    // ladder & signal horns / logs
    addMesh(grp, new THREE.BoxGeometry(0.55, 5.6, 0.1), M(0x3c2a1b, { rough: 0.95 }), bx - 1.55, 2.9, bz + 0.5, { rotZ: 0.08 });
    for (const sx of [-1, 1]) addMesh(grp, new THREE.CylinderGeometry(0.06, 0.08, 1.2, 6), M(0x3c2a1b), bx + sx * 0.35, 0.7, bz + 4.2, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(1.0, 0.5, 0.08), M(0x8e2e24, { rough: 0.85 }), bx, 1.05, bz + 4.2, { cast: false });
  }

  // ---------- Arena exterior gate ----------
  {
    const poi = poiCenter('arena');
    const gx = poi.pos.x;
    const gz = poi.pos.z;
    const grp = new THREE.Group();
    worldRoot.add(grp);
    const stone = M(0x6b6a70, { rough: 0.93 });
    const dark = M(0x48484f, { rough: 0.94 });
    for (const s of [-1, 1]) {
      addMesh(grp, new THREE.CylinderGeometry(2.1, 2.5, 8.0, 10), stone, gx + s * 5.0, 4.0, gz - 1.0);
      addMesh(grp, new THREE.CylinderGeometry(2.6, 2.6, 0.7, 10), dark, gx + s * 5.0, 8.2, gz - 1.0);
      addMesh(grp, new THREE.ConeGeometry(2.7, 2.2, 10), M(0x3c3540, { rough: 0.95 }), gx + s * 5.0, 9.6, gz - 1.0);
      colliders.push({ x: gx + s * 5.0, z: gz - 1.0, r: 2.4 });
      addBanner(grp, gx + s * 5.0 + (s < 0 ? -2.2 : 2.2), 6.3, gz + 0.4, 0x2d598c, s < 0 ? 0.1 : -0.1, 2.8);
    }
    addMesh(grp, new THREE.BoxGeometry(11.4, 1.7, 2.4), dark, gx, 8.4, gz - 1.0);
    addMesh(grp, new THREE.BoxGeometry(7.0, 5.6, 0.6), M(0x2c2528, { rough: 0.88 }), gx, 3.0, gz - 1.0);
    addMesh(grp, new THREE.BoxGeometry(6.3, 4.9, 0.25), M(0x49372f, { rough: 0.85, emissive: 0.25, emissiveColor: 0x9c7f4e }), gx, 3.0, gz - 0.65, { cast: false });
    addMesh(grp, new THREE.TorusGeometry(1.2, 0.11, 8, 24), M(0xd5aa54, { metal: 0.6, rough: 0.4, emissive: 0.7, emissiveColor: 0x9d7129 }), gx, 3.3, gz - 0.5, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(0.14, 2.4, 0.12), M(0xd5aa54, { metal: 0.6, rough: 0.4, emissive: 0.5, emissiveColor: 0x9d7129 }), gx, 3.3, gz - 0.4, { cast: false });
    // steps
    for (let i = 0; i < 3; i++) addMesh(grp, new THREE.BoxGeometry(7.6 - i * 0.7, 0.18, 1.25), stone, gx, 0.09 + i * 0.09, gz + 2.0 - i * 0.44, { cast: false, receive: true });
    // outer colosseum silhouette behind
    for (let i = 0; i < 7; i++) {
      const a = -0.9 + i * 0.3;
      const px = gx + Math.cos(a) * 15;
      const pz = gz + 9 + Math.sin(a) * 6;
      addMesh(grp, new THREE.BoxGeometry(1.2, 6.2, 1.2), stone, px, 3.1, pz, { rotY: -a });
    }
    addMesh(grp, new THREE.CylinderGeometry(15.5, 15.8, 1.5, 28, 1, true), dark, gx, 6.6, gz + 9);
  }

  // ---------- Boundary hills ----------
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + 0.1;
    const r = 88 + (i % 4) * 4;
    const h = 10 + (i % 5) * 3.5;
    addMesh(
      worldRoot,
      new THREE.ConeGeometry(16 + (i % 3) * 4, h, 6),
      M(i % 2 ? 0x354330 : 0x3e483a, { rough: 1 }),
      Math.cos(a) * r,
      h / 2 - 1,
      Math.sin(a) * r,
      { rotY: i * 0.7, cast: false },
    );
  }

  // ---------- Trees / rocks / grass ----------
  const treePositions: { x: number; z: number; s: number }[] = [];
  let guard = 0;
  while (treePositions.length < 78 && guard++ < 1200) {
    const a = rnd() * Math.PI * 2;
    const r = 10 + Math.sqrt(rnd()) * (layout.radius + 16);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x, z) < 12) continue;
    if (x > -6 && x < 10 && z > 30) continue; // keep arena approach clear
    if (layout.pois.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) < p.radius + 4.5)) continue;
    treePositions.push({ x, z, s: 0.8 + rnd() * 0.75 });
    colliders.push({ x, z, r: 0.55 * (0.8 + rnd() * 0.4) });
  }
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.36, 2.2, 6);
  const leafGeo = new THREE.ConeGeometry(1.55, 3.1, 7);
  const trunks = new THREE.InstancedMesh(trunkGeo, M(0x463323, { rough: 0.96 }), treePositions.length);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 }), treePositions.length * 3);
  trunks.castShadow = true;
  leaves.castShadow = true;
  trunks.receiveShadow = false;
  const dummy = new THREE.Object3D();
  const leafCols = [0x344d32, 0x3d5a36, 0x2e4630, 0x45603b];
  let leafIdx = 0;
  treePositions.forEach((tp, i) => {
    dummy.position.set(tp.x, 1.1 * tp.s, tp.z);
    dummy.scale.set(tp.s, tp.s, tp.s);
    dummy.rotation.set(0, rnd() * Math.PI, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    const col = new THREE.Color(leafCols[i % leafCols.length]!);
    for (let layer = 0; layer < 3; layer++) {
      dummy.position.set(tp.x, (2.7 + layer * 1.15) * tp.s, tp.z);
      const sc = tp.s * (1.0 - layer * 0.19);
      dummy.scale.set(sc, sc, sc);
      dummy.rotation.set(0, rnd() * Math.PI, 0);
      dummy.updateMatrix();
      leaves.setMatrixAt(leafIdx, dummy.matrix);
      leaves.setColorAt(leafIdx, col.clone().multiplyScalar(1.0 - layer * 0.05));
      leafIdx += 1;
    }
  });
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
  worldRoot.add(trunks, leaves);

  // rocks
  const rockGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const rockMat = M(0x696761, { rough: 0.96 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 34);
  rocks.castShadow = true;
  let rc = 0;
  guard = 0;
  while (rc < 34 && guard++ < 600) {
    const a = rnd() * Math.PI * 2;
    const r = 9 + rnd() * (layout.radius + 8);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (layout.pois.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) < p.radius + 2.5)) continue;
    const s = 0.5 + rnd() * 1.1;
    dummy.position.set(x, 0.18 * s, z);
    dummy.scale.set(s, s * (0.55 + rnd() * 0.5), s);
    dummy.rotation.set(rnd() * 0.6, rnd() * 6.28, rnd() * 0.5);
    dummy.updateMatrix();
    rocks.setMatrixAt(rc++, dummy.matrix);
  }
  rocks.count = rc;
  rocks.instanceMatrix.needsUpdate = true;
  worldRoot.add(rocks);

  // grass tufts near play area
  const grassGeo = new THREE.ConeGeometry(0.09, 0.42, 4);
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x4d603b, roughness: 0.96 });
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, 480);
  let gi = 0;
  guard = 0;
  while (gi < 480 && guard++ < 2000) {
    const a = rnd() * Math.PI * 2;
    const r = 6 + Math.sqrt(rnd()) * (layout.radius + 4);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (layout.pois.some((p) => Math.hypot(x - p.pos.x, z - p.pos.z) < p.radius - 1)) continue;
    const s = 0.6 + rnd() * 0.9;
    dummy.position.set(x, 0.19 * s, z);
    dummy.scale.set(s, s, s);
    dummy.rotation.set(0, rnd() * 3.14, 0);
    dummy.updateMatrix();
    grass.setMatrixAt(gi++, dummy.matrix);
  }
  grass.count = gi;
  grass.instanceMatrix.needsUpdate = true;
  worldRoot.add(grass);
  addLawLandmarks(worldRoot, layout);

  const update = (time: number, dt: number): void => {
    const su = (sky as THREE.Mesh & { userData: { u: { uTime: { value: number } } } }).userData.u;
    su.uTime.value = time;
    for (const f of flickers) {
      if (f.kind === 'flame') {
        const s = 0.88 + Math.sin(time * 11 + f.phase) * 0.08 + Math.sin(time * 17.3 + f.phase * 2) * 0.05;
        f.obj.scale.set(s, 0.9 + Math.sin(time * 13 + f.phase) * 0.12, s);
        if (f.light) {
          f.light.intensity = f.base * (0.85 + Math.sin(time * 9 + f.phase) * 0.12 + Math.sin(time * 21 + f.phase) * 0.06);
        }
      } else {
        f.obj.rotation.z = Math.sin(time * 1.6 + f.phase) * 0.035;
      }
    }
    void dt;
  };
  return { scene, colliders, worldRoot, update, sky, sun, hemi };
}

export function buildArenaScene(opts: { low?: boolean } = {}): ArenaSceneHandle {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x141a24, 0.012);
  const M = makeMatCache();
  const rnd = mulberry32(8128);
  const flickers: { light?: THREE.PointLight; obj: THREE.Object3D; phase: number; base: number }[] = [];
  const sunDir: [number, number, number] = [0.35, 0.55, -0.7];
  const sky = makeSky({
    top: 0x0e1626,
    mid: 0x243047,
    horizon: 0x7b5d59,
    below: 0x151822,
    fog: 0x141a24,
    sunDir,
    sunColor: [1.2, 0.7, 0.45],
    cloudColor: 0x3b3f55,
    cloudAmount: 0.35,
  });
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(0x9fb4e0, 0x302a2e, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc996, 2.0);
  sun.position.set(sunDir[0] * 30, sunDir[1] * 30 + 12, sunDir[2] * 30);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.low ? 1024 : 2048, opts.low ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -17;
  sc.right = 17;
  sc.top = 17;
  sc.bottom = -17;
  sc.near = 1;
  sc.far = 80;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  // Floor
  const floorTex = makeArenaTexture();
  const floor = addMesh(
    scene,
    new THREE.CircleGeometry(11.2, 72),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.78, metalness: 0.06 }),
    0,
    0,
    0,
    { rotX: -Math.PI / 2, cast: false, receive: true },
  );
  floor.name = 'arena-floor';
  // outer dark rim
  addMesh(scene, new THREE.RingGeometry(11.2, 12.4, 64), M(0x292b32, { rough: 0.93 }), 0, 0.015, 0, { rotX: -Math.PI / 2, cast: false, receive: true });

  const stone = M(0x4e4d57, { rough: 0.92 });
  const stoneDark = M(0x34343e, { rough: 0.94 });
  // wall ring + pillars + arches
  addMesh(scene, new THREE.CylinderGeometry(15.2, 15.8, 1.3, 40, 1, true), stoneDark, 0, 7.2, 0, { cast: false });
  addMesh(scene, new THREE.CylinderGeometry(12.6, 12.6, 0.55, 40, 1, true), stone, 0, 0.3, 0, { cast: false });
  const pillarCount = 18;
  for (let i = 0; i < pillarCount; i++) {
    const a = (i / pillarCount) * Math.PI * 2;
    const x = Math.cos(a) * 13.2;
    const z = Math.sin(a) * 13.2;
    addMesh(scene, new THREE.BoxGeometry(1.0, 5.2, 1.0), stone, x, 2.6, z, { rotY: -a });
    addMesh(scene, new THREE.BoxGeometry(1.35, 0.34, 1.35), stoneDark, x, 5.25, z, { rotY: -a });
    addMesh(scene, new THREE.BoxGeometry(0.55, 1.0, 0.55), M(0x585761, { rough: 0.92 }), x, 6.2, z, { rotY: -a, cast: false });
    // upper tier columns
    const bx = Math.cos(a + Math.PI / pillarCount) * 14.4;
    const bz = Math.sin(a + Math.PI / pillarCount) * 14.4;
    addMesh(scene, new THREE.BoxGeometry(0.85, 2.6, 0.85), stoneDark, bx, 7.5, bz, { rotY: -a, cast: false });
  }
  // banners around pillars (alternating blue/gold for player side and crimson for opponent side)
  const bannerCols = [0x244e86, 0x7c2130, 0x244e86, 0x7c2130, 0x244e86, 0x7c2130];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.32;
    const x = Math.cos(a) * 12.15;
    const z = Math.sin(a) * 12.15;
    const col = i % 2 === 0 ? 0x285995 : 0x852335;
    const grp = new THREE.Group();
    grp.position.set(x, 3.6, z);
    grp.rotation.y = -a + Math.PI / 2;
    scene.add(grp);
    addMesh(grp, new THREE.BoxGeometry(1.35, 2.5, 0.05), M(col, { rough: 0.9, side: THREE.DoubleSide }), 0, 0, 0, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(0.18, 2.0, 0.07), M(0xd9b15b, { rough: 0.55, metal: 0.4 }), 0, 0.05, 0.03, { cast: false });
    addMesh(grp, new THREE.BoxGeometry(0.7, 0.14, 0.08), M(0xd9b15b, { rough: 0.55, metal: 0.4 }), 0, 0.34, 0.03, { cast: false });
    flickers.push({ obj: grp, phase: rnd() * 10, base: 1 });
  }
  void bannerCols;

  // Torches with real lights (4) + bright HDR flames
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(4.5, 1.9, 0.45) });
  const flameMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(7, 4.4, 1.4) });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * 11.85;
    const z = Math.sin(a) * 11.85;
    addMesh(scene, new THREE.CylinderGeometry(0.07, 0.1, 2.5, 6), M(0x30251e), x, 2.1, z, { cast: false });
    addMesh(scene, new THREE.CylinderGeometry(0.32, 0.16, 0.36, 8), M(0x3d3634, { metal: 0.5, rough: 0.55 }), x, 3.35, z, { cast: false });
    const f1 = addMesh(scene, new THREE.ConeGeometry(0.28, 0.86, 7), flameMat, x, 3.93, z, { cast: false });
    const f2 = addMesh(scene, new THREE.ConeGeometry(0.13, 0.5, 6), flameMat2, x, 3.82, z, { cast: false });
    if (i % 2 === 0) {
      const l = new THREE.PointLight(0xff9a4a, 18, 18, 2);
      l.position.set(x, 4.1, z);
      scene.add(l);
      flickers.push({ light: l, obj: f1, phase: rnd() * 10, base: 18 });
    } else {
      flickers.push({ obj: f1, phase: rnd() * 10, base: 1 });
    }
    flickers.push({ obj: f2, phase: rnd() * 10, base: 1 });
  }
  // Gate arch at +z or -z
  addMesh(scene, new THREE.BoxGeometry(5.0, 5.0, 0.8), stoneDark, 0, 2.5, 15.1);
  addMesh(scene, new THREE.BoxGeometry(3.4, 3.8, 0.3), M(0x1a171b), 0, 2.0, 14.65, { cast: false });
  addMesh(scene, new THREE.TorusGeometry(1.65, 0.14, 8, 24, Math.PI), M(0xd5ac59, { metal: 0.55, rough: 0.4, emissive: 0.6, emissiveColor: 0x8b6224 }), 0, 2.7, 14.5, { cast: false });

  // Floating embers
  const emberGeo = new THREE.SphereGeometry(0.035, 5, 4);
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 1.2, 0.35), transparent: true, opacity: 0.85 });
  const embers: { mesh: THREE.Mesh; speed: number; ph: number }[] = [];
  for (let i = 0; i < 36; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 1.5 + rnd() * 10.5;
    const m = new THREE.Mesh(emberGeo, emberMat);
    m.position.set(Math.cos(a) * r, 0.5 + rnd() * 4.2, Math.sin(a) * r);
    scene.add(m);
    embers.push({ mesh: m, speed: 0.25 + rnd() * 0.6, ph: rnd() * 10 });
  }

  const update = (time: number, dt: number): void => {
    const su = (sky as THREE.Mesh & { userData: { u: { uTime: { value: number } } } }).userData.u;
    su.uTime.value = time;
    for (const f of flickers) {
      if (f.light) {
        f.light.intensity = f.base * (0.85 + Math.sin(time * 9 + f.phase) * 0.12 + Math.sin(time * 21 + f.phase) * 0.06);
        f.obj.scale.set(0.9 + Math.sin(time * 12 + f.phase) * 0.07, 0.9 + Math.sin(time * 15 + f.phase) * 0.12, 0.9 + Math.sin(time * 12 + f.phase) * 0.07);
      } else if ((f.obj as THREE.Group).children.length > 2) {
        f.obj.rotation.z = Math.sin(time * 1.4 + f.phase) * 0.04;
      } else {
        f.obj.scale.set(0.9 + Math.sin(time * 12 + f.phase) * 0.07, 0.9 + Math.sin(time * 15 + f.phase) * 0.12, 0.9 + Math.sin(time * 12 + f.phase) * 0.07);
      }
    }
    for (const e of embers) {
      e.mesh.position.y += dt * e.speed;
      e.mesh.position.x += Math.sin(time * 0.8 + e.ph) * dt * 0.14;
      e.mesh.position.z += Math.cos(time * 0.6 + e.ph) * dt * 0.12;
      if (e.mesh.position.y > 5.0) e.mesh.position.y = 0.4;
    }
  };
  return { scene, update, sun, hemi };
}
