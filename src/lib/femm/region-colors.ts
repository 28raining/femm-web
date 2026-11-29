import type { FemmDocument } from "./types";

export interface RegionColorInfo {
  key: string;
  hex: string;
  rgba: [number, number, number, number];
  isHole: boolean;
}

const CIRCUIT_PALETTE: Array<{ hex: string; rgb: [number, number, number] }> = [
  { hex: "#f59e0b", rgb: [0.96, 0.62, 0.04] }, // Amber (Phase A / Circuit 1)
  { hex: "#10b981", rgb: [0.06, 0.73, 0.51] }, // Emerald (Phase B / Circuit 2)
  { hex: "#06b6d4", rgb: [0.02, 0.71, 0.83] }, // Cyan (Phase C / Circuit 3)
  { hex: "#f43f5e", rgb: [0.96, 0.25, 0.37] }, // Rose
  { hex: "#eab308", rgb: [0.92, 0.70, 0.03] }, // Yellow
  { hex: "#ec4899", rgb: [0.93, 0.28, 0.60] }, // Pink
  { hex: "#14b8a6", rgb: [0.08, 0.72, 0.65] }, // Teal
  { hex: "#fb923c", rgb: [0.98, 0.57, 0.24] }, // Orange
];

const EXTRA_MAT_PALETTE: Array<{ hex: string; rgb: [number, number, number] }> = [
  { hex: "#2dd4bf", rgb: [0.18, 0.83, 0.75] }, // Teal
  { hex: "#818cf8", rgb: [0.51, 0.55, 0.97] }, // Indigo
  { hex: "#fb7185", rgb: [0.98, 0.44, 0.52] }, // Coral
  { hex: "#a3e635", rgb: [0.64, 0.90, 0.21] }, // Lime
  { hex: "#38bdf8", rgb: [0.22, 0.74, 0.97] }, // Sky
  { hex: "#e879f9", rgb: [0.91, 0.47, 0.98] }, // Fuchsia
];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getRegionColor(
  doc: FemmDocument,
  blockType: string,
  inCircuit?: string
): RegionColorInfo {
  const isHole = !blockType || blockType === "<No Mesh>" || blockType === "<None>";
  if (isHole) {
    return {
      key: blockType || "<No Mesh>",
      hex: "#64748b",
      rgba: [0, 0, 0, 0],
      isHole: true,
    };
  }

  const hasCircuit = Boolean(inCircuit && inCircuit !== "<None>");
  if (hasCircuit && inCircuit) {
    const circIdx = doc.circuits.findIndex((c) => c.name === inCircuit);
    const paletteIdx =
      circIdx >= 0 ? circIdx % CIRCUIT_PALETTE.length : hashString(inCircuit) % CIRCUIT_PALETTE.length;
    const c = CIRCUIT_PALETTE[paletteIdx];
    return {
      key: `${blockType} [${inCircuit}]`,
      hex: c.hex,
      rgba: [c.rgb[0], c.rgb[1], c.rgb[2], 0.62],
      isHole: false,
    };
  }

  const low = blockType.toLowerCase();
  if (
    low.includes("magnet") ||
    low.includes("ndfeb") ||
    low.includes("ferrite") ||
    low.includes("smco") ||
    low.includes("alnico")
  ) {
    return {
      key: blockType,
      hex: "#a855f7",
      rgba: [0.66, 0.33, 0.97, 0.56],
      isHole: false,
    };
  }

  if (
    low.includes("steel") ||
    low.includes("iron") ||
    low.includes("m-19") ||
    low.includes("m-15") ||
    low.includes("1018") ||
    low.includes("1020") ||
    low.includes("core") ||
    low.includes("hiperco") ||
    low.includes("silicon")
  ) {
    return {
      key: blockType,
      hex: "#60a5fa",
      rgba: [0.23, 0.51, 0.96, 0.34],
      isHole: false,
    };
  }

  if (low.includes("air") || low.includes("vacuum")) {
    return {
      key: blockType,
      hex: "#34d399",
      rgba: [0.16, 0.72, 0.55, 0.06],
      isHole: false,
    };
  }

  if (
    low.includes("copper") ||
    low.includes("wire") ||
    low.includes("coil") ||
    low.includes("winding") ||
    low.includes("alumin")
  ) {
    return {
      key: blockType,
      hex: "#f97316",
      rgba: [0.98, 0.45, 0.09, 0.42],
      isHole: false,
    };
  }

  const matIdx = doc.materials.findIndex((m) => m.name === blockType);
  const idx = matIdx >= 0 ? matIdx % EXTRA_MAT_PALETTE.length : hashString(blockType) % EXTRA_MAT_PALETTE.length;
  const c = EXTRA_MAT_PALETTE[idx];
  return {
    key: blockType,
    hex: c.hex,
    rgba: [c.rgb[0], c.rgb[1], c.rgb[2], 0.36],
    isHole: false,
  };
}

export interface RegionLegendEntry {
  key: string;
  hex: string;
  count: number;
}

export function getRegionLegend(doc: FemmDocument): RegionLegendEntry[] {
  const map = new Map<string, RegionLegendEntry>();
  for (const lbl of doc.blockLabels) {
    const info = getRegionColor(doc, lbl.blockType, lbl.inCircuit);
    if (info.isHole) continue;
    const prev = map.get(info.key);
    if (prev) {
      prev.count += 1;
    } else {
      map.set(info.key, { key: info.key, hex: info.hex, count: 1 });
    }
  }
  return Array.from(map.values());
}
