import type { AnyMaterial, FemmArc, FemmDocument, FemmNode, PhysicsType } from "./types";

export interface ArcCircle {
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  sweepRad: number;
}

/**
 * Matches FEMM's GetCircle convention: arc goes counter-clockwise from n0 to n1
 * by arcLength degrees (1..180).
 */
export function getArcCircle(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  arcLengthDeg: number
): ArcCircle | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-12 || Math.abs(arcLengthDeg) < 1e-6) return null;

  const sweepRad = (arcLengthDeg * Math.PI) / 180;
  const halfAngle = sweepRad / 2;
  const sinHalf = Math.sin(halfAngle);
  if (Math.abs(sinHalf) < 1e-12) return null;

  const r = chord / (2 * sinHalf);
  const mx = (p0.x + p1.x) * 0.5;
  const my = (p0.y + p1.y) * 0.5;

  // Unit perpendicular to the left of (p0 -> p1)
  const nx = -dy / chord;
  const ny = dx / chord;
  const d = r * Math.cos(halfAngle);

  const cx = mx + nx * d;
  const cy = my + ny * d;
  const startAngle = Math.atan2(p0.y - cy, p0.x - cx);
  const endAngle = startAngle + sweepRad;
  return { cx, cy, r: Math.abs(r), startAngle, endAngle, sweepRad };
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function getDocumentBounds(doc: FemmDocument): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const n of doc.nodes) include(n.x, n.y);
  for (const b of doc.blockLabels) include(b.x, b.y);
  for (const arc of doc.arcs) {
    const n0 = doc.nodes[arc.n0];
    const n1 = doc.nodes[arc.n1];
    if (!n0 || !n1) continue;
    const c = getArcCircle(n0, n1, arc.arcLength);
    if (!c) continue;
    const steps = 16;
    for (let k = 1; k < steps; k++) {
      const a = c.startAngle + (c.sweepRad * k) / steps;
      include(c.cx + c.r * Math.cos(a), c.cy + c.r * Math.sin(a));
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: -50, minY: -50, maxX: 50, maxY: 50 };
  }
  const dx = Math.max(1e-3, maxX - minX);
  const dy = Math.max(1e-3, maxY - minY);
  const pad = Math.max(dx, dy) * 0.1;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

export function distToSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return Math.hypot(px - x0, py - y0);
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

export function distToArc(
  px: number,
  py: number,
  p0: FemmNode,
  p1: FemmNode,
  arc: FemmArc
): number {
  const c = getArcCircle(p0, p1, arc.arcLength);
  if (!c) return distToSegment(px, py, p0.x, p0.y, p1.x, p1.y);
  let ang = Math.atan2(py - c.cy, px - c.cx) - c.startAngle;
  while (ang < 0) ang += Math.PI * 2;
  while (ang >= Math.PI * 2) ang -= Math.PI * 2;
  if (ang <= c.sweepRad) {
    return Math.abs(Math.hypot(px - c.cx, py - c.cy) - c.r);
  }
  return Math.min(Math.hypot(px - p0.x, py - p0.y), Math.hypot(px - p1.x, py - p1.y));
}

/**
 * Rotate all entities belonging to `group` by `angleDeg` around (cx, cy).
 * Also rotates magnet magnetization angles (magDir) for block labels in that group.
 */
export function rotateGroup(
  doc: FemmDocument,
  group: number,
  angleDeg: number,
  cx = 0,
  cy = 0
): FemmDocument {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotatePt = (x: number, y: number) => {
    const dx = x - cx;
    const dy = y - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  };

  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.inGroup !== group) return n;
      const p = rotatePt(n.x, n.y);
      return { ...n, x: p.x, y: p.y };
    }),
    blockLabels: doc.blockLabels.map((b) => {
      if (b.inGroup !== group) return b;
      const p = rotatePt(b.x, b.y);
      return {
        ...b,
        x: p.x,
        y: p.y,
        magDir: b.magDir + angleDeg,
      };
    }),
  };
}

export function translateSelection(
  doc: FemmDocument,
  selectedNodes: Set<number>,
  selectedLabels: Set<number>,
  dx: number,
  dy: number
): FemmDocument {
  return {
    ...doc,
    nodes: doc.nodes.map((n, i) =>
      selectedNodes.has(i) ? { ...n, x: n.x + dx, y: n.y + dy } : n
    ),
    blockLabels: doc.blockLabels.map((b, i) =>
      selectedLabels.has(i) ? { ...b, x: b.x + dx, y: b.y + dy } : b
    ),
  };
}

export function rotateSelection(
  doc: FemmDocument,
  selectedNodes: Set<number>,
  selectedLabels: Set<number>,
  angleDeg: number,
  cx = 0,
  cy = 0
): FemmDocument {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot = (x: number, y: number) => ({
    x: cx + (x - cx) * cos - (y - cy) * sin,
    y: cy + (x - cx) * sin + (y - cy) * cos,
  });
  return {
    ...doc,
    nodes: doc.nodes.map((n, i) => {
      if (!selectedNodes.has(i)) return n;
      const p = rot(n.x, n.y);
      return { ...n, x: p.x, y: p.y };
    }),
    blockLabels: doc.blockLabels.map((b, i) => {
      if (!selectedLabels.has(i)) return b;
      const p = rot(b.x, b.y);
      return { ...b, x: p.x, y: p.y, magDir: b.magDir + angleDeg };
    }),
  };
}

export function deleteSelectedGeometry(
  doc: FemmDocument,
  selNodes: Set<number>,
  selSegments: Set<number>,
  selArcs: Set<number>,
  selLabels: Set<number>
): FemmDocument {
  const nodeMap = new Map<number, number>();
  const newNodes: FemmNode[] = [];
  doc.nodes.forEach((n, idx) => {
    if (!selNodes.has(idx)) {
      nodeMap.set(idx, newNodes.length);
      newNodes.push(n);
    }
  });

  const newSegments = doc.segments
    .filter((s, idx) => !selSegments.has(idx) && nodeMap.has(s.n0) && nodeMap.has(s.n1))
    .map((s) => ({ ...s, n0: nodeMap.get(s.n0)!, n1: nodeMap.get(s.n1)! }));

  const newArcs = doc.arcs
    .filter((a, idx) => !selArcs.has(idx) && nodeMap.has(a.n0) && nodeMap.has(a.n1))
    .map((a) => ({ ...a, n0: nodeMap.get(a.n0)!, n1: nodeMap.get(a.n1)! }));

  const newLabels = doc.blockLabels.filter((_, idx) => !selLabels.has(idx));

  return {
    ...doc,
    nodes: newNodes,
    segments: newSegments,
    arcs: newArcs,
    blockLabels: newLabels,
  };
}

export interface OpenBoundaryGeometryOpts {
  radius: number;
  cx: number;
  cy: number;
  useAuto: boolean;
}

/**
 * Mirrors FEMM 5.0's `resolve_defaults` in `femm_makeabc.cpp` so callers know
 * the exact inner boundary circle `(cx, cy, radius)` generated by `makeABC`.
 */
export function resolveOpenBoundaryCircle(
  doc: Pick<FemmDocument, "problemType" | "nodes">,
  opts: OpenBoundaryGeometryOpts
): { cx: number; cy: number; radius: number } {
  let x0 = 0;
  let x1 = 0;
  let y0 = 0;
  let y1 = 0;
  if (doc.nodes.length > 0) {
    x0 = x1 = doc.nodes[0].x;
    y0 = y1 = doc.nodes[0].y;
    for (const nd of doc.nodes) {
      if (nd.x < x0) x0 = nd.x;
      if (nd.x > x1) x1 = nd.x;
      if (nd.y < y0) y0 = nd.y;
      if (nd.y > y1) y1 = nd.y;
    }
  }

  const planar = doc.problemType === 0;
  if (planar) {
    const cx = opts.useAuto ? (x0 + x1) / 2 : opts.cx;
    const cy = opts.useAuto ? (y0 + y1) / 2 : opts.cy;
    const radius =
      !opts.useAuto && opts.radius > 0
        ? opts.radius
        : 0.75 * Math.hypot(x1 - x0, y1 - y0);
    return { cx, cy, radius };
  }

  // Axisymmetric: center always on r = 0
  const cx = 0;
  if (!opts.useAuto) {
    const cy = opts.cy;
    const radius =
      opts.radius > 0 ? opts.radius : 0.75 * Math.hypot(x1 - x0, y1 - y0);
    return { cx, cy, radius };
  }
  const cy = (y0 + y1) / 2;
  const radius = 1.5 * Math.hypot(x1, (y1 - y0) / 2);
  return { cx, cy, radius };
}

export function createDefaultAirMaterial(
  physics: PhysicsType,
  name = "Air"
): AnyMaterial {
  if (physics === 0) {
    return {
      name,
      muX: 1,
      muY: 1,
      hc: 0,
      jRe: 0,
      jIm: 0,
      sigma: 0,
      lamD: 0,
      phiH: 0,
      phiHx: 0,
      phiHy: 0,
      lamType: 0,
      lamFill: 1,
      nStrands: 0,
      wireD: 0,
      bhCurve: [],
    };
  }
  if (physics === 1) {
    return { name, ex: 1, ey: 1, qv: 0 };
  }
  if (physics === 2) {
    return { name, kx: 0.026, ky: 0.026, kt: 0, qv: 0, tkCurve: [] };
  }
  return { name, ox: 0, oy: 0, ex: 1, ey: 1, ltx: 0, lty: 0 };
}

/**
 * Places a background block label (default "Air") in the interior annular gap
 * between the original model geometry and the inner `makeABC` boundary circle,
 * unless a block label already exists in that gap.
 */
export function addOpenBoundaryBackgroundLabel(
  originalDoc: FemmDocument,
  abcDoc: FemmDocument,
  opts: OpenBoundaryGeometryOpts & { backgroundMaterial?: string }
): { doc: FemmDocument; added: boolean; material: string } {
  const material = (opts.backgroundMaterial || "Air").trim() || "Air";
  const { cx, cy, radius } = resolveOpenBoundaryCircle(originalDoc, opts);
  if (!Number.isFinite(radius) || radius <= 1e-9) {
    return { doc: abcDoc, added: false, material };
  }

  // Max radial extent of original geometry (nodes + sampled arc points) around (cx, cy)
  let maxDist = 0;
  const consider = (x: number, y: number) => {
    const d = Math.hypot(x - cx, y - cy);
    if (d > maxDist) maxDist = d;
  };
  for (const nd of originalDoc.nodes) consider(nd.x, nd.y);
  for (const arc of originalDoc.arcs) {
    const n0 = originalDoc.nodes[arc.n0];
    const n1 = originalDoc.nodes[arc.n1];
    if (!n0 || !n1) continue;
    const c = getArcCircle(n0, n1, arc.arcLength);
    if (!c) continue;
    const steps = 16;
    for (let k = 1; k < steps; k++) {
      const a = c.startAngle + (c.sweepRad * k) / steps;
      consider(c.cx + c.r * Math.cos(a), c.cy + c.r * Math.sin(a));
    }
  }

  // Avoid placing a duplicate label if the user already labeled the open space
  // outside their geometry and inside the new inner IABC circle.
  const tol = radius * 1e-4;
  const hasExistingGapLabel = originalDoc.blockLabels.some((lbl) => {
    if (originalDoc.problemType === 1 && lbl.x <= 0) return false;
    const d = Math.hypot(lbl.x - cx, lbl.y - cy);
    return d > maxDist + tol && d < radius - tol;
  });
  if (hasExistingGapLabel) {
    return { doc: abcDoc, added: false, material };
  }

  const rLabel = maxDist < radius * 0.98 ? (maxDist + radius) / 2 : radius * 0.95;
  const labelX = cx + rLabel;
  const labelY = cy;

  const hasMaterial = abcDoc.materials.some((m) => m.name === material);
  const materials = hasMaterial
    ? abcDoc.materials
    : [...abcDoc.materials, createDefaultAirMaterial(abcDoc.physics, material)];

  const blockLabels = [
    ...abcDoc.blockLabels,
    {
      x: labelX,
      y: labelY,
      blockType: material,
      maxArea: 0,
      inCircuit: "<None>",
      magDir: 0,
      magDirFctn: "",
      inGroup: 0,
      turns: 1,
      isExternal: false,
      isDefault: false,
    },
  ];

  return {
    doc: { ...abcDoc, materials, blockLabels },
    added: true,
    material,
  };
}

