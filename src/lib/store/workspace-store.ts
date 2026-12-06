"use client";

import { create } from "zustand";
import {
  createEmptyDocument,
  PHYSICS_META,
  type FemmDocument,
  type FieldPlotData,
  type LinePlotResult,
  type MeshPreviewData,
  type PhysicsType,
  type PointValues,
  type SolutionSummary,
  type VectorFieldData,
} from "../femm/types";
import { addOpenBoundaryBackgroundLabel, getDocumentBounds } from "../femm/geometry";
import { femmEngine } from "../worker-pool";

function computeNiceGridStep(doc: FemmDocument): number {
  if (doc.nodes.length < 2) return 1;
  const b = getDocumentBounds(doc);
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  if (!Number.isFinite(span) || span <= 1e-6) return 1;
  const raw = span / 40;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = norm < 1.5 ? mag : norm < 3.5 ? 2 * mag : norm < 7.5 ? 5 * mag : 10 * mag;
  return Number(step.toPrecision(3));
}

export type ViewMode = "preprocess" | "mesh" | "solution";
export type CadTool = "select" | "node" | "segment" | "arc" | "label" | "contour" | "probe";
export type ColormapId = "turbo" | "viridis" | "inferno" | "femm" | "coolwarm";

export interface SelectionState {
  nodes: number[];
  segments: number[];
  arcs: number[];
  labels: number[];
}

export interface WorkspaceState {
  projectId: string;
  projectName: string;
  dirty: boolean;
  femmVersion: string;
  femmBuild: string;

  doc: FemmDocument;
  past: FemmDocument[];
  future: FemmDocument[];

  viewMode: ViewMode;
  tool: CadTool;
  selection: SelectionState;
  contourPoints: Array<{ x: number; y: number }>;
  pendingStartNode: number | null;
  defaultArcAngle: number;

  gridSnap: boolean;
  nodeSnap: boolean;
  showGrid: boolean;
  gridStep: number;
  showGeometryOverlay: boolean;
  showLabelsOverlay: boolean;
  showRegionFills: boolean;

  mesh: MeshPreviewData | null;
  regionMesh: MeshPreviewData | null;
  isMeshing: boolean;

  solution: SolutionSummary | null;
  solutionText: string | null;
  fieldKey: string;
  fieldData: FieldPlotData | null;
  vectorData: VectorFieldData | null;
  colormap: ColormapId;
  showDensity: boolean;
  showContours: boolean;
  numContours: number;
  showMeshOverlay: boolean;
  showVectors: boolean;
  phaseDeg: number;
  autoScale: boolean;
  scaleMin: number;
  scaleMax: number;

  isBooting: boolean;
  bootMessage: string;
  isSolving: boolean;
  solveLogs: string[];
  lastSolveMs: number | null;
  statusMessage: string;
  errorMessage: string | null;

  cursorWorld: { x: number; y: number } | null;
  probeResult: PointValues | null;
  pinnedProbe: { x: number; y: number; values: PointValues } | null;
  selectedPostLabels: number[];
  blockIntegrals: Record<string, unknown> | null;
  linePlot: LinePlotResult | null;
  linePlotType: number;

  // Actions
  initEngine: () => Promise<void>;
  setBootState: (isBooting: boolean, bootMessage?: string) => void;
  setProjectMeta: (id: string, name: string) => void;
  loadDocument: (doc: FemmDocument, name?: string, id?: string) => void;
  updateDoc: (updater: (doc: FemmDocument) => FemmDocument, recordHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;

  setViewMode: (mode: ViewMode) => void;
  setTool: (tool: CadTool) => void;
  setSelection: (sel: SelectionState) => void;
  clearSelection: () => void;
  setPendingStartNode: (idx: number | null) => void;
  setDefaultArcAngle: (deg: number) => void;
  setContourPoints: (pts: Array<{ x: number; y: number }>) => void;

  setSnapOptions: (opts: Partial<{ gridSnap: boolean; nodeSnap: boolean; showGrid: boolean; gridStep: number; showGeometryOverlay: boolean; showLabelsOverlay: boolean; showRegionFills: boolean }>) => void;
  setPlotOptions: (opts: Partial<{ colormap: ColormapId; showDensity: boolean; showContours: boolean; numContours: number; showMeshOverlay: boolean; showVectors: boolean; autoScale: boolean; scaleMin: number; scaleMax: number }>) => void;

  refreshRegionMesh: () => Promise<void>;
  runMeshPreview: () => Promise<void>;
  runSolve: () => Promise<void>;
  cancelSolve: () => void;
  switchField: (fieldKey: string, phaseDeg?: number) => Promise<void>;
  loadRawFile: (physics: PhysicsType, filename: string, text: string, isSolution: boolean) => Promise<void>;
  probePoint: (x: number, y: number) => Promise<void>;
  pinProbePoint: (x: number, y: number) => Promise<void>;
  clearPinnedProbe: () => void;
  setCursorWorld: (pt: { x: number; y: number } | null) => void;
  togglePostLabel: (labelIndex: number) => Promise<void>;
  setSelectedPostLabels: (indices: number[]) => Promise<void>;
  evaluateContour: (plotType?: number) => Promise<void>;
  runEnforcePSLG: () => Promise<void>;
  runMakeABC: (opts: {
    nLayers: number;
    radius: number;
    cx: number;
    cy: number;
    bcType: number;
    useAuto: boolean;
    fillInterior?: boolean;
    backgroundMaterial?: string;
  }) => Promise<void>;
  importDxfText: (dxfText: string) => Promise<void>;
  clearError: () => void;
}

const MAX_HISTORY = 60;
let regionMeshReqId = 0;
let regionMeshTimer: ReturnType<typeof setTimeout> | null = null;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  projectId: "default-motor",
  projectName: "SPM Motor (Air-Gap Sliding Band)",
  dirty: false,
  femmVersion: "5.0",
  femmBuild: "",

  doc: createEmptyDocument(0),
  past: [],
  future: [],

  viewMode: "preprocess",
  tool: "select",
  selection: { nodes: [], segments: [], arcs: [], labels: [] },
  contourPoints: [],
  pendingStartNode: null,
  defaultArcAngle: 90,

  gridSnap: false,
  nodeSnap: true,
  showGrid: true,
  gridStep: 1,
  showGeometryOverlay: true,
  showLabelsOverlay: true,
  showRegionFills: true,

  mesh: null,
  regionMesh: null,
  isMeshing: false,

  solution: null,
  solutionText: null,
  fieldKey: "Bmag",
  fieldData: null,
  vectorData: null,
  colormap: "turbo",
  showDensity: true,
  showContours: true,
  numContours: 19,
  showMeshOverlay: false,
  showVectors: false,
  phaseDeg: 0,
  autoScale: true,
  scaleMin: 0,
  scaleMax: 2,

  isBooting: true,
  bootMessage: "Loading FEMM 5.0 WebAssembly engine…",
  isSolving: false,
  solveLogs: [],
  lastSolveMs: null,
  statusMessage: "Loading FEMM 5.0 WebAssembly engine…",
  errorMessage: null,

  cursorWorld: null,
  probeResult: null,
  pinnedProbe: null,
  selectedPostLabels: [],
  blockIntegrals: null,
  linePlot: null,
  linePlotType: 1,

  initEngine: async () => {
    try {
      const ver = await femmEngine.getVersionInfo();
      set({ femmVersion: ver.version, femmBuild: ver.build });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  setBootState: (isBooting, bootMessage) =>
    set((s) => ({
      isBooting,
      bootMessage: bootMessage ?? s.bootMessage,
      statusMessage: isBooting && bootMessage ? bootMessage : s.statusMessage,
    })),

  setProjectMeta: (projectId, projectName) => set({ projectId, projectName }),

  loadDocument: (doc, name, id) => {
    const meta = PHYSICS_META[doc.physics];
    set((s) => ({
      doc,
      isBooting: false,
      projectName: name ?? s.projectName,
      projectId: id ?? `proj-${Date.now()}`,
      dirty: false,
      past: [],
      future: [],
      viewMode: "preprocess",
      tool: s.tool === "contour" || s.tool === "probe" ? "select" : s.tool,
      selection: { nodes: [], segments: [], arcs: [], labels: [] },
      contourPoints: [],
      pendingStartNode: null,
      gridStep: computeNiceGridStep(doc),
      mesh: null,
      regionMesh: null,
      solution: null,
      solutionText: null,
      fieldKey: meta.defaultField,
      fieldData: null,
      vectorData: null,
      probeResult: null,
      pinnedProbe: null,
      selectedPostLabels: [],
      blockIntegrals: null,
      linePlot: null,
      linePlotType: meta.linePlotTypes[0].id,
      errorMessage: null,
      statusMessage: `Loaded ${name ?? meta.name} (${doc.nodes.length} nodes, ${doc.segments.length} segs, ${doc.arcs.length} arcs)`,
    }));
    void get().refreshRegionMesh();
  },

  updateDoc: (updater, recordHistory = true) => {
    const prev = get().doc;
    const next = updater(prev);
    if (next === prev) return;
    set((s) => ({
      doc: next,
      dirty: true,
      past: recordHistory ? [...s.past.slice(-(MAX_HISTORY - 1)), prev] : s.past,
      future: recordHistory ? [] : s.future,
    }));
    if (regionMeshTimer) clearTimeout(regionMeshTimer);
    regionMeshTimer = setTimeout(() => {
      void get().refreshRegionMesh();
    }, 280);
  },

  undo: () => {
    const { past, doc, future } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    set({
      doc: previous,
      past: past.slice(0, -1),
      future: [doc, ...future.slice(0, MAX_HISTORY - 1)],
      selection: { nodes: [], segments: [], arcs: [], labels: [] },
      dirty: true,
    });
  },

  redo: () => {
    const { past, doc, future } = get();
    if (future.length === 0) return;
    const next = future[0];
    set({
      doc: next,
      past: [...past, doc],
      future: future.slice(1),
      selection: { nodes: [], segments: [], arcs: [], labels: [] },
      dirty: true,
    });
  },

  setViewMode: (viewMode) =>
    set((s) => ({
      viewMode,
      tool:
        viewMode !== "solution" && (s.tool === "contour" || s.tool === "probe")
          ? "select"
          : s.tool,
    })),
  setTool: (tool) => {
    const { viewMode, solution } = get();
    if ((tool === "contour" || tool === "probe") && (viewMode !== "solution" || !solution)) {
      return;
    }
    set({ tool, pendingStartNode: null });
  },
  setSelection: (selection) => set({ selection }),
  clearSelection: () =>
    set({
      selection: { nodes: [], segments: [], arcs: [], labels: [] },
      pendingStartNode: null,
    }),
  setPendingStartNode: (pendingStartNode) => set({ pendingStartNode }),
  setDefaultArcAngle: (defaultArcAngle) => set({ defaultArcAngle }),
  setContourPoints: (contourPoints) => set({ contourPoints }),

  setSnapOptions: (opts) => set((s) => ({ ...s, ...opts })),
  setPlotOptions: (opts) => set((s) => ({ ...s, ...opts })),

  refreshRegionMesh: async () => {
    const { doc, isSolving, isMeshing } = get();
    if (isSolving || isMeshing) return;
    if (doc.nodes.length < 3 || doc.blockLabels.length === 0) {
      set({ regionMesh: null });
      return;
    }
    const reqId = ++regionMeshReqId;
    try {
      const ser = await femmEngine.serializeDocument(doc.physics, doc);
      if (!ser.ok || !ser.text || reqId !== regionMeshReqId) return;
      const meshRes = await femmEngine.meshPreview(doc.physics, ser.text);
      if (!meshRes.ok || reqId !== regionMeshReqId) return;
      set({
        regionMesh: {
          numNodes: meshRes.numNodes,
          numElements: meshRes.numElements,
          coords: meshRes.coords,
          triangles: meshRes.triangles,
          regions: meshRes.regions,
        },
      });
    } catch {
      // Silently ignore partial/unclosed geometry during active CAD sketching
    }
  },

  runMeshPreview: async () => {
    const { doc } = get();
    set({ isMeshing: true, errorMessage: null, statusMessage: "Meshing with Tangle..." });
    try {
      const ser = await femmEngine.serializeDocument(doc.physics, doc);
      if (!ser.ok || !ser.text) throw new Error(ser.error || "Failed to serialize document");
      const meshRes = await femmEngine.meshPreview(doc.physics, ser.text);
      if (!meshRes.ok) throw new Error(meshRes.error);
      const nextMesh: MeshPreviewData = {
        numNodes: meshRes.numNodes,
        numElements: meshRes.numElements,
        coords: meshRes.coords,
        triangles: meshRes.triangles,
        regions: meshRes.regions,
      };
      set({
        mesh: nextMesh,
        regionMesh: nextMesh,
        viewMode: "mesh",
        isMeshing: false,
        statusMessage: `Mesh ready: ${meshRes.numNodes.toLocaleString()} nodes, ${meshRes.numElements.toLocaleString()} elements`,
      });
    } catch (err) {
      set({
        isMeshing: false,
        errorMessage: err instanceof Error ? err.message : String(err),
        statusMessage: "Meshing failed",
      });
    }
  },

  runSolve: async () => {
    const { doc } = get();
    const meta = PHYSICS_META[doc.physics];
    const targetField = meta.fields.some((f) => f.key === get().fieldKey)
      ? get().fieldKey
      : meta.defaultField;

    set({
      isSolving: true,
      solveLogs: [`Launching ${meta.solver}.wasm in Web Worker...`],
      errorMessage: null,
      statusMessage: `Solving (${meta.name})...`,
    });

    try {
      const ser = await femmEngine.serializeDocument(doc.physics, doc);
      if (!ser.ok || !ser.text) throw new Error(ser.error || "Failed to serialize document");

      const res = await femmEngine.solve(doc.physics, ser.text, targetField, (line) => {
        set((s) => ({ solveLogs: [...s.solveLogs.slice(-200), line] }));
      });

      set({
        solution: res.summary,
        solutionText: res.solutionText,
        fieldKey: res.field.fieldKey,
        fieldData: res.field,
        vectorData: res.vectors,
        scaleMin: res.field.min,
        scaleMax: res.field.max,
        autoScale: true,
        viewMode: "solution",
        isSolving: false,
        lastSolveMs: res.elapsedMs,
        selectedPostLabels: [],
        blockIntegrals: null,
        linePlot: null,
        probeResult: null,
        pinnedProbe: null,
        statusMessage: `Solved in ${res.elapsedMs.toFixed(0)} ms (${res.summary.numNodes.toLocaleString()} nodes, ${res.summary.numElements.toLocaleString()} elements)`,
      });
    } catch (err) {
      set({
        isSolving: false,
        errorMessage: err instanceof Error ? err.message : String(err),
        statusMessage: "Solve failed",
      });
    }
  },

  cancelSolve: () => {
    femmEngine.cancelPrimary();
    set({
      isSolving: false,
      isMeshing: false,
      statusMessage: "Cancelled",
    });
  },

  switchField: async (fieldKey, phaseDeg) => {
    const { solution } = get();
    const nextPhase = phaseDeg ?? get().phaseDeg;
    set({ fieldKey, phaseDeg: nextPhase });
    if (!solution) return;
    try {
      const [field, vectors] = await Promise.all([
        femmEngine.getFieldValues(fieldKey, nextPhase),
        femmEngine.getVectorField(1200, nextPhase),
      ]);
      set((s) => ({
        fieldData: field,
        vectorData: vectors,
        scaleMin: s.autoScale ? field.min : s.scaleMin,
        scaleMax: s.autoScale ? field.max : s.scaleMax,
      }));
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  loadRawFile: async (physics, filename, text, isSolution) => {
    set({ errorMessage: null, statusMessage: `Loading ${filename}...` });
    try {
      const meta = PHYSICS_META[physics];
      if (isSolution) {
        const res = await femmEngine.loadSolution(physics, text, meta.defaultField);
        // Also parse geometry header if possible
        const parsed = await femmEngine.parseDocument(physics, text);
        set({
          doc: parsed.ok && parsed.doc ? parsed.doc : get().doc,
          projectName: filename.replace(/\.[^.]+$/, ""),
          solution: res.summary,
          solutionText: text,
          fieldKey: res.field.fieldKey,
          fieldData: res.field,
          vectorData: res.vectors,
          scaleMin: res.field.min,
          scaleMax: res.field.max,
          viewMode: "solution",
          probeResult: null,
          pinnedProbe: null,
          statusMessage: `Loaded solution ${filename}`,
        });
      } else {
        const parsed = await femmEngine.parseDocument(physics, text);
        if (!parsed.ok || !parsed.doc) {
          throw new Error(parsed.error || `Failed to parse ${filename}`);
        }
        get().loadDocument(parsed.doc, filename.replace(/\.[^.]+$/, ""));
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  probePoint: async (x, y) => {
    if (!get().solution) return;
    try {
      const pv = await femmEngine.getPointValues(x, y);
      set({ probeResult: pv });
    } catch {
      // ignore rapid hover probe cancellation
    }
  },

  pinProbePoint: async (x, y) => {
    if (!get().solution) return;
    try {
      const pv = await femmEngine.getPointValues(x, y);
      set({ probeResult: pv, pinnedProbe: { x, y, values: pv } });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  clearPinnedProbe: () => set({ pinnedProbe: null }),

  setCursorWorld: (cursorWorld) => set({ cursorWorld }),

  togglePostLabel: async (labelIndex) => {
    const cur = get().selectedPostLabels;
    const next = cur.includes(labelIndex)
      ? cur.filter((i) => i !== labelIndex)
      : [...cur, labelIndex];
    await get().setSelectedPostLabels(next);
  },

  setSelectedPostLabels: async (indices) => {
    set({ selectedPostLabels: indices });
    if (!get().solution || indices.length === 0) {
      set({ blockIntegrals: null });
      return;
    }
    try {
      const ints = await femmEngine.computeBlockIntegrals(indices);
      set({ blockIntegrals: ints });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  evaluateContour: async (plotType) => {
    const pts = get().contourPoints;
    const type = plotType ?? get().linePlotType;
    set({ linePlotType: type });
    if (!get().solution || pts.length < 2) {
      set({ linePlot: null });
      return;
    }
    try {
      const lp = await femmEngine.computeLinePlot(pts, type, 200);
      set({ linePlot: lp });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  runEnforcePSLG: async () => {
    const { doc } = get();
    try {
      const ser = await femmEngine.serializeDocument(doc.physics, doc);
      if (!ser.ok || !ser.text) throw new Error(ser.error || "Serialize failed");
      const res = await femmEngine.enforcePSLG(doc.physics, ser.text);
      if (!res.ok || !res.text) throw new Error(res.error || "PSLG failed");
      const parsed = await femmEngine.parseDocument(doc.physics, res.text);
      if (parsed.ok && parsed.doc) {
        get().updateDoc(() => parsed.doc!);
        set({ statusMessage: "PSLG intersections resolved" });
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  runMakeABC: async (opts) => {
    const { doc } = get();
    try {
      const ser = await femmEngine.serializeDocument(doc.physics, doc);
      if (!ser.ok || !ser.text) throw new Error(ser.error || "Serialize failed");
      const res = await femmEngine.createOpenBoundary(doc.physics, ser.text, opts);
      if (!res.ok || !res.text) throw new Error(res.error || "Open boundary failed");
      const parsed = await femmEngine.parseDocument(doc.physics, res.text);
      if (parsed.ok && parsed.doc) {
        let nextDoc = parsed.doc;
        let bgNote = "";
        if (opts.fillInterior !== false) {
          const filled = addOpenBoundaryBackgroundLabel(doc, nextDoc, {
            radius: opts.radius,
            cx: opts.cx,
            cy: opts.cy,
            useAuto: opts.useAuto,
            backgroundMaterial: opts.backgroundMaterial,
          });
          nextDoc = filled.doc;
          if (filled.added) {
            bgNote = ` with "${filled.material}" interior label`;
          }
        }
        get().updateDoc(() => nextDoc);
        set({
          statusMessage: `Created ${opts.nLayers}-layer asymptotic open boundary (IABC)${bgNote}`,
        });
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  importDxfText: async (dxfText) => {
    const { doc } = get();
    try {
      const ser = await femmEngine.serializeDocument(doc.physics, doc);
      if (!ser.ok || !ser.text) throw new Error(ser.error || "Serialize failed");
      const res = await femmEngine.importDXF(doc.physics, ser.text, dxfText, -1);
      if (!res.ok || !res.text) throw new Error(res.error || "DXF import failed");
      const parsed = await femmEngine.parseDocument(doc.physics, res.text);
      if (parsed.ok && parsed.doc) {
        get().updateDoc(() => parsed.doc!);
        set({ statusMessage: `Imported DXF (${parsed.doc.nodes.length} nodes total)` });
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  clearError: () => set({ errorMessage: null }),
}));
