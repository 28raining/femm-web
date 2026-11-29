/// <reference lib="webworker" />

import { BASE_PATH } from "../lib/base-path";
import type { PhysicsType } from "../lib/femm/types";

type SolverName = "fkn" | "belasolv" | "hsolv" | "csolv";

interface EmscriptenSolverModule {
  FS: {
    mkdir: (path: string) => void;
    writeFile: (path: string, data: string | Uint8Array) => void;
    readFile: (path: string, opts: { encoding: "utf8" }) => string;
    unlink: (path: string) => void;
  };
  callMain: (args: string[]) => number;
}

interface EmscriptenCoreModule {
  getVersionInfo: () => { version: string; build: string };
  parseDocument: (physics: number, text: string) => { ok: boolean; doc?: unknown; error?: string };
  serializeDocument: (physics: number, doc: unknown) => { ok: boolean; text?: string; error?: string };
  enforcePSLG: (physics: number, text: string) => { ok: boolean; text?: string; error?: string };
  importDXF: (physics: number, text: string, dxf: string, tol: number) => { ok: boolean; text?: string; error?: string };
  exportDXF: (physics: number, text: string) => { ok: boolean; dxf?: string; error?: string };
  createOpenBoundary: (
    physics: number,
    text: string,
    nLayers: number,
    radius: number,
    cx: number,
    cy: number,
    bcType: number,
    useAuto: boolean
  ) => { ok: boolean; text?: string; error?: string };
  meshPreview: (physics: number, text: string) => {
    ok: boolean;
    error?: string;
    numNodes?: number;
    numElements?: number;
    coords?: Float32Array;
    triangles?: Int32Array;
    regions?: Int32Array;
  };
  SolutionSession: new () => SolutionSessionInstance;
}

interface SolutionSessionInstance {
  clear: () => void;
  load: (physics: number, text: string) => Record<string, unknown>;
  getFieldValues: (fieldKey: string, phaseDeg: number) => {
    values: Float32Array;
    min: number;
    max: number;
    unit: string;
  };
  getVectorField: (maxArrows: number, phaseDeg: number) => {
    xs: Float32Array;
    ys: Float32Array;
    vxs: Float32Array;
    vys: Float32Array;
    maxMag: number;
  };
  getPointValues: (x: number, y: number) => Record<string, unknown>;
  computeBlockIntegrals: (indices: number[]) => Record<string, unknown>;
  computeGapIntegrals: () => Array<Record<string, unknown>>;
  computeLinePlot: (
    points: Array<{ x: number; y: number }>,
    plotType: number,
    numSamples: number
  ) => {
    ok: boolean;
    dists?: Float64Array;
    values?: Float64Array;
    integrals?: Record<string, number>;
  };
  computeGapPlot: (
    ageIdx: number,
    plotType: number,
    numSamples: number
  ) => {
    ok: boolean;
    angles?: Float64Array;
    values?: Float64Array;
  };
  delete: () => void;
}

const SOLVER_BY_PHYSICS: Record<PhysicsType, { name: SolverName; extIn: string; extOut: string }> = {
  0: { name: "fkn", extIn: ".fem", extOut: ".ans" },
  1: { name: "belasolv", extIn: ".fee", extOut: ".res" },
  2: { name: "hsolv", extIn: ".feh", extOut: ".anh" },
  3: { name: "csolv", extIn: ".fec", extOut: ".anc" },
};

let corePromise: Promise<EmscriptenCoreModule> | null = null;
let session: SolutionSessionInstance | null = null;
const solverFactoryCache = new Map<SolverName, Promise<(opts: Record<string, unknown>) => Promise<EmscriptenSolverModule>>>();

function getBaseOrigin(): string {
  return `${self.location.origin}${BASE_PATH}`;
}

async function dynamicImportModule(url: string): Promise<{ default: (opts: Record<string, unknown>) => Promise<unknown> }> {
  // Bypass bundler static analysis so public/wasm/*.mjs loads at runtime in both dev and prod.
  const loader = new Function("u", "return import(u)") as (
    u: string
  ) => Promise<{ default: (opts: Record<string, unknown>) => Promise<unknown> }>;
  return loader(url);
}

async function getCore(): Promise<EmscriptenCoreModule> {
  if (!corePromise) {
    corePromise = (async () => {
      const origin = getBaseOrigin();
      const mod = await dynamicImportModule(`${origin}/wasm/femm_core.mjs`);
      const inst = (await mod.default({
        locateFile: (file: string) => `${origin}/wasm/${file}`,
      })) as EmscriptenCoreModule;
      session = new inst.SolutionSession();
      return inst;
    })();
  }
  return corePromise;
}

async function getSolverFactory(name: SolverName) {
  let cached = solverFactoryCache.get(name);
  if (!cached) {
    cached = (async () => {
      const origin = getBaseOrigin();
      const mod = await dynamicImportModule(`${origin}/wasm/${name}.mjs`);
      return mod.default as (opts: Record<string, unknown>) => Promise<EmscriptenSolverModule>;
    })();
    solverFactoryCache.set(name, cached);
  }
  return cached;
}

async function runSolverInMemory(
  physics: PhysicsType,
  fileText: string,
  onLog?: (line: string) => void
): Promise<{ solutionText: string; elapsedMs: number; logs: string[] }> {
  const { name, extIn, extOut } = SOLVER_BY_PHYSICS[physics];
  const factory = await getSolverFactory(name);
  const origin = getBaseOrigin();
  const logs: string[] = [];
  const pushLog = (line: string) => {
    logs.push(line);
    onLog?.(line);
  };

  // Fresh module instance guarantees zero stale global solver state between runs.
  const solver = await factory({
    locateFile: (file: string) => `${origin}/wasm/${file}`,
    print: pushLog,
    printErr: pushLog,
  });

  try {
    solver.FS.mkdir("/work");
  } catch {
    // already exists
  }

  solver.FS.writeFile(`/work/model${extIn}`, fileText);
  const t0 = performance.now();
  const rc = solver.callMain(["/work/model"]);
  const elapsedMs = performance.now() - t0;

  if (rc !== 0) {
    throw new Error(
      `Solver ${name} failed (exit ${rc}). ${logs.slice(-6).join(" | ")}`
    );
  }

  const solutionText = solver.FS.readFile(`/work/model${extOut}`, { encoding: "utf8" });
  return { solutionText, elapsedMs, logs };
}

interface WorkerRequest {
  id: number;
  type: string;
  payload: Record<string, unknown>;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, payload } = event.data;
  try {
    const core = await getCore();

    switch (type) {
      case "getVersionInfo": {
        self.postMessage({ id, ok: true, result: core.getVersionInfo() });
        break;
      }

      case "parseDocument": {
        const res = core.parseDocument(payload.physics as number, payload.text as string);
        self.postMessage({ id, ok: true, result: res });
        break;
      }

      case "serializeDocument": {
        const res = core.serializeDocument(payload.physics as number, payload.doc);
        self.postMessage({ id, ok: true, result: res });
        break;
      }

      case "enforcePSLG": {
        const res = core.enforcePSLG(payload.physics as number, payload.text as string);
        self.postMessage({ id, ok: true, result: res });
        break;
      }

      case "importDXF": {
        const res = core.importDXF(
          payload.physics as number,
          payload.text as string,
          payload.dxf as string,
          (payload.tolerance as number) ?? -1
        );
        self.postMessage({ id, ok: true, result: res });
        break;
      }

      case "exportDXF": {
        const res = core.exportDXF(payload.physics as number, payload.text as string);
        self.postMessage({ id, ok: true, result: res });
        break;
      }

      case "createOpenBoundary": {
        const res = core.createOpenBoundary(
          payload.physics as number,
          payload.text as string,
          (payload.nLayers as number) ?? 7,
          (payload.radius as number) ?? 0,
          (payload.cx as number) ?? 0,
          (payload.cy as number) ?? 0,
          (payload.bcType as number) ?? 0,
          Boolean(payload.useAuto ?? true)
        );
        self.postMessage({ id, ok: true, result: res });
        break;
      }

      case "meshPreview": {
        const res = core.meshPreview(payload.physics as number, payload.text as string);
        const transfers: Transferable[] = [];
        if (res.ok && res.coords && res.triangles && res.regions) {
          transfers.push(res.coords.buffer, res.triangles.buffer, res.regions.buffer);
        }
        self.postMessage({ id, ok: true, result: res }, transfers);
        break;
      }

      case "solve": {
        const physics = payload.physics as PhysicsType;
        const text = payload.text as string;
        const defaultField = (payload.fieldKey as string) || "Bmag";
        const { solutionText, elapsedMs, logs } = await runSolverInMemory(
          physics,
          text,
          (line) => self.postMessage({ id, progressLog: line })
        );

        const loaded = session!.load(physics, solutionText);
        if (!loaded.ok) {
          throw new Error(String(loaded.error || "Failed to load solution"));
        }
        const field = session!.getFieldValues(defaultField, 0);
        const vectors = session!.getVectorField(1200, 0);

        const transfers: Transferable[] = [
          (loaded.coords as Float32Array).buffer,
          (loaded.triangles as Int32Array).buffer,
          (loaded.elementLabels as Int32Array).buffer,
          (loaded.potential as Float32Array).buffer,
          field.values.buffer,
          vectors.xs.buffer,
          vectors.ys.buffer,
          vectors.vxs.buffer,
          vectors.vys.buffer,
        ];

        self.postMessage(
          {
            id,
            ok: true,
            result: {
              summary: loaded,
              field: { ...field, fieldKey: defaultField },
              vectors,
              solutionText,
              elapsedMs,
              logs,
            },
          },
          transfers
        );
        break;
      }

      case "loadSolution": {
        const physics = payload.physics as PhysicsType;
        const solutionText = payload.solutionText as string;
        const defaultField = (payload.fieldKey as string) || "Bmag";
        const loaded = session!.load(physics, solutionText);
        if (!loaded.ok) {
          throw new Error(String(loaded.error || "Failed to load solution"));
        }
        const field = session!.getFieldValues(defaultField, 0);
        const vectors = session!.getVectorField(1200, 0);
        const transfers: Transferable[] = [
          (loaded.coords as Float32Array).buffer,
          (loaded.triangles as Int32Array).buffer,
          (loaded.elementLabels as Int32Array).buffer,
          (loaded.potential as Float32Array).buffer,
          field.values.buffer,
          vectors.xs.buffer,
          vectors.ys.buffer,
          vectors.vxs.buffer,
          vectors.vys.buffer,
        ];
        self.postMessage(
          {
            id,
            ok: true,
            result: {
              summary: loaded,
              field: { ...field, fieldKey: defaultField },
              vectors,
            },
          },
          transfers
        );
        break;
      }

      case "getFieldValues": {
        const fieldKey = payload.fieldKey as string;
        const phaseDeg = (payload.phaseDeg as number) || 0;
        const field = session!.getFieldValues(fieldKey, phaseDeg);
        self.postMessage(
          { id, ok: true, result: { ...field, fieldKey } },
          [field.values.buffer]
        );
        break;
      }

      case "getVectorField": {
        const maxArrows = (payload.maxArrows as number) || 1200;
        const phaseDeg = (payload.phaseDeg as number) || 0;
        const vectors = session!.getVectorField(maxArrows, phaseDeg);
        self.postMessage(
          { id, ok: true, result: vectors },
          [vectors.xs.buffer, vectors.ys.buffer, vectors.vxs.buffer, vectors.vys.buffer]
        );
        break;
      }

      case "getPointValues": {
        const pv = session!.getPointValues(payload.x as number, payload.y as number);
        self.postMessage({ id, ok: true, result: pv });
        break;
      }

      case "computeBlockIntegrals": {
        const bi = session!.computeBlockIntegrals(payload.labelIndices as number[]);
        self.postMessage({ id, ok: true, result: bi });
        break;
      }

      case "computeLinePlot": {
        const lp = session!.computeLinePlot(
          payload.points as Array<{ x: number; y: number }>,
          payload.plotType as number,
          (payload.numSamples as number) || 200
        );
        const transfers: Transferable[] = [];
        if (lp.ok && lp.dists && lp.values) {
          transfers.push(lp.dists.buffer, lp.values.buffer);
        }
        self.postMessage({ id, ok: true, result: lp }, transfers);
        break;
      }

      case "computeGapPlot": {
        const gp = session!.computeGapPlot(
          payload.ageIdx as number,
          payload.plotType as number,
          (payload.numSamples as number) || 240
        );
        const transfers: Transferable[] = [];
        if (gp.ok && gp.angles && gp.values) {
          transfers.push(gp.angles.buffer, gp.values.buffer);
        }
        self.postMessage({ id, ok: true, result: gp }, transfers);
        break;
      }

      case "solveSweepStep": {
        // Lightweight sweep solve: serializes doc, solves, extracts scalar engineering metrics without sending huge meshes.
        const physics = payload.physics as PhysicsType;
        const ser = core.serializeDocument(physics, payload.doc);
        if (!ser.ok || !ser.text) {
          throw new Error(ser.error || "Failed to serialize sweep step");
        }
        const { solutionText, elapsedMs } = await runSolverInMemory(physics, ser.text);
        const tmpSession = new core.SolutionSession();
        try {
          const loaded = tmpSession.load(physics, solutionText);
          if (!loaded.ok) throw new Error(String(loaded.error || "Load failed"));
          const field = tmpSession.getFieldValues(
            physics === 0 ? "Bmag" : physics === 1 ? "Emag" : physics === 2 ? "T" : "Jmag",
            0
          );
          let blockInts: Record<string, unknown> | null = null;
          const targetLabels = payload.targetLabelIndices as number[] | undefined;
          if (targetLabels && targetLabels.length > 0) {
            blockInts = tmpSession.computeBlockIntegrals(targetLabels);
          }
          self.postMessage({
            id,
            ok: true,
            result: {
              elapsedMs,
              numNodes: loaded.numNodes,
              numElements: loaded.numElements,
              fieldMin: field.min,
              fieldMax: field.max,
              circuits: loaded.circuits,
              airGaps: loaded.airGaps,
              blockIntegrals: blockInts,
            },
          });
        } finally {
          tmpSession.delete();
        }
        break;
      }

      default:
        throw new Error(`Unknown worker request type: ${type}`);
    }
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
