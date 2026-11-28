import type {
  CurrMaterial,
  ElecMaterial,
  FemmArc,
  FemmBlockLabel,
  FemmDocument,
  FemmNode,
  FemmSegment,
  HeatMaterial,
  MagBoundary,
  MagCircuit,
  MagMaterial,
} from "./types";

export interface MotorParams {
  statorOR: number; // mm
  statorIR: number; // mm
  slotDepth: number; // mm
  numSlots: number;
  toothRatio: number; // 0.35..0.65
  numPoles: number;
  airgap: number; // mm
  magThick: number; // mm
  magArcFrac: number; // 0.55..0.95
  shaftR: number; // mm
  stackDepth: number; // mm
  turnsPerSlot: number;
  phaseAmps: number; // peak Amps (0 = cogging torque test)
  elecAngleDeg: number; // electrical phase angle
}

export const DEFAULT_MOTOR_PARAMS: MotorParams = {
  statorOR: 55,
  statorIR: 32,
  slotDepth: 14,
  numSlots: 12,
  toothRatio: 0.48,
  numPoles: 8,
  airgap: 1.0,
  magThick: 3.5,
  magArcFrac: 0.82,
  shaftR: 12,
  stackDepth: 50,
  turnsPerSlot: 24,
  phaseAmps: 12,
  elecAngleDeg: 270,
};

// Realistic M-19 29-gauge electrical silicon steel B-H curve
const M19_BH_CURVE = [
  { b: 0.0, h: 0.0 },
  { b: 0.05, h: 22.28 },
  { b: 0.1, h: 25.46 },
  { b: 0.15, h: 31.83 },
  { b: 0.36, h: 47.74 },
  { b: 0.54, h: 63.66 },
  { b: 0.65, h: 79.57 },
  { b: 0.99, h: 159.15 },
  { b: 1.2, h: 318.3 },
  { b: 1.28, h: 477.46 },
  { b: 1.33, h: 636.61 },
  { b: 1.36, h: 795.77 },
  { b: 1.44, h: 1591.5 },
  { b: 1.52, h: 3183.1 },
  { b: 1.58, h: 4774.6 },
  { b: 1.63, h: 6366.1 },
  { b: 1.67, h: 7957.7 },
  { b: 1.8, h: 15915.0 },
  { b: 1.9, h: 31831.0 },
  { b: 2.0, h: 79577.0 },
  { b: 2.15, h: 198943.0 },
  { b: 2.4, h: 397887.0 },
];

/**
 * Generates a watertight 2D Surface Permanent Magnet (SPM) electric motor
 * cross-section with nonlinear M-19 steel, NdFeB N42 magnets, 3-phase windings,
 * and a 360-degree FEMM 5.0 Air-Gap Sliding Band boundary for instant torque sweeps.
 */
export function generateSpmMotorDocument(p: MotorParams): FemmDocument {
  const nodes: FemmNode[] = [];
  const segments: FemmSegment[] = [];
  const arcs: FemmArc[] = [];
  const blockLabels: FemmBlockLabel[] = [];

  const addNode = (x: number, y: number, inGroup = 0): number => {
    for (let i = 0; i < nodes.length; i++) {
      if (Math.hypot(nodes[i].x - x, nodes[i].y - y) < 1e-5) return i;
    }
    nodes.push({ x, y, boundaryMarker: "", inConductor: "", inGroup });
    return nodes.length - 1;
  };

  const polar = (r: number, deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return { x: r * Math.cos(rad), y: r * Math.sin(rad) };
  };

  const addSeg = (n0: number, n1: number, bdry = "", inGroup = 0, maxSide = -1) => {
    segments.push({
      n0,
      n1,
      maxSideLength: maxSide,
      boundaryMarker: bdry,
      inConductor: "",
      inGroup,
      hidden: false,
    });
  };

  const addArc = (
    n0: number,
    n1: number,
    arcLength: number,
    bdry = "",
    inGroup = 0,
    maxSide = 3
  ) => {
    arcs.push({
      n0,
      n1,
      arcLength,
      maxSideLength: maxSide,
      boundaryMarker: bdry,
      inConductor: "",
      inGroup,
      hidden: false,
    });
  };

  const addCircle = (r: number, bdry: string, inGroup: number, maxSide: number) => {
    const a = addNode(r, 0, inGroup);
    const b = addNode(-r, 0, inGroup);
    addArc(a, b, 180, bdry, inGroup, maxSide);
    addArc(b, a, 180, bdry, inGroup, maxSide);
  };

  const rotorOuterR = p.statorIR - p.airgap;
  const rotorCoreR = Math.max(p.shaftR + 3, rotorOuterR - p.magThick);
  const slotBottomR = Math.min(p.statorOR - 3.5, p.statorIR + p.slotDepth);
  const gapOuterR = p.statorIR - p.airgap * 0.25;
  const gapInnerR = rotorOuterR + p.airgap * 0.25;

  // 1. Stator outer boundary (A=0)
  addCircle(p.statorOR, "A=0", 0, 5);

  // 2. Stator inner bore + trapezoidal slots (group 0)
  const slotPitch = 360 / p.numSlots;
  const slotOpeningDeg = slotPitch * (1 - p.toothRatio);
  const halfOpen = slotOpeningDeg / 2;

  const slotTopRight: number[] = [];
  const slotTopLeft: number[] = [];

  for (let s = 0; s < p.numSlots; s++) {
    const centerDeg = s * slotPitch;
    const aRight = centerDeg - halfOpen;
    const aLeft = centerDeg + halfOpen;

    const pTR = polar(p.statorIR, aRight);
    const pTL = polar(p.statorIR, aLeft);
    const pBR = polar(slotBottomR, aRight);
    const pBL = polar(slotBottomR, aLeft);

    const nTR = addNode(pTR.x, pTR.y, 0);
    const nTL = addNode(pTL.x, pTL.y, 0);
    const nBR = addNode(pBR.x, pBR.y, 0);
    const nBL = addNode(pBL.x, pBL.y, 0);

    slotTopRight.push(nTR);
    slotTopLeft.push(nTL);

    // Slot boundary: right wall, bottom arc, left wall, and slot closing arc at bore
    addSeg(nTR, nBR, "", 0, 1.5);
    addArc(nBR, nBL, slotOpeningDeg, "", 0, 3);
    addSeg(nBL, nTL, "", 0, 1.5);
    addArc(nTR, nTL, slotOpeningDeg, "", 0, 3);

    // Automatic 3-phase winding assignment by electrical slot angle (works for 12s/8p, 12s/10p, 18s/12p, 24s/8p, etc.)
    const slotElecDeg = (((s * (p.numPoles / 2) * 360) / p.numSlots) % 360 + 360) % 360;
    const sector = Math.floor(((slotElecDeg + 30) % 360) / 60); // 0:A+, 1:C-, 2:B+, 3:A-, 4:C+, 5:B-
    const sectorMap: Array<[string, number]> = [
      ["Phase A", 1],
      ["Phase C", -1],
      ["Phase B", 1],
      ["Phase A", -1],
      ["Phase C", 1],
      ["Phase B", -1],
    ];
    const [phaseName, sign] = sectorMap[sector];
    const midPt = polar((p.statorIR + slotBottomR) * 0.5, centerDeg);
    blockLabels.push({
      x: midPt.x,
      y: midPt.y,
      blockType: "Copper Winding",
      maxArea: 1.5,
      inCircuit: phaseName,
      magDir: 0,
      magDirFctn: "",
      inGroup: 0,
      turns: sign * p.turnsPerSlot,
      isExternal: false,
      isDefault: false,
    });
  }

  // Connect tooth tips along stator bore
  const toothArcDeg = slotPitch - slotOpeningDeg;
  for (let s = 0; s < p.numSlots; s++) {
    const next = (s + 1) % p.numSlots;
    addArc(slotTopLeft[s], slotTopRight[next], toothArcDeg, "", 0, 2);
  }

  // Stator back-iron label
  const yokeR = (slotBottomR + p.statorOR) * 0.5;
  blockLabels.push({
    x: yokeR,
    y: 0,
    blockType: "M-19 Silicon Steel",
    maxArea: 2.5,
    inCircuit: "<None>",
    magDir: 0,
    magDirFctn: "",
    inGroup: 0,
    turns: 1,
    isExternal: false,
    isDefault: false,
  });

  // 3. Air-Gap Sliding Band rings (outer ring attached to stator, inner ring to rotor)
  addCircle(gapOuterR, "AGE_SlidingBand", 0, 2);
  addCircle(gapInnerR, "AGE_SlidingBand", 1, 2);

  // Sliding-band annulus MUST be marked <No Mesh> so FEMM couples inner/outer rings analytically
  const slidingMid = (gapOuterR + gapInnerR) * 0.5;
  blockLabels.push({
    x: slidingMid * Math.cos(0.2),
    y: slidingMid * Math.sin(0.2),
    blockType: "<No Mesh>",
    maxArea: 0,
    inCircuit: "<None>",
    magDir: 0,
    magDirFctn: "",
    inGroup: 0,
    turns: 1,
    isExternal: false,
    isDefault: false,
  });

  // Air labels in stator-side airgap and rotor-side airgap
  const statorGapMid = (p.statorIR + gapOuterR) * 0.5;
  blockLabels.push({
    x: statorGapMid * Math.cos(0.12),
    y: statorGapMid * Math.sin(0.12),
    blockType: "Air",
    maxArea: 0.6,
    inCircuit: "<None>",
    magDir: 0,
    magDirFctn: "",
    inGroup: 0,
    turns: 1,
    isExternal: false,
    isDefault: false,
  });

  const rotorGapMid = (rotorOuterR + gapInnerR) * 0.5;
  blockLabels.push({
    x: rotorGapMid * Math.cos(0.12),
    y: rotorGapMid * Math.sin(0.12),
    blockType: "Air",
    maxArea: 0.6,
    inCircuit: "<None>",
    magDir: 0,
    magDirFctn: "",
    inGroup: 1,
    turns: 1,
    isExternal: false,
    isDefault: false,
  });

  // 4. Rotor Surface Permanent Magnets (Group 1)
  const polePitch = 360 / p.numPoles;
  const magSweep = polePitch * p.magArcFrac;
  const halfMag = magSweep / 2;

  const magInnerRight: number[] = [];
  const magInnerLeft: number[] = [];

  for (let k = 0; k < p.numPoles; k++) {
    const centerDeg = k * polePitch;
    const aR = centerDeg - halfMag;
    const aL = centerDeg + halfMag;

    const pIR = polar(rotorCoreR, aR);
    const pIL = polar(rotorCoreR, aL);
    const pOR = polar(rotorOuterR, aR);
    const pOL = polar(rotorOuterR, aL);

    const nIR = addNode(pIR.x, pIR.y, 1);
    const nIL = addNode(pIL.x, pIL.y, 1);
    const nOR = addNode(pOR.x, pOR.y, 1);
    const nOL = addNode(pOL.x, pOL.y, 1);

    magInnerRight.push(nIR);
    magInnerLeft.push(nIL);

    addSeg(nIR, nOR, "", 1, 1);
    addArc(nOR, nOL, magSweep, "", 1, 2);
    addSeg(nOL, nIL, "", 1, 1);
    addArc(nIR, nIL, magSweep, "", 1, 2);

    const midPt = polar((rotorCoreR + rotorOuterR) * 0.5, centerDeg);
    const radialOutward = k % 2 === 0;
    blockLabels.push({
      x: midPt.x,
      y: midPt.y,
      blockType: "NdFeB N42",
      maxArea: 1.2,
      inCircuit: "<None>",
      magDir: radialOutward ? centerDeg : centerDeg + 180,
      magDirFctn: radialOutward ? "theta" : "theta+180",
      inGroup: 1,
      turns: 1,
      isExternal: false,
      isDefault: false,
    });
  }

  // Connect inter-pole rotor core arcs
  const interPoleArc = polePitch - magSweep;
  for (let k = 0; k < p.numPoles; k++) {
    const next = (k + 1) % p.numPoles;
    addArc(magInnerLeft[k], magInnerRight[next], interPoleArc, "", 1, 2);
  }

  // 5. Rotor Shaft hole & Rotor Back-Iron label (Group 1)
  addCircle(p.shaftR, "", 1, 5);
  blockLabels.push({
    x: 0,
    y: 0,
    blockType: "Air",
    maxArea: 4,
    inCircuit: "<None>",
    magDir: 0,
    magDirFctn: "",
    inGroup: 1,
    turns: 1,
    isExternal: false,
    isDefault: false,
  });

  const rotorIronR = (p.shaftR + rotorCoreR) * 0.5;
  blockLabels.push({
    x: rotorIronR,
    y: 0,
    blockType: "M-19 Silicon Steel",
    maxArea: 2.0,
    inCircuit: "<None>",
    magDir: 0,
    magDirFctn: "",
    inGroup: 1,
    turns: 1,
    isExternal: false,
    isDefault: false,
  });

  // Materials
  const materials: MagMaterial[] = [
    {
      name: "Air",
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
    },
    {
      name: "M-19 Silicon Steel",
      muX: 1,
      muY: 1,
      hc: 0,
      jRe: 0,
      jIm: 0,
      sigma: 1.9,
      lamD: 0.35,
      phiH: 0,
      phiHx: 0,
      phiHy: 0,
      lamType: 0,
      lamFill: 0.96,
      nStrands: 0,
      wireD: 0,
      bhCurve: M19_BH_CURVE,
    },
    {
      name: "NdFeB N42",
      muX: 1.05,
      muY: 1.05,
      hc: 979000,
      jRe: 0,
      jIm: 0,
      sigma: 0.667,
      lamD: 0,
      phiH: 0,
      phiHx: 0,
      phiHy: 0,
      lamType: 0,
      lamFill: 1,
      nStrands: 0,
      wireD: 0,
      bhCurve: [],
    },
    {
      name: "Copper Winding",
      muX: 1,
      muY: 1,
      hc: 0,
      jRe: 0,
      jIm: 0,
      sigma: 58,
      lamD: 0,
      phiH: 0,
      phiHx: 0,
      phiHy: 0,
      lamType: 3,
      lamFill: 1,
      nStrands: 1,
      wireD: 1.0,
      bhCurve: [],
    },
  ];

  const boundaries: MagBoundary[] = [
    {
      name: "A=0",
      format: 0,
      a0: 0,
      a1: 0,
      a2: 0,
      phi: 0,
      mu: 0,
      sig: 0,
      c0: { re: 0, im: 0 },
      c1: { re: 0, im: 0 },
      innerAngle: 0,
      outerAngle: 0,
    },
    {
      name: "AGE_SlidingBand",
      format: 6, // Periodic Air Gap Element (Sliding Band)
      a0: 0,
      a1: 0,
      a2: 0,
      phi: 0,
      mu: 0,
      sig: 0,
      c0: { re: 0, im: 0 },
      c1: { re: 0, im: 0 },
      innerAngle: 0,
      outerAngle: 0,
    },
  ];

  const rad = (p.elecAngleDeg * Math.PI) / 180;
  const circuits: MagCircuit[] = [
    { name: "Phase A", amps: { re: p.phaseAmps * Math.sin(rad), im: 0 }, type: 1 },
    {
      name: "Phase B",
      amps: { re: p.phaseAmps * Math.sin(rad - (2 * Math.PI) / 3), im: 0 },
      type: 1,
    },
    {
      name: "Phase C",
      amps: { re: p.phaseAmps * Math.sin(rad + (2 * Math.PI) / 3), im: 0 },
      type: 1,
    },
  ];

  return {
    physics: 0,
    problemType: 0,
    coords: 0,
    lengthUnits: 1, // mm
    depth: p.stackDepth,
    precision: 1e-8,
    minAngle: 30,
    smartMesh: true,
    extRo: 0,
    extRi: 0,
    extZo: 0,
    comment: `Parametric ${p.numSlots}-slot ${p.numPoles}-pole SPM motor with Air-Gap Sliding Band`,
    frequency: 0,
    acSolver: 0,
    nodes,
    segments,
    arcs,
    blockLabels,
    materials,
    boundaries,
    pointProps: [],
    circuits,
  };
}

/**
 * Generates a coaxial cable / shielded electrostatic capacitor template (.fee)
 */
export function generateCoaxCapacitorDocument(
  innerR = 5,
  outerR = 16,
  voltage = 1000,
  permittivity = 2.25
): FemmDocument {
  const materials: ElecMaterial[] = [
    { name: "PTFE Dielectric", ex: permittivity, ey: permittivity, qv: 0 },
  ];
  return {
    physics: 1,
    problemType: 0,
    coords: 0,
    lengthUnits: 1,
    depth: 1000, // 1 m length
    precision: 1e-8,
    minAngle: 30,
    smartMesh: true,
    extRo: 0,
    extRi: 0,
    extZo: 0,
    comment: "Coaxial Cable Electrostatics Template (1m depth)",
    nodes: [
      { x: innerR, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: -innerR, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: outerR, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: -outerR, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
    ],
    segments: [],
    arcs: [
      { n0: 0, n1: 1, arcLength: 180, maxSideLength: 3, boundaryMarker: "", inConductor: "Inner Core", inGroup: 0, hidden: false },
      { n0: 1, n1: 0, arcLength: 180, maxSideLength: 3, boundaryMarker: "", inConductor: "Inner Core", inGroup: 0, hidden: false },
      { n0: 2, n1: 3, arcLength: 180, maxSideLength: 3, boundaryMarker: "", inConductor: "Outer Shield", inGroup: 0, hidden: false },
      { n0: 3, n1: 2, arcLength: 180, maxSideLength: 3, boundaryMarker: "", inConductor: "Outer Shield", inGroup: 0, hidden: false },
    ],
    blockLabels: [
      { x: 0, y: 0, blockType: "<No Mesh>", maxArea: 0, inCircuit: "<None>", magDir: 0, magDirFctn: "", inGroup: 0, turns: 1, isExternal: false, isDefault: false },
      { x: (innerR + outerR) * 0.5, y: 0, blockType: "PTFE Dielectric", maxArea: 0.8, inCircuit: "<None>", magDir: 0, magDirFctn: "", inGroup: 0, turns: 1, isExternal: false, isDefault: false },
    ],
    materials,
    boundaries: [],
    pointProps: [],
    circuits: [
      { name: "Inner Core", v: voltage, q: 0, type: 1 },
      { name: "Outer Shield", v: 0, q: 0, type: 1 },
    ],
  };
}

/**
 * Generates a 2D heat-sink / motor-stator thermal slot cross-section (.feh)
 */
export function generateThermalHeatsinkDocument(
  heatPowerDensity = 2.5e6,
  convH = 45,
  ambientK = 300
): FemmDocument {
  const materials: HeatMaterial[] = [
    { name: "Aluminum 6061", kx: 167, ky: 167, kt: 2.42, qv: 0, tkCurve: [] },
    { name: "Copper Winding Heat Source", kx: 385, ky: 385, kt: 3.45, qv: heatPowerDensity, tkCurve: [] },
    { name: "Thermal Interface Epoxy", kx: 2.0, ky: 2.0, kt: 1.5, qv: 0, tkCurve: [] },
  ];
  return {
    physics: 2,
    problemType: 0,
    coords: 0,
    lengthUnits: 1, // mm
    depth: 50,
    precision: 1e-8,
    minAngle: 30,
    smartMesh: true,
    extRo: 0,
    extRi: 0,
    extZo: 0,
    comment: "Motor Winding Thermal Slot & Aluminum Cooling Jacket",
    dt: 0,
    nodes: [
      // Outer aluminum housing
      { x: -20, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 20, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 20, y: 24, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: -20, y: 24, boundaryMarker: "", inConductor: "", inGroup: 0 },
      // Epoxy insulation liner
      { x: -11, y: 3, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 11, y: 3, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 11, y: 17, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: -11, y: 17, boundaryMarker: "", inConductor: "", inGroup: 0 },
      // Copper coil core
      { x: -9, y: 5, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 9, y: 5, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 9, y: 15, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: -9, y: 15, boundaryMarker: "", inConductor: "", inGroup: 0 },
    ],
    segments: [
      { n0: 0, n1: 1, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 1, n1: 2, maxSideLength: -1, boundaryMarker: "Convection", inConductor: "", inGroup: 0, hidden: false },
      { n0: 2, n1: 3, maxSideLength: -1, boundaryMarker: "Convection", inConductor: "", inGroup: 0, hidden: false },
      { n0: 3, n1: 0, maxSideLength: -1, boundaryMarker: "Convection", inConductor: "", inGroup: 0, hidden: false },
      { n0: 4, n1: 5, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 5, n1: 6, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 6, n1: 7, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 7, n1: 4, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 8, n1: 9, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 9, n1: 10, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 10, n1: 11, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 11, n1: 8, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
    ],
    arcs: [],
    blockLabels: [
      { x: 0, y: 20.5, blockType: "Aluminum 6061", maxArea: 1, inCircuit: "<None>", magDir: 0, magDirFctn: "", inGroup: 0, turns: 1, isExternal: false, isDefault: false },
      { x: 0, y: 4, blockType: "Thermal Interface Epoxy", maxArea: 0.5, inCircuit: "<None>", magDir: 0, magDirFctn: "", inGroup: 0, turns: 1, isExternal: false, isDefault: false },
      { x: 0, y: 10, blockType: "Copper Winding Heat Source", maxArea: 0.8, inCircuit: "<None>", magDir: 0, magDirFctn: "", inGroup: 1, turns: 1, isExternal: false, isDefault: false },
    ],
    materials,
    boundaries: [
      {
        name: "Convection",
        format: 2,
        tset: ambientK,
        qs: 0,
        tinf: ambientK,
        h: convH,
        beta: 0,
        tinfRad: ambientK,
      },
    ],
    pointProps: [],
    circuits: [],
  };
}

/**
 * Generates an L-bend / necked copper busbar Current Flow template (.fec)
 */
export function generateBusbarCurrentDocument(voltage = 0.05): FemmDocument {
  const materials: CurrMaterial[] = [
    { name: "Copper", ox: 5.8e7, oy: 5.8e7, ex: 1, ey: 1, ltx: 0, lty: 0 },
  ];
  return {
    physics: 3,
    problemType: 0,
    coords: 0,
    lengthUnits: 1, // mm
    depth: 3, // 3 mm busbar thickness
    precision: 1e-8,
    minAngle: 30,
    smartMesh: true,
    extRo: 0,
    extRi: 0,
    extZo: 0,
    comment: "L-Shaped Copper Busbar Current Crowding Analysis",
    frequency: 0,
    nodes: [
      { x: 0, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 40, y: 0, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 40, y: 35, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 26, y: 35, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 26, y: 12, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 0, y: 12, boundaryMarker: "", inConductor: "", inGroup: 0 },
    ],
    segments: [
      { n0: 0, n1: 1, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 1, n1: 2, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 2, n1: 3, maxSideLength: -1, boundaryMarker: "", inConductor: "Terminal Out", inGroup: 0, hidden: false },
      { n0: 3, n1: 4, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 4, n1: 5, maxSideLength: -1, boundaryMarker: "", inConductor: "", inGroup: 0, hidden: false },
      { n0: 5, n1: 0, maxSideLength: -1, boundaryMarker: "", inConductor: "Terminal In", inGroup: 0, hidden: false },
    ],
    arcs: [],
    blockLabels: [
      { x: 15, y: 6, blockType: "Copper", maxArea: 1, inCircuit: "<None>", magDir: 0, magDirFctn: "", inGroup: 0, turns: 1, isExternal: false, isDefault: false },
    ],
    materials,
    boundaries: [],
    pointProps: [],
    circuits: [
      { name: "Terminal In", vc: { re: voltage, im: 0 }, qc: { re: 0, im: 0 }, type: 1 },
      { name: "Terminal Out", vc: { re: 0, im: 0 }, qc: { re: 0, im: 0 }, type: 1 },
    ],
  };
}
