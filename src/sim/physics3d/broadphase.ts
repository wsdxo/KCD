import type { Aabb } from '../../core/vec3.ts';

interface TreeNode {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  parent: number;
  left: number;
  right: number;
  height: number;
  proxyId: number;
}

const NULL_NODE = -1;

function nodeAabb(n: TreeNode): Aabb {
  return {
    min: { x: n.minX, y: n.minY, z: n.minZ },
    max: { x: n.maxX, y: n.maxY, z: n.maxZ },
  };
}

function setBounds(n: TreeNode, b: Aabb): void {
  n.minX = b.min.x;
  n.minY = b.min.y;
  n.minZ = b.min.z;
  n.maxX = b.max.x;
  n.maxY = b.max.y;
  n.maxZ = b.max.z;
}

function perimeter(n: TreeNode): number {
  return 2 * (n.maxX - n.minX + (n.maxY - n.minY) + (n.maxZ - n.minZ));
}

function containsNode(n: TreeNode, b: Aabb): boolean {
  return (
    n.minX <= b.min.x &&
    n.minY <= b.min.y &&
    n.minZ <= b.min.z &&
    n.maxX >= b.max.x &&
    n.maxY >= b.max.y &&
    n.maxZ >= b.max.z
  );
}

/**
 * Incremental dynamic AABB tree (Box2D-style insertion, refit and AVL-like rotations).
 * Deterministic: node allocation order and query traversal order depend only on call order.
 */
export class DynamicAabbTree {
  private readonly nodes: TreeNode[] = [];
  private readonly freeList: number[] = [];
  private readonly proxyLeaf: number[] = [];
  private readonly stack: number[] = [];
  private root = NULL_NODE;
  private nodeCount = 0;
  private proxyCount = 0;

  constructor(maxProxies = 256) {
    this.proxyLeaf = new Array<number>(maxProxies).fill(NULL_NODE);
    this.stack = new Array<number>(Math.max(64, maxProxies * 2)).fill(NULL_NODE);
    this.nodes.push(this.blankNode());
    this.freeNode(0);
  }

  get count(): number {
    return this.proxyCount;
  }

  get height(): number {
    return this.root === NULL_NODE ? 0 : this.nodes[this.root]!.height;
  }

  createProxy(bounds: Aabb, proxyId: number): number {
    if (proxyId < 0 || proxyId >= this.proxyLeaf.length) {
      throw new Error(`Broadphase proxy id out of range: ${proxyId}`);
    }
    if (this.proxyLeaf[proxyId] !== NULL_NODE) {
      throw new Error(`Broadphase proxy already exists: ${proxyId}`);
    }
    const leaf = this.allocateNode();
    const n = this.nodes[leaf]!;
    setBounds(n, bounds);
    n.parent = NULL_NODE;
    n.left = NULL_NODE;
    n.right = NULL_NODE;
    n.height = 0;
    n.proxyId = proxyId;
    this.insertLeaf(leaf);
    this.proxyLeaf[proxyId] = leaf;
    this.proxyCount += 1;
    return proxyId;
  }

  destroyProxy(proxyId: number): void {
    const leaf = this.leafOf(proxyId);
    if (leaf === NULL_NODE) return;
    this.removeLeaf(leaf);
    this.freeNode(leaf);
    this.proxyLeaf[proxyId] = NULL_NODE;
    this.proxyCount -= 1;
  }

  moveProxy(proxyId: number, bounds: Aabb, displacement = { x: 0, y: 0, z: 0 }, margin = 0.1): boolean {
    const leaf = this.leafOf(proxyId);
    if (leaf === NULL_NODE) return false;
    const n = this.nodes[leaf]!;
    if (containsNode(n, bounds)) return false;
    const dx = displacement.x < 0 ? displacement.x : 0;
    const dy = displacement.y < 0 ? displacement.y : 0;
    const dz = displacement.z < 0 ? displacement.z : 0;
    const ex = displacement.x > 0 ? displacement.x : 0;
    const ey = displacement.y > 0 ? displacement.y : 0;
    const ez = displacement.z > 0 ? displacement.z : 0;
    this.removeLeaf(leaf);
    setBounds(n, {
      min: { x: bounds.min.x - margin + dx, y: bounds.min.y - margin + dy, z: bounds.min.z - margin + dz },
      max: { x: bounds.max.x + margin + ex, y: bounds.max.y + margin + ey, z: bounds.max.z + margin + ez },
    });
    n.parent = NULL_NODE;
    n.left = NULL_NODE;
    n.right = NULL_NODE;
    n.height = 0;
    this.insertLeaf(leaf);
    return true;
  }

  getFatAabb(proxyId: number): Aabb | null {
    const leaf = this.leafOf(proxyId);
    return leaf === NULL_NODE ? null : nodeAabb(this.nodes[leaf]!);
  }

  query(bounds: Aabb, visitor: (proxyId: number) => void): void {
    if (this.root === NULL_NODE) return;
    let count = 0;
    this.stack[count++] = this.root;
    while (count > 0) {
      const index = this.stack[--count]!;
      const n = this.nodes[index]!;
      if (
        n.maxX < bounds.min.x ||
        n.minX > bounds.max.x ||
        n.maxY < bounds.min.y ||
        n.minY > bounds.max.y ||
        n.maxZ < bounds.min.z ||
        n.minZ > bounds.max.z
      ) {
        continue;
      }
      if (n.left === NULL_NODE) {
        visitor(n.proxyId);
      } else {
        if (count + 2 > this.stack.length) this.stack.length = count + 16;
        this.stack[count++] = n.left;
        this.stack[count++] = n.right;
      }
    }
  }

  /** Returns the root bounds, or null when empty; useful for diagnostics/tests. */
  getRootBounds(): Aabb | null {
    return this.root === NULL_NODE ? null : nodeAabb(this.nodes[this.root]!);
  }

  private leafOf(proxyId: number): number {
    if (proxyId < 0 || proxyId >= this.proxyLeaf.length) return NULL_NODE;
    return this.proxyLeaf[proxyId]!;
  }

  private blankNode(): TreeNode {
    return {
      minX: 0,
      minY: 0,
      minZ: 0,
      maxX: 0,
      maxY: 0,
      maxZ: 0,
      parent: NULL_NODE,
      left: NULL_NODE,
      right: NULL_NODE,
      height: 0,
      proxyId: -1,
    };
  }

  private allocateNode(): number {
    if (this.freeList.length > 0) return this.freeList.pop()!;
    const index = this.nodes.length;
    this.nodes.push(this.blankNode());
    return index;
  }

  private freeNode(index: number): void {
    const n = this.nodes[index]!;
    n.parent = NULL_NODE;
    n.left = NULL_NODE;
    n.right = NULL_NODE;
    n.height = 0;
    n.proxyId = -1;
    this.freeList.push(index);
  }

  private isLeaf(index: number): boolean {
    return this.nodes[index]!.left === NULL_NODE;
  }

  private replaceChild(parent: number, oldChild: number, newChild: number): void {
    if (parent === NULL_NODE) {
      this.root = newChild;
      return;
    }
    const p = this.nodes[parent]!;
    if (p.left === oldChild) p.left = newChild;
    else p.right = newChild;
  }

  private updateNode(index: number): void {
    const n = this.nodes[index]!;
    if (n.left === NULL_NODE) {
      n.height = 0;
      return;
    }
    const l = this.nodes[n.left]!;
    const r = this.nodes[n.right]!;
    n.minX = Math.min(l.minX, r.minX);
    n.minY = Math.min(l.minY, r.minY);
    n.minZ = Math.min(l.minZ, r.minZ);
    n.maxX = Math.max(l.maxX, r.maxX);
    n.maxY = Math.max(l.maxY, r.maxY);
    n.maxZ = Math.max(l.maxZ, r.maxZ);
    n.height = 1 + Math.max(l.height, r.height);
  }

  private balance(iA: number): number {
    if (this.isLeaf(iA) || this.nodes[iA]!.height < 2) return iA;
    const A = this.nodes[iA]!;
    const iB = A.left;
    const iC = A.right;
    const B = this.nodes[iB]!;
    const C = this.nodes[iC]!;
    const bal = C.height - B.height;
    if (bal > 1) {
      const iF = C.right;
      const iG = C.left;
      const F = this.nodes[iF]!;
      const G = this.nodes[iG]!;
      C.left = iA;
      C.parent = A.parent;
      A.parent = iC;
      C.right = iF;
      F.parent = iC;
      A.right = iG;
      G.parent = iA;
      this.replaceChild(C.parent, iA, iC);
      this.updateNode(iA);
      this.updateNode(iC);
      return iC;
    }
    if (bal < -1) {
      const iD = B.left;
      const iE = B.right;
      const D = this.nodes[iD]!;
      const E = this.nodes[iE]!;
      B.right = iA;
      B.parent = A.parent;
      A.parent = iB;
      B.left = iD;
      D.parent = iB;
      A.left = iE;
      E.parent = iA;
      this.replaceChild(B.parent, iA, iB);
      this.updateNode(iA);
      this.updateNode(iB);
      return iB;
    }
    return iA;
  }

  private insertLeaf(leaf: number): void {
    if (this.root === NULL_NODE) {
      this.root = leaf;
      this.nodes[leaf]!.parent = NULL_NODE;
      return;
    }
    let index = this.root;
    while (!this.isLeaf(index)) {
      const n = this.nodes[index]!;
      const left = n.left;
      const right = n.right;
      const area = perimeter(n);
      const combined = perimeter(this.unionNodeNode(index, leaf));
      const cost = 2 * combined;
      const inheritance = 2 * (combined - area);
      const costLeft = this.descentCost(left, leaf) + inheritance;
      const costRight = this.descentCost(right, leaf) + inheritance;
      if (cost < costLeft && cost < costRight) break;
      index = costLeft < costRight ? left : right;
    }
    const sibling = index;
    const oldParent = this.nodes[sibling]!.parent;
    const parent = this.allocateNode();
    const p = this.nodes[parent]!;
    const s = this.nodes[sibling]!;
    const l = this.nodes[leaf]!;
    p.parent = oldParent;
    p.left = sibling;
    p.right = leaf;
    p.height = s.height + 1;
    p.proxyId = -1;
    this.copyUnionBounds(p, s, l);
    s.parent = parent;
    l.parent = parent;
    if (oldParent === NULL_NODE) {
      this.root = parent;
    } else {
      this.replaceChild(oldParent, sibling, parent);
    }
    let walk = this.nodes[leaf]!.parent;
    while (walk !== NULL_NODE) {
      const balanced = this.balance(walk);
      this.updateNode(balanced);
      walk = this.nodes[balanced]!.parent;
    }
  }

  private removeLeaf(leaf: number): void {
    if (leaf === this.root) {
      this.root = NULL_NODE;
      return;
    }
    const n = this.nodes[leaf]!;
    const parent = n.parent;
    const p = this.nodes[parent]!;
    const grand = p.parent;
    const sibling = p.left === leaf ? p.right : p.left;
    if (grand !== NULL_NODE) {
      this.replaceChild(grand, parent, sibling);
      this.nodes[sibling]!.parent = grand;
      this.freeNode(parent);
      let walk = grand;
      while (walk !== NULL_NODE) {
        const balanced = this.balance(walk);
        this.updateNode(balanced);
        walk = this.nodes[balanced]!.parent;
      }
    } else {
      this.root = sibling;
      this.nodes[sibling]!.parent = NULL_NODE;
      this.freeNode(parent);
    }
    n.parent = NULL_NODE;
  }

  private unionNodeNode(a: number, b: number): TreeNode {
    const na = this.nodes[a]!;
    const nb = this.nodes[b]!;
    return {
      minX: Math.min(na.minX, nb.minX),
      minY: Math.min(na.minY, nb.minY),
      minZ: Math.min(na.minZ, nb.minZ),
      maxX: Math.max(na.maxX, nb.maxX),
      maxY: Math.max(na.maxY, nb.maxY),
      maxZ: Math.max(na.maxZ, nb.maxZ),
      parent: NULL_NODE,
      left: NULL_NODE,
      right: NULL_NODE,
      height: 0,
      proxyId: -1,
    };
  }

  private descentCost(child: number, leaf: number): number {
    const c = this.nodes[child]!;
    const l = this.nodes[leaf]!;
    const merged = {
      minX: Math.min(c.minX, l.minX),
      minY: Math.min(c.minY, l.minY),
      minZ: Math.min(c.minZ, l.minZ),
      maxX: Math.max(c.maxX, l.maxX),
      maxY: Math.max(c.maxY, l.maxY),
      maxZ: Math.max(c.maxZ, l.maxZ),
      parent: NULL_NODE,
      left: NULL_NODE,
      right: NULL_NODE,
      height: 0,
      proxyId: -1,
    };
    const combined = perimeter(merged);
    return this.isLeaf(child) ? combined : combined - perimeter(c);
  }

  private copyUnionBounds(target: TreeNode, a: TreeNode, b: TreeNode): void {
    target.minX = Math.min(a.minX, b.minX);
    target.minY = Math.min(a.minY, b.minY);
    target.minZ = Math.min(a.minZ, b.minZ);
    target.maxX = Math.max(a.maxX, b.maxX);
    target.maxY = Math.max(a.maxY, b.maxY);
    target.maxZ = Math.max(a.maxZ, b.maxZ);
  }
}
