import type { Vec3 } from '../../core/vec3.ts';
import {
  addScaledVec3,
  addVec3,
  crossVec3,
  dotVec3,
  lengthSqVec3,
  negateVec3,
  normalizeVec3,
  scaleVec3,
  subVec3,
} from '../../core/vec3.ts';
import type { Quat } from '../../core/quat.ts';
import { quatConjugate, quatRotateVec3 } from '../../core/quat.ts';
import type { ShapeDesc } from './types.ts';

export interface SupportShape {
  shape: ShapeDesc;
  position: Vec3;
  rotation: Quat;
}

export interface GjkContact {
  /** Unit normal from A to B. */
  normal: Vec3;
  depth: number;
  point: Vec3;
}

/** Support mapping used by GJK/EPA (returns the farthest point along dir). */
export function supportShape(s: SupportShape, dir: Vec3): Vec3 {
  const shape = s.shape;
  if (shape.kind === 'sphere') {
    const n = normalizeVec3(dir, { x: 0, y: 1, z: 0 });
    return addScaledVec3(s.position, n, shape.radius);
  }
  if (shape.kind === 'box') {
    const inv = quatConjugate(s.rotation);
    const localDir = quatRotateVec3(inv, dir);
    const local = {
      x: localDir.x >= 0 ? shape.halfExtents.x : -shape.halfExtents.x,
      y: localDir.y >= 0 ? shape.halfExtents.y : -shape.halfExtents.y,
      z: localDir.z >= 0 ? shape.halfExtents.z : -shape.halfExtents.z,
    };
    return addVec3(s.position, quatRotateVec3(s.rotation, local));
  }
  if (shape.kind === 'capsule') {
    const axis = quatRotateVec3(s.rotation, { x: 0, y: 1, z: 0 });
    const sign = dotVec3(axis, dir) >= 0 ? 1 : -1;
    const n = normalizeVec3(dir, { x: 0, y: 1, z: 0 });
    let p = addScaledVec3(s.position, axis, sign * shape.halfHeight);
    p = addScaledVec3(p, n, shape.radius);
    return p;
  }
  if (shape.kind === 'convexHull') {
    let best = s.position;
    let bestDot = -Infinity;
    for (const local of shape.points) {
      const p = addVec3(s.position, quatRotateVec3(s.rotation, local));
      const d = dotVec3(p, dir);
      if (d > bestDot) {
        bestDot = d;
        best = p;
      }
    }
    return best;
  }
  return s.position;
}

function minkowskiSupport(a: SupportShape, b: SupportShape, dir: Vec3): Vec3 {
  return subVec3(supportShape(a, dir), supportShape(b, negateVec3(dir)));
}

function closestSegmentOrigin(a: Vec3, b: Vec3): { point: Vec3; t: number } {
  const ab = subVec3(b, a);
  const lenSq = lengthSqVec3(ab);
  const t = lenSq > 1e-18 ? Math.max(0, Math.min(1, -dotVec3(a, ab) / lenSq)) : 0;
  return { point: addScaledVec3(a, ab, t), t };
}

function closestTriangleOrigin(a: Vec3, b: Vec3, c: Vec3): { point: Vec3; edge: [Vec3, Vec3] | null } {
  const ab = subVec3(b, a);
  const ac = subVec3(c, a);
  const n = crossVec3(ab, ac);
  const nLenSq = lengthSqVec3(n);
  if (nLenSq > 1e-18) {
    const nn = scaleVec3(n, 1 / Math.sqrt(nLenSq));
    const p = addScaledVec3(a, nn, -dotVec3(a, nn));
    const v0 = subVec3(b, a);
    const v1 = subVec3(c, a);
    const v2 = subVec3(p, a);
    const d00 = dotVec3(v0, v0);
    const d01 = dotVec3(v0, v1);
    const d11 = dotVec3(v1, v1);
    const d20 = dotVec3(v2, v0);
    const d21 = dotVec3(v2, v1);
    const denom = d00 * d11 - d01 * d01;
    if (denom > 1e-18) {
      const v = (d11 * d20 - d01 * d21) / denom;
      const w = (d00 * d21 - d01 * d20) / denom;
      if (v >= -1e-7 && w >= -1e-7 && v + w <= 1 + 1e-7) {
        return { point: p, edge: null };
      }
    }
  }
  const edges: Array<[Vec3, Vec3]> = [
    [a, b],
    [b, c],
    [c, a],
  ];
  let bestPoint = a;
  let bestDist = Infinity;
  let bestEdge: [Vec3, Vec3] = [a, b];
  for (const [u, v] of edges) {
    const c0 = closestSegmentOrigin(u, v);
    const d = lengthSqVec3(c0.point);
    if (d < bestDist) {
      bestDist = d;
      bestPoint = c0.point;
      bestEdge = [u, v];
    }
  }
  return { point: bestPoint, edge: bestEdge };
}

function updateSimplex(simplex: Vec3[], d: { v: Vec3 }): boolean {
  if (simplex.length === 2) {
    const a = simplex[1]!;
    const b = simplex[0]!;
    const c = closestSegmentOrigin(a, b);
    if (c.t <= 1e-9) {
      simplex.length = 0;
      simplex.push(a);
      d.v = negateVec3(a);
    } else if (c.t >= 1 - 1e-9) {
      simplex.length = 0;
      simplex.push(b);
      d.v = negateVec3(b);
    } else if (lengthSqVec3(c.point) < 1e-14) {
      const ab = subVec3(b, a);
      let perp = crossVec3(ab, { x: 1, y: 0, z: 0 });
      if (lengthSqVec3(perp) < 1e-12) perp = crossVec3(ab, { x: 0, y: 1, z: 0 });
      d.v = normalizeVec3(perp, { x: 0, y: 1, z: 0 });
    } else {
      d.v = negateVec3(c.point);
    }
    return false;
  }
  if (simplex.length === 3) {
    const c = simplex[0]!;
    const b = simplex[1]!;
    const a = simplex[2]!;
    const closest = closestTriangleOrigin(a, b, c);
    if (closest.edge) {
      simplex.length = 0;
      simplex.push(closest.edge[0], closest.edge[1]);
      if (lengthSqVec3(closest.point) < 1e-14) {
        d.v = normalizeVec3(crossVec3(subVec3(b, a), subVec3(c, a)), { x: 0, y: 1, z: 0 });
      } else {
        d.v = negateVec3(closest.point);
      }
    } else {
      simplex.length = 0;
      simplex.push(c, b, a);
      if (lengthSqVec3(closest.point) < 1e-14) {
        d.v = normalizeVec3(crossVec3(subVec3(b, a), subVec3(c, a)), { x: 0, y: 0, z: 1 });
      } else {
        d.v = negateVec3(closest.point);
      }
    }
    return false;
  }
  const D = simplex[0]!;
  const C = simplex[1]!;
  const B = simplex[2]!;
  const A = simplex[3]!;
  const faces: Array<[Vec3, Vec3, Vec3, Vec3]> = [
    [A, B, C, D],
    [A, C, D, B],
    [A, D, B, C],
  ];
  for (const [p1, p2, p3, opp] of faces) {
    let n = crossVec3(subVec3(p2, p1), subVec3(p3, p1));
    if (dotVec3(n, subVec3(opp, p1)) > 0) n = negateVec3(n);
    if (dotVec3(n, negateVec3(A)) > 0) {
      simplex.length = 0;
      simplex.push(p1, p2, p3);
      updateSimplex(simplex, d);
      return false;
    }
  }
  return true;
}

function gjkTetra(a: SupportShape, b: SupportShape): Vec3[] | null {
  let d = subVec3(a.position, b.position);
  if (lengthSqVec3(d) < 1e-12) d = { x: 1, y: 0, z: 0 };
  const simplex: Vec3[] = [minkowskiSupport(a, b, d)];
  const dir = { v: negateVec3(simplex[0]!) };
  for (let iter = 0; iter < 32; iter++) {
    if (lengthSqVec3(dir.v) < 1e-16) return null;
    const s = minkowskiSupport(a, b, dir.v);
    if (dotVec3(s, dir.v) < -1e-9) return null;
    if (simplex.some((p) => lengthSqVec3(subVec3(p, s)) < 1e-14)) return null;
    simplex.push(s);
    if (updateSimplex(simplex, dir)) return simplex.slice(0, 4);
    if (simplex.length > 4) simplex.length = 4;
  }
  return null;
}

interface EpaFace {
  a: number;
  b: number;
  c: number;
  n: Vec3;
  d: number;
}

function makeFace(verts: Vec3[], a: number, b: number, c: number): EpaFace | null {
  let n = crossVec3(subVec3(verts[b]!, verts[a]!), subVec3(verts[c]!, verts[a]!));
  const len = Math.sqrt(lengthSqVec3(n));
  if (len < 1e-9) return null;
  n = scaleVec3(n, 1 / len);
  let d = dotVec3(n, verts[a]!);
  if (d < 0) {
    const tmp = b;
    b = c;
    c = tmp;
    n = negateVec3(n);
    d = -d;
  }
  return { a, b, c, n, d };
}

/** Generic convex vs convex fallback using GJK + EPA (single-point manifold). */
export function collideConvex(a: SupportShape, b: SupportShape): GjkContact | null {
  const tetra = gjkTetra(a, b);
  if (!tetra || tetra.length < 4) return null;
  const verts = tetra.slice();
  let faces: EpaFace[] = [];
  const add = (i: number, j: number, k: number) => {
    const f = makeFace(verts, i, j, k);
    if (f) faces.push(f);
  };
  add(0, 1, 2);
  add(0, 3, 1);
  add(0, 2, 3);
  add(1, 3, 2);
  if (faces.length < 4) return null;
  let best: EpaFace = faces[0]!;
  for (let iter = 0; iter < 32; iter++) {
    best = faces[0]!;
    for (const f of faces) if (f.d < best.d) best = f;
    const s = minkowskiSupport(a, b, best.n);
    const dist = dotVec3(s, best.n);
    if (dist - best.d < 1e-4) {
      const n = best.n;
      const depth = Math.max(0, best.d);
      const pa = supportShape(a, n);
      const pb = supportShape(b, negateVec3(n));
      return { normal: n, depth, point: scaleVec3(addVec3(pa, pb), 0.5) };
    }
    const newIndex = verts.length;
    verts.push(s);
    const visible: EpaFace[] = [];
    const kept: EpaFace[] = [];
    for (const f of faces) {
      if (dotVec3(f.n, subVec3(s, verts[f.a]!)) > 1e-6) visible.push(f);
      else kept.push(f);
    }
    if (visible.length === 0) break;
    const edgeCount = new Map<string, [number, number]>();
    for (const f of visible) {
      for (const [u, v] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]] as Array<[number, number]>) {
        const key = u < v ? `${u}:${v}` : `${v}:${u}`;
        const existing = edgeCount.get(key);
        if (existing) edgeCount.delete(key);
        else edgeCount.set(key, [u, v]);
      }
    }
    for (const [u, v] of edgeCount.values()) {
      const f = makeFace(verts, u, v, newIndex);
      if (f) kept.push(f);
    }
    faces = kept;
    if (faces.length === 0) break;
  }
  const n = best.n;
  return {
    normal: n,
    depth: Math.max(0, best.d),
    point: scaleVec3(addVec3(supportShape(a, n), supportShape(b, negateVec3(n))), 0.5),
  };
}
