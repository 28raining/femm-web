export type PhysicsType = 0 | 1 | 2 | 3;

export interface ComplexVal {
  re: number;
  im: number;
}

export interface FemmNode {
  x: number;
  y: number;
  boundaryMarker: string;
  inConductor: string;
  inGroup: number;
}

export interface FemmSegment {
  n0: number;
  n1: number;
  maxSideLength: number;
  boundaryMarker: string;
  inConductor: string;
  inGroup: number;
  hidden: boolean;
}

export interface FemmArc {
  n0: number;
  n1: number;
  arcLength: number;
  maxSideLength: number;
  boundaryMarker: string;
  inConductor: string;
  inGroup: number;
  hidden: boolean;
}

export interface FemmBlockLabel {
  x: number;
  y: number;
  blockType: string;
  maxArea: number;
  inCircuit: string;
  magDir: number;
  magDirFctn: string;
  inGroup: number;
  turns: number;
  isExternal: boolean;
  isDefault: boolean;
}

export interface BHPoint {
  b: number;
  h: number;
}

export interface TKPoint {
  t: number;
  k: number;
}

export interface MagMaterial {
  name: string;
  muX: number;
  muY: number;
  hc: number;
  jRe: number;
  jIm: number;
  sigma: number;
  lamD: number;
  phiH: number;
  phiHx: number;
  phiHy: number;
  lamType: number;
  lamFill: number;
  nStrands: number;
  wireD: number;
  bhCurve: BHPoint[];
}

export interface ElecMaterial {
  name: string;
  ex: number;
  ey: number;
  qv: number;
}

export interface HeatMaterial {
  name: string;
  kx: number;
  ky: number;
  kt: number;
  qv: number;
  tkCurve: TKPoint[];
}

export interface CurrMaterial {
  name: string;
  ox: number;
  oy: number;
  ex: number;
  ey: number;
  ltx: number;
  lty: number;
}

export type AnyMaterial = MagMaterial | ElecMaterial | HeatMaterial | CurrMaterial;

export interface MagBoundary {
  name: string;
  format: number; // 0=A, 1=SmallSkinDepth, 2=Mixed, 3=SDI, 4=Periodic, 5=AntiPeriodic, 6=PeriodicAGE, 7=AntiPeriodicAGE
  a0: number;
  a1: number;
  a2: number;
  phi: number;
  mu: number;
  sig: number;
  c0: ComplexVal;
  c1: ComplexVal;
  innerAngle: number;
  outerAngle: number;
}

export interface ElecBoundary {
  name: string;
  format: number; // 0=FixedV, 1=Mixed, 2=SurfaceCharge, 3=Periodic, 4=AntiPeriodic
  v: number;
  qs: number;
  c0: number;
  c1: number;
}

export interface HeatBoundary {
  name: string;
  format: number; // 0=FixedT, 1=HeatFlux, 2=Convection, 3=Radiation, 4=Periodic, 5=AntiPeriodic
  tset: number;
  qs: number;
  tinf: number;
  h: number;
  beta: number;
  tinfRad: number;
}

export interface CurrBoundary {
  name: string;
  format: number; // 0=FixedV, 1=Mixed, 2=SurfaceCurrent, 3=Periodic, 4=AntiPeriodic
  vs: ComplexVal;
  c0: ComplexVal;
  c1: ComplexVal;
  qs: ComplexVal;
}

export type AnyBoundary = MagBoundary | ElecBoundary | HeatBoundary | CurrBoundary;

export interface MagPointProp {
  name: string;
  jp: ComplexVal;
  ap: ComplexVal;
}

export interface ElecPointProp {
  name: string;
  v: number;
  qp: number;
}

export interface HeatPointProp {
  name: string;
  t: number;
  qp: number;
}

export interface CurrPointProp {
  name: string;
  vp: ComplexVal;
  qp: ComplexVal;
}

export type AnyPointProp = MagPointProp | ElecPointProp | HeatPointProp | CurrPointProp;

export interface MagCircuit {
  name: string;
  amps: ComplexVal;
  type: number; // 0=series, 1=parallel
}

export interface ElecCircuit {
  name: string;
  v: number;
  q: number;
  type: number; // 0=prescribed V, 1=prescribed q
}

export interface HeatCircuit {
  name: string;
  t: number;
  q: number;
  type: number; // 0=prescribed T, 1=prescribed q
}

export interface CurrCircuit {
  name: string;
  vc: ComplexVal;
  qc: ComplexVal;
  type: number; // 0=prescribed V, 1=prescribed I
}

export type AnyCircuit = MagCircuit | ElecCircuit | HeatCircuit | CurrCircuit;

export interface FemmDocument {
  physics: PhysicsType;
  problemType: number; // 0=planar, 1=axisymmetric
  coords: number; // 0=cartesian, 1=polar
  lengthUnits: number; // 0=in, 1=mm, 2=cm, 3=m, 4=mils, 5=um
  depth: number;
  precision: number;
  minAngle: number;
  smartMesh: boolean;
  extRo: number;
  extRi: number;
  extZo: number;
  comment: string;
  frequency?: number;
  acSolver?: number;
  prevSoln?: string;
  prevType?: number;
  dt?: number;
  nodes: FemmNode[];
  segments: FemmSegment[];
  arcs: FemmArc[];
  blockLabels: FemmBlockLabel[];
  materials: AnyMaterial[];
  boundaries: AnyBoundary[];
  pointProps: AnyPointProp[];
  circuits: AnyCircuit[];
}

export interface MeshPreviewData {
  numNodes: number;
  numElements: number;
  coords: Float32Array;
  triangles: Int32Array;
  regions: Int32Array;
}

export interface AirGapResult {
  name: string;
  torque: number;
  energy: number;
  fx: number;
  fy: number;
  ri: number;
  ro: number;
  innerAngle: number;
  outerAngle: number;
  totalArcLength: number;
}

export interface SolutionLabelMeta {
  index: number;
  x: number;
  y: number;
  inGroup: number;
  material: string;
}

export interface SolutionSummary {
  physics: PhysicsType;
  numNodes: number;
  numElements: number;
  problemType: number;
  lengthUnits: number;
  depth: number;
  frequency: number;
  coords: Float32Array;
  triangles: Int32Array;
  elementLabels: Int32Array;
  potential: Float32Array;
  potentialMin: number;
  potentialMax: number;
  circuits: Array<Record<string, unknown>>;
  airGaps: AirGapResult[];
  labels: SolutionLabelMeta[];
}

export interface FieldPlotData {
  fieldKey: string;
  values: Float32Array;
  min: number;
  max: number;
  unit: string;
}

export interface VectorFieldData {
  xs: Float32Array;
  ys: Float32Array;
  vxs: Float32Array;
  vys: Float32Array;
  maxMag: number;
}

export interface PointValues {
  inside: boolean;
  [key: string]: unknown;
}

export interface LinePlotResult {
  ok: boolean;
  dists: Float64Array;
  values: Float64Array;
  integrals?: Record<string, number>;
}

export interface FieldOption {
  key: string;
  label: string;
  unit: string;
}

export interface PhysicsMeta {
  id: PhysicsType;
  name: string;
  shortName: string;
  ext: string;
  resultsExt: string;
  solver: "fkn" | "belasolv" | "hsolv" | "csolv";
  matlibFile: string;
  defaultField: string;
  contourLabel: string;
  vectorLabel: string;
  circuitTerm: string;
  fields: FieldOption[];
  linePlotTypes: Array<{ id: number; label: string; unit: string }>;
}

export const LENGTH_UNITS = ["in", "mm", "cm", "m", "mils", "um"] as const;

export const PHYSICS_META: Record<PhysicsType, PhysicsMeta> = {
  0: {
    id: 0,
    name: "Magnetics",
    shortName: "MAG",
    ext: ".fem",
    resultsExt: ".ans",
    solver: "fkn",
    matlibFile: "matlib.dat",
    defaultField: "Bmag",
    contourLabel: "Flux Lines (Az)",
    vectorLabel: "Flux Density (B)",
    circuitTerm: "Circuits",
    fields: [
      { key: "Bmag", label: "|B| Flux Density", unit: "T" },
      { key: "Bx", label: "Bx Component", unit: "T" },
      { key: "By", label: "By Component", unit: "T" },
      { key: "Hmag", label: "|H| Field Intensity", unit: "A/m" },
      { key: "Jmag", label: "|J| Current Density", unit: "MA/m²" },
      { key: "A", label: "Az Vector Potential", unit: "Wb/m" },
    ],
    linePlotTypes: [
      { id: 1, label: "|B| Magnitude", unit: "T" },
      { id: 2, label: "B·n Normal", unit: "T" },
      { id: 3, label: "B·t Tangential", unit: "T" },
      { id: 4, label: "|H| Magnitude", unit: "A/m" },
      { id: 0, label: "A Potential", unit: "Wb/m" },
    ],
  },
  1: {
    id: 1,
    name: "Electrostatics",
    shortName: "ELEC",
    ext: ".fee",
    resultsExt: ".res",
    solver: "belasolv",
    matlibFile: "statlib.dat",
    defaultField: "Emag",
    contourLabel: "Equipotentials (V)",
    vectorLabel: "Electric Field (E)",
    circuitTerm: "Conductors",
    fields: [
      { key: "Emag", label: "|E| Electric Field", unit: "V/m" },
      { key: "V", label: "V Voltage", unit: "V" },
      { key: "Dmag", label: "|D| Displacement", unit: "C/m²" },
    ],
    linePlotTypes: [
      { id: 0, label: "Voltage V", unit: "V" },
      { id: 1, label: "|D| Magnitude", unit: "C/m²" },
      { id: 2, label: "D·n Normal", unit: "C/m²" },
      { id: 4, label: "|E| Magnitude", unit: "V/m" },
    ],
  },
  2: {
    id: 2,
    name: "Heat Flow",
    shortName: "HEAT",
    ext: ".feh",
    resultsExt: ".anh",
    solver: "hsolv",
    matlibFile: "heatlib.dat",
    defaultField: "T",
    contourLabel: "Isotherms (T)",
    vectorLabel: "Heat Flux (F)",
    circuitTerm: "Thermal Conductors",
    fields: [
      { key: "T", label: "T Temperature", unit: "K" },
      { key: "Fmag", label: "|F| Heat Flux", unit: "W/m²" },
      { key: "Gmag", label: "|G| Temp Gradient", unit: "K/m" },
    ],
    linePlotTypes: [
      { id: 0, label: "Temperature T", unit: "K" },
      { id: 1, label: "|F| Heat Flux", unit: "W/m²" },
      { id: 2, label: "F·n Normal Flux", unit: "W/m²" },
      { id: 4, label: "|G| Gradient", unit: "K/m" },
    ],
  },
  3: {
    id: 3,
    name: "Current Flow",
    shortName: "CURR",
    ext: ".fec",
    resultsExt: ".anc",
    solver: "csolv",
    matlibFile: "condlib.dat",
    defaultField: "Jmag",
    contourLabel: "Equipotentials (V)",
    vectorLabel: "Current Density (J)",
    circuitTerm: "Conductors",
    fields: [
      { key: "Jmag", label: "|J| Current Density", unit: "A/m²" },
      { key: "Vmag", label: "|V| Voltage Mag", unit: "V" },
      { key: "Vre", label: "Re(V) Voltage", unit: "V" },
      { key: "Emag", label: "|E| Electric Field", unit: "V/m" },
    ],
    linePlotTypes: [
      { id: 0, label: "Voltage |V|", unit: "V" },
      { id: 1, label: "|J| Current Density", unit: "A/m²" },
      { id: 2, label: "J·n Normal", unit: "A/m²" },
      { id: 4, label: "|E| Electric Field", unit: "V/m" },
    ],
  },
};

export function createEmptyDocument(physics: PhysicsType): FemmDocument {
  const base: FemmDocument = {
    physics,
    problemType: 0,
    coords: 0,
    lengthUnits: 1,
    depth: 100,
    precision: 1e-8,
    minAngle: 30,
    smartMesh: true,
    extRo: 0,
    extRi: 0,
    extZo: 0,
    comment: "",
    nodes: [],
    segments: [],
    arcs: [],
    blockLabels: [],
    materials: [],
    boundaries: [],
    pointProps: [],
    circuits: [],
  };
  if (physics === 0) {
    base.frequency = 0;
    base.acSolver = 0;
    base.materials = [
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
    ];
    base.boundaries = [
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
    ];
  } else if (physics === 1) {
    base.materials = [{ name: "Air", ex: 1, ey: 1, qv: 0 }];
    base.boundaries = [{ name: "Ground (0V)", format: 0, v: 0, qs: 0, c0: 0, c1: 0 }];
  } else if (physics === 2) {
    base.dt = 0;
    base.materials = [{ name: "Aluminum 6061", kx: 167, ky: 167, kt: 2.42, qv: 0, tkCurve: [] }];
    base.boundaries = [
      { name: "Ambient 300K", format: 0, tset: 300, qs: 0, tinf: 300, h: 0, beta: 0, tinfRad: 300 },
    ];
  } else if (physics === 3) {
    base.frequency = 0;
    base.materials = [{ name: "Copper", ox: 5.8e7, oy: 5.8e7, ex: 1, ey: 1, ltx: 0, lty: 0 }];
    base.boundaries = [
      {
        name: "0V Reference",
        format: 0,
        vs: { re: 0, im: 0 },
        c0: { re: 0, im: 0 },
        c1: { re: 0, im: 0 },
        qs: { re: 0, im: 0 },
      },
    ];
  }
  return base;
}
