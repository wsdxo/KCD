import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildWorldScene, type WorldSceneHandle } from '../client/scenes.ts';
import { interactableWorldPos, type InteractableKind, type PoiKind, type WorldLayoutDef } from '../data/world.ts';
import { useEditor } from './store.ts';
import { NumField, Section, SelectField, TextAreaField, TextField } from './widgets.tsx';

type SelKind = 'poi' | 'interactable';
interface Selection {
  kind: SelKind;
  id: string;
}

interface MarkerEntry {
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  pinMat: THREE.MeshStandardMaterial;
  baseColor: number;
  ring: THREE.Mesh;
  pin: THREE.Mesh;
}

const POI_KINDS: readonly PoiKind[] = ['village', 'camp', 'abbey', 'beacon', 'arena'];
const IT_KINDS: readonly InteractableKind[] = [
  'notice',
  'clock',
  'armory',
  'fire',
  'camp',
  'locks',
  'library',
  'beacon',
  'arena',
  'index',
  'eagle',
  'puppet',
  'oracle',
];

const POI_KIND_LABEL: Record<PoiKind, string> = {
  village: '村庄 village',
  camp: '营地 camp',
  abbey: '修道院 abbey',
  beacon: '烽火台 beacon',
  arena: '竞技场 arena',
};

const IT_KIND_LABEL: Record<InteractableKind, string> = {
  notice: '告示板 notice',
  clock: '钟楼 clock',
  armory: '军械架 armory',
  fire: '篝火 fire',
  camp: '营地挑战 camp',
  locks: '七锁回廊 locks',
  library: '旧书室 library',
  beacon: '烽火台 beacon',
  arena: '鉴律场大门 arena',
  index: '大索引书库 index',
  eagle: '观星台 eagle',
  puppet: '习律傀儡 puppet',
  oracle: '多舌圣堂 oracle',
};

function hexOf(n: number): string {
  return `#${(n >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      try {
        mesh.geometry.dispose();
      } catch {
        /* ignore */
      }
    }
    const matRaw = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    const mats = Array.isArray(matRaw) ? matRaw : matRaw ? [matRaw] : [];
    for (const m of mats) {
      const anyMat = m as any;
      for (const key of ['map', 'alphaMap', 'emissiveMap', 'normalMap', 'roughnessMap']) {
        const t = anyMat[key];
        if (t && typeof t.dispose === 'function') {
          try {
            t.dispose();
          } catch {
            /* ignore */
          }
        }
      }
      try {
        m.dispose();
      } catch {
        /* ignore */
      }
    }
  });
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function WorldEditor() {
  const layout = useEditor((s) => s.doc.layout);
  const update = useEditor((s) => s.update);
  const setPieTarget = useEditor((s) => s.setPieTarget);
  const [sel, setSel] = useState<Selection | null>(() => {
    const first = layout.pois.find((p) => p.kind === 'village') ?? layout.pois[0];
    return first ? { kind: 'poi', id: first.id } : null;
  });
  const [focusTick, setFocusTick] = useState(0);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const selRef = useRef(sel);
  selRef.current = sel;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const statusRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const worldRef = useRef<WorldSceneHandle | null>(null);
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const pickablesRef = useRef<THREE.Object3D[]>([]);
  const orbitRef = useRef({ yaw: 0.78, pitch: 0.82, dist: 42, target: new THREE.Vector3() });
  const dragRef = useRef<{ active: boolean; kind: SelKind; id: string; moved: boolean; startX: number; startY: number } | null>(null);
  const dragWorldRef = useRef<{ x: number; z: number } | null>(null);

  useEffect(() => {
    setPieTarget('explore');
  }, [setPieTarget]);

  // Ensure the local selection still exists after structural edits.
  useEffect(() => {
    if (!sel) {
      const first = layout.pois[0];
      if (first) setSel({ kind: 'poi', id: first.id });
      return;
    }
    if (sel.kind === 'poi' && !layout.pois.some((p) => p.id === sel.id)) {
      const next = layout.pois[0];
      setSel(next ? { kind: 'poi', id: next.id } : null);
    } else if (sel.kind === 'interactable' && !layout.interactables.some((i) => i.id === sel.id)) {
      const nextIt = layout.interactables[0];
      const nextPoi = layout.pois[0];
      if (nextIt) setSel({ kind: 'interactable', id: nextIt.id });
      else if (nextPoi) setSel({ kind: 'poi', id: nextPoi.id });
      else setSel(null);
    }
  }, [layout, sel]);

  // Focus the camera target when the selected object changes (or on explicit focus).
  useEffect(() => {
    if (!sel) return;
    const l = layoutRef.current;
    let p: { x: number; z: number } | null = null;
    if (sel.kind === 'poi') {
      const poi = l.pois.find((x) => x.id === sel.id);
      if (poi) p = poi.pos;
    } else {
      const it = l.interactables.find((x) => x.id === sel.id);
      if (it) p = interactableWorldPos(l, it);
    }
    if (p) {
      orbitRef.current.target.set(p.x, 0, p.z);
      orbitRef.current.dist = Math.min(orbitRef.current.dist, 46);
    }
  }, [sel?.kind, sel?.id, focusTick]);

  // Three.js renderer + manual orbit camera + picking / dragging.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'world-canvas';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 520);
    cameraRef.current = camera;
    const raycaster = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    const resize = (): void => {
      const w = Math.max(2, container.clientWidth);
      const h = Math.max(2, container.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    let raf = 0;
    let lastTime = performance.now();
    const t0 = performance.now();
    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const time = (now - t0) / 1000;
      const world = worldRef.current;
      if (world) world.update(time, dt);
      const o = orbitRef.current;
      const cp = Math.cos(o.pitch);
      camera.position.set(
        o.target.x + Math.sin(o.yaw) * cp * o.dist,
        Math.max(4, Math.sin(o.pitch) * o.dist),
        o.target.z + Math.cos(o.yaw) * cp * o.dist,
      );
      camera.lookAt(o.target.x, 1.1, o.target.z);
      const scene = sceneRef.current;
      if (scene) renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    const canvas = renderer.domElement;
    const ndc = new THREE.Vector2();
    const updateNdc = (ev: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };
    const pick = (ev: PointerEvent): { kind: SelKind; id: string } | null => {
      updateNdc(ev);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(pickablesRef.current, false);
      if (hits.length === 0) return null;
      const ud = hits[0]!.object.userData as { markerKind?: SelKind; markerId?: string };
      if (ud.markerKind && ud.markerId) return { kind: ud.markerKind, id: ud.markerId };
      return null;
    };
    const groundPoint = (ev: PointerEvent): { x: number; z: number } | null => {
      updateNdc(ev);
      raycaster.setFromCamera(ndc, camera);
      const out = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(ground, out)) return null;
      return { x: out.x, z: out.z };
    };
    const setMarkerVisual = (kind: SelKind, id: string, x: number, z: number): void => {
      const m = markersRef.current.get(`${kind}:${id}`);
      if (m) {
        m.group.position.x = x;
        m.group.position.z = z;
      }
    };

    const onPointerDown = (ev: PointerEvent): void => {
      if (ev.button !== 0 && ev.button !== 2) return;
      ev.preventDefault();
      const hit = ev.button === 0 ? pick(ev) : null;
      if (hit) {
        setSel(hit);
        selRef.current = hit;
        dragRef.current = {
          active: true,
          kind: hit.kind,
          id: hit.id,
          moved: false,
          startX: ev.clientX,
          startY: ev.clientY,
        };
        dragWorldRef.current = null;
        canvas.classList.add('dragging');
      } else {
        dragRef.current = null;
        const mode: 'orbit' | 'pan' = ev.button === 2 ? 'pan' : 'orbit';
        let lastX = ev.clientX;
        let lastY = ev.clientY;
        const onMove = (e: PointerEvent): void => {
          const dx = e.clientX - lastX;
          const dy = e.clientY - lastY;
          lastX = e.clientX;
          lastY = e.clientY;
          const o = orbitRef.current;
          if (mode === 'orbit') {
            o.yaw -= dx * 0.0048;
            o.pitch = Math.max(0.16, Math.min(1.42, o.pitch + dy * 0.0038));
          } else {
            const k = o.dist * 0.0016;
            const rightX = Math.cos(o.yaw);
            const rightZ = -Math.sin(o.yaw);
            const fwdX = -Math.sin(o.yaw);
            const fwdZ = -Math.cos(o.yaw);
            o.target.x -= rightX * dx * k + fwdX * dy * k;
            o.target.z -= rightZ * dx * k + fwdZ * dy * k;
          }
        };
        const onUp = (): void => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        return;
      }
      const d = dragRef.current;
      if (!d) return;
      const onMove = (e: PointerEvent): void => {
        if (!d.active) return;
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 3) d.moved = true;
        const gp = groundPoint(e);
        if (!gp) return;
        const maxR = layoutRef.current.radius;
        const r = Math.hypot(gp.x, gp.z);
        let x = gp.x;
        let z = gp.z;
        if (r > maxR) {
          x = (gp.x / r) * maxR;
          z = (gp.z / r) * maxR;
        }
        dragWorldRef.current = { x: round2(x), z: round2(z) };
        setMarkerVisual(d.kind, d.id, x, z);
        if (statusRef.current) {
          statusRef.current.textContent = `拖拽 ${d.kind} ${d.id} → x=${x.toFixed(1)}, z=${z.toFixed(1)}`;
        }
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        canvas.classList.remove('dragging');
        const drag = dragRef.current;
        const pos = dragWorldRef.current;
        dragRef.current = null;
        dragWorldRef.current = null;
        if (statusRef.current) statusRef.current.textContent = '就绪 · 左键拖标记移动 · 左键拖动旋转视角 · 右键拖动平移 · 滚轮缩放';
        if (!drag || !drag.moved || !pos) return;
        const l = layoutRef.current;
        if (drag.kind === 'poi') {
          update('拖拽移动 POI', (d) => {
            const poi = d.layout.pois.find((p: any) => p.id === drag.id);
            if (poi) {
              poi.pos.x = pos.x;
              poi.pos.z = pos.z;
            }
          });
          setFocusTick((v) => v + 1);
        } else {
          const it = l.interactables.find((i) => i.id === drag.id);
          const poi = it ? l.pois.find((p) => p.id === it.poiId) : null;
          if (!it || !poi) return;
          const ox = round2(pos.x - poi.pos.x);
          const oz = round2(pos.z - poi.pos.z);
          update('拖拽移动交互点', (d) => {
            const target = d.layout.interactables.find((i: any) => i.id === drag.id);
            if (target) {
              target.offset.x = ox;
              target.offset.z = oz;
            }
          });
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };
    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault();
      const o = orbitRef.current;
      o.dist = Math.max(12, Math.min(145, o.dist * Math.exp(ev.deltaY * 0.0011)));
    };
    const onContext = (ev: Event): void => ev.preventDefault();
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContext);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContext);
      if (sceneRef.current) disposeObject(sceneRef.current);
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
      worldRef.current = null;
    };
  }, [update]);

  const structuralKey = useMemo(
    () =>
      layout.pois
        .map((p) => `${p.id}|${p.kind}|${p.pos.x.toFixed(2)},${p.pos.z.toFixed(2)}|${p.radius.toFixed(2)}|${p.color}`)
        .join(';') +
      '#' +
      layout.interactables
        .map(
          (i) =>
            `${i.id}|${i.poiId}|${i.kind}|${i.offset.x.toFixed(2)},${i.offset.z.toFixed(2)}|${i.radius.toFixed(2)}|${i.label}`,
        )
        .join(';') +
      `#${layout.radius}`,
    [layout],
  );

  const applyHighlight = (): void => {
    const current = selRef.current;
    for (const [key, entry] of markersRef.current) {
      const active = current ? key === `${current.kind}:${current.id}` : false;
      entry.ringMat.color.setHex(active ? 0xffe9b0 : entry.baseColor);
      entry.ringMat.opacity = active ? 1 : 0.62;
      entry.pinMat.emissive.setHex(active ? 0xffd27a : entry.baseColor);
      entry.pinMat.emissiveIntensity = active ? 1.8 : 0.75;
      entry.pin.scale.setScalar(active ? 1.35 : 1);
      entry.ring.scale.setScalar(active ? 1.06 : 1);
    }
  };

  // Rebuild the world scene and markers when structural data changes.
  useEffect(() => {
    const oldScene = sceneRef.current;
    if (oldScene) disposeObject(oldScene);
    const l = layoutRef.current;
    const low = false;
    const world = buildWorldScene(l, { low });
    worldRef.current = world;
    sceneRef.current = world.scene;
    const markers = new Map<string, MarkerEntry>();
    const pickables: THREE.Object3D[] = [];

    for (const p of l.pois) {
      const group = new THREE.Group();
      group.position.set(p.pos.x, 0, p.pos.z);
      const baseColor = p.color >>> 0;
      const ringMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.3, p.radius - 0.18), Math.max(0.5, p.radius), 56), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.09;
      ring.renderOrder = 5;
      group.add(ring);
      const innerMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const disk = new THREE.Mesh(new THREE.CircleGeometry(Math.max(0.2, p.radius - 0.2), 48), innerMat);
      disk.rotation.x = -Math.PI / 2;
      disk.position.y = 0.075;
      group.add(disk);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b3340, roughness: 0.8, metalness: 0.3 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 8), poleMat);
      pole.position.y = 1.7;
      group.add(pole);
      const pinMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: 0.75,
        roughness: 0.35,
        metalness: 0.4,
      });
      const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), pinMat);
      pin.position.y = 3.7;
      group.add(pin);
      const pickMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      });
      const pickMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.max(1.2, p.radius * 0.48), Math.max(1.2, p.radius * 0.48), 8, 10),
        pickMat,
      );
      pickMesh.position.y = 3.6;
      pickMesh.userData = { markerKind: 'poi', markerId: p.id };
      group.add(pickMesh);
      pickables.push(pickMesh);
      world.scene.add(group);
      markers.set(`poi:${p.id}`, { group, ringMat, pinMat, baseColor, ring, pin });
    }

    for (const it of l.interactables) {
      const wp = interactableWorldPos(l, it);
      const group = new THREE.Group();
      group.position.set(wp.x, 0, wp.z);
      const baseColor = 0xf0c66b;
      const ringMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rr = Math.max(0.75, it.radius * 0.55);
      const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.2, rr - 0.12), rr, 32), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.11;
      ring.renderOrder = 6;
      group.add(ring);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3a42, roughness: 0.8, metalness: 0.4 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.0, 6), poleMat);
      pole.position.y = 1.0;
      group.add(pole);
      const pinMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: 0.75,
        roughness: 0.3,
        metalness: 0.5,
      });
      const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.27, 0), pinMat);
      pin.position.y = 2.25;
      group.add(pin);
      const pickMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      });
      const pickMesh = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1.1, it.radius * 0.6), 8, 6), pickMat);
      pickMesh.position.y = 2.0;
      pickMesh.userData = { markerKind: 'interactable', markerId: it.id };
      group.add(pickMesh);
      pickables.push(pickMesh);
      world.scene.add(group);
      markers.set(`interactable:${it.id}`, { group, ringMat, pinMat, baseColor, ring, pin });
    }
    markersRef.current = markers;
    pickablesRef.current = pickables;
    applyHighlight();
    if (statusRef.current) {
      statusRef.current.textContent = '就绪 · 左键拖标记移动 · 左键拖动旋转视角 · 右键拖动平移 · 滚轮缩放';
    }
    return () => {
      /* disposal handled on next rebuild/unmount */
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structuralKey]);

  useEffect(() => {
    applyHighlight();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.kind, sel?.id, structuralKey]);

  const selectedPoi = sel?.kind === 'poi' ? layout.pois.find((p) => p.id === sel.id) ?? null : null;
  const selectedIt =
    sel?.kind === 'interactable' ? layout.interactables.find((i) => i.id === sel.id) ?? null : null;
  const selectedItWorld = selectedIt ? interactableWorldPos(layout, selectedIt) : null;

  const patchPoi = (id: string, label: string, fn: (p: any) => void): void => {
    update(label, (d) => {
      const p = d.layout.pois.find((x: any) => x.id === id);
      if (p) fn(p);
    });
  };
  const patchIt = (id: string, label: string, fn: (i: any) => void): void => {
    update(label, (d) => {
      const it = d.layout.interactables.find((x: any) => x.id === id);
      if (it) fn(it);
    });
  };

  const addPoi = (): void => {
    const n = layout.pois.length;
    const id = `poi_${Date.now().toString(36).slice(-4)}`;
    const poi = {
      id,
      name: '新地点',
      subtitle: 'New Location',
      kind: 'village' as PoiKind,
      pos: { x: -12 + (n % 4) * 6, z: 10 + (n % 3) * 5 },
      radius: 8,
      color: 0xd8a84a,
      description: '在编辑器中创建的新地点。',
    };
    update('添加 POI', (d) => {
      d.layout.pois.push(poi);
    });
    setSel({ kind: 'poi', id });
    setFocusTick((v) => v + 1);
  };

  const deletePoi = (id: string): void => {
    if (layout.pois.length <= 1) {
      useEditor.getState().setStatusNote('至少需要保留一个 POI。');
      return;
    }
    update('删除 POI', (d) => {
      d.layout.pois = d.layout.pois.filter((p: any) => p.id !== id);
      d.layout.interactables = d.layout.interactables.filter((i: any) => i.poiId !== id);
    });
  };

  const addInteractable = (): void => {
    const owner = selectedIt ? layout.pois.find((p) => p.id === selectedIt.poiId) : selectedPoi ?? layout.pois[0];
    if (!owner) return;
    const id = `${owner.id}.point_${Date.now().toString(36).slice(-4)}`;
    const it = {
      id,
      poiId: owner.id,
      kind: 'fire' as InteractableKind,
      label: '新交互点',
      prompt: '互动',
      offset: { x: 0, z: 0 },
      radius: 2.2,
    };
    update('添加交互点', (d) => {
      d.layout.interactables.push(it);
    });
    setSel({ kind: 'interactable', id });
    setFocusTick((v) => v + 1);
  };

  const deleteInteractable = (id: string): void => {
    update('删除交互点', (d) => {
      d.layout.interactables = d.layout.interactables.filter((i: any) => i.id !== id);
    });
  };

  const focusSelected = (): void => {
    const o = orbitRef.current;
    if (selectedPoi) {
      o.target.set(selectedPoi.pos.x, 0, selectedPoi.pos.z);
      o.dist = Math.max(24, Math.min(60, selectedPoi.radius * 4.2));
    } else if (selectedItWorld) {
      o.target.set(selectedItWorld.x, 0, selectedItWorld.z);
      o.dist = 30;
    }
    o.pitch = 0.78;
    setFocusTick((v) => v + 1);
  };

  return (
    <div className="workbench">
      <div className="col">
        <div className="col-head">
          <h3>World Layout</h3>
          <span className="sub">{layout.pois.length} POI · {layout.interactables.length} 交互点</span>
        </div>
        <div className="pad">
          <Section title="世界设置">
            <div className="grid2">
              <NumField
                label="世界半径"
                value={layout.radius}
                min={15}
                onChange={(v) => update('修改世界半径', (d) => (d.layout.radius = v))}
              />
              <TextField
                label="版本"
                value={String(layout.version)}
                onChange={() => {}}
                hint="固定 1"
              />
            </div>
            <div className="grid2">
              <NumField
                label="出生点 X"
                value={layout.playerStart.x}
                step={0.5}
                onChange={(v) => update('修改出生点', (d) => (d.layout.playerStart.x = v))}
              />
              <NumField
                label="出生点 Z"
                value={layout.playerStart.z}
                step={0.5}
                onChange={(v) => update('修改出生点', (d) => (d.layout.playerStart.z = v))}
              />
            </div>
          </Section>
          <Section
            title="地点 POI"
            extra={
              <button className="btn small" onClick={addPoi}>
                + 添加
              </button>
            }
          >
            {layout.pois.map((p) => (
              <button
                key={p.id}
                className={`list-item ${sel?.kind === 'poi' && sel.id === p.id ? 'active' : ''}`}
                onClick={() => setSel({ kind: 'poi', id: p.id })}
              >
                <span>
                  <span className="dot" style={{ background: hexOf(p.color), display: 'inline-block', marginRight: 6 }} />
                  {p.name}
                  <span className="sub">{p.kind} · {p.pos.x.toFixed(1)}, {p.pos.z.toFixed(1)}</span>
                </span>
                <span className="meta">r{p.radius}</span>
              </button>
            ))}
          </Section>
          <Section
            title="交互点 Interactables"
            extra={
              <button className="btn small" onClick={addInteractable}>
                + 添加
              </button>
            }
          >
            {layout.interactables.map((it) => (
              <button
                key={it.id}
                className={`list-item ${sel?.kind === 'interactable' && sel.id === it.id ? 'active' : ''}`}
                onClick={() => setSel({ kind: 'interactable', id: it.id })}
              >
                <span>
                  {it.label}
                  <span className="sub">{it.kind} · {it.poiId}</span>
                </span>
                <span className="meta">r{it.radius}</span>
              </button>
            ))}
          </Section>
          <div className="tiny">
            提示：修改会实时写入编辑器状态；点击顶栏「保存 / 试玩」才会写入浏览器覆盖并在游戏里生效。
          </div>
        </div>
      </div>

      <div className="col center" style={{ padding: 0, position: 'relative' }}>
        <div ref={containerRef} className="world-wrap">
          <div className="world-overlay">
            <b>{selectedPoi ? selectedPoi.name : selectedIt ? selectedIt.label : '世界视图'}</b>
            <div className="tiny">
              金色环 = 地点 POI（建筑与地面纹理随之生成）；金色菱形 = 交互点。拖拽标记即可改坐标，松开后重建场景。
            </div>
            <div className="legend">
              <span><i style={{ background: '#d6ab5b' }} />POI 范围</span>
              <span><i style={{ background: '#f0c66b' }} />交互点</span>
              <span><i style={{ background: '#5aa9ff' }} />当前选中</span>
            </div>
          </div>
          <div className="world-tools">
            <button className="btn small" onClick={focusSelected}>聚焦选中</button>
          </div>
          <div ref={statusRef} className="world-status">
            就绪 · 左键拖标记移动 · 左键拖动旋转视角 · 右键拖动平移 · 滚轮缩放
          </div>
        </div>
      </div>

      <div className="col right">
        <div className="col-head">
          <h3>Inspector</h3>
          <span className="sub">{selectedPoi ? 'POI' : selectedIt ? 'Interactable' : '—'}</span>
        </div>
        <div className="pad">
          {selectedPoi ? (
            <>
              <Section title="基本信息">
                <TextField label="ID（只读）" value={selectedPoi.id} onChange={() => {}} mono />
                <SelectField
                  label="类型 kind"
                  value={selectedPoi.kind}
                  options={POI_KINDS.map((k) => ({ value: k, label: POI_KIND_LABEL[k] }))}
                  onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 类型', (p) => (p.kind = v))}
                />
                <TextField
                  label="名称"
                  value={selectedPoi.name}
                  onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 名称', (p) => (p.name = v))}
                />
                <TextField
                  label="副标题"
                  value={selectedPoi.subtitle}
                  onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 副标题', (p) => (p.subtitle = v))}
                />
                <TextAreaField
                  label="描述（地图与驿站快行显示）"
                  value={selectedPoi.description}
                  rows={4}
                  onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 描述', (p) => (p.description = v))}
                />
              </Section>
              <Section title="空间参数">
                <div className="grid2">
                  <NumField
                    label="X"
                    value={selectedPoi.pos.x}
                    step={0.5}
                    onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 坐标', (p) => (p.pos.x = v))}
                  />
                  <NumField
                    label="Z"
                    value={selectedPoi.pos.z}
                    step={0.5}
                    onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 坐标', (p) => (p.pos.z = v))}
                  />
                </div>
                <div className="grid2">
                  <NumField
                    label="半径 radius"
                    value={selectedPoi.radius}
                    step={0.5}
                    min={1}
                    onChange={(v) => patchPoi(selectedPoi.id, '修改 POI 半径', (p) => (p.radius = v))}
                  />
                  <label className="field">
                    <span>颜色 color</span>
                    <input
                      type="color"
                      value={hexOf(selectedPoi.color)}
                      onChange={(e) =>
                        patchPoi(selectedPoi.id, '修改 POI 颜色', (p) => (p.color = parseInt(e.target.value.slice(1), 16)))
                      }
                    />
                  </label>
                </div>
                <div className="tiny">
                  当前位置：({selectedPoi.pos.x.toFixed(1)}, {selectedPoi.pos.z.toFixed(1)}) · 距原点{' '}
                  {Math.hypot(selectedPoi.pos.x, selectedPoi.pos.z).toFixed(1)} m
                </div>
              </Section>
              <div className="row">
                <button className="btn" onClick={focusSelected}>聚焦</button>
                <button className="btn danger" onClick={() => deletePoi(selectedPoi.id)}>删除 POI</button>
              </div>
            </>
          ) : selectedIt ? (
            <>
              <Section title="基本信息">
                <TextField label="ID（只读）" value={selectedIt.id} onChange={() => {}} mono />
                <SelectField
                  label="交互类型 kind"
                  value={selectedIt.kind}
                  options={IT_KINDS.map((k) => ({ value: k, label: IT_KIND_LABEL[k] }))}
                  onChange={(v) => patchIt(selectedIt.id, '修改交互类型', (i) => (i.kind = v))}
                />
                <SelectField
                  label="所属 POI"
                  value={selectedIt.poiId}
                  options={layout.pois.map((p) => ({ value: p.id, label: `${p.name} (${p.id})` }))}
                  onChange={(v) => patchIt(selectedIt.id, '修改所属 POI', (i) => (i.poiId = v))}
                />
                <TextField
                  label="标签 label"
                  value={selectedIt.label}
                  onChange={(v) => patchIt(selectedIt.id, '修改交互点标签', (i) => (i.label = v))}
                />
                <TextField
                  label="交互提示 prompt（HUD）"
                  value={selectedIt.prompt}
                  onChange={(v) => patchIt(selectedIt.id, '修改交互提示', (i) => (i.prompt = v))}
                />
              </Section>
              <Section title="相对位置与范围">
                <div className="grid2">
                  <NumField
                    label="偏移 X"
                    value={selectedIt.offset.x}
                    step={0.5}
                    onChange={(v) => patchIt(selectedIt.id, '修改交互点偏移', (i) => (i.offset.x = v))}
                  />
                  <NumField
                    label="偏移 Z"
                    value={selectedIt.offset.z}
                    step={0.5}
                    onChange={(v) => patchIt(selectedIt.id, '修改交互点偏移', (i) => (i.offset.z = v))}
                  />
                </div>
                <NumField
                  label="交互半径"
                  value={selectedIt.radius}
                  step={0.1}
                  min={0.5}
                  onChange={(v) => patchIt(selectedIt.id, '修改交互半径', (i) => (i.radius = v))}
                />
                {selectedItWorld ? (
                  <div className="tiny">
                    世界坐标：({selectedItWorld.x.toFixed(1)}, {selectedItWorld.z.toFixed(1)}) = POI 坐标 + 偏移
                  </div>
                ) : null}
              </Section>
              <div className="row">
                <button className="btn" onClick={focusSelected}>聚焦</button>
                <button className="btn danger" onClick={() => deleteInteractable(selectedIt.id)}>删除交互点</button>
              </div>
            </>
          ) : (
            <div className="empty">从左侧列表或 3D 视图中选择一个 POI / 交互点。</div>
          )}
          <div className="inspector-note">
            编辑器直接复用游戏的 buildWorldScene(layout)。地点会驱动程序化建筑、道路、植被与碰撞体；因此 PIE 试玩中移动后的建筑、交互点与地图卡片会与这里一致。
          </div>
        </div>
      </div>
    </div>
  );
}
