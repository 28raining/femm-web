import type {
  AirGapResult,
  FemmDocument,
  FieldPlotData,
  LinePlotResult,
  MeshPreviewData,
  PhysicsType,
  PointValues,
  SolutionSummary,
  VectorFieldData,
} from "./femm/types";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  onProgress?: (line: string) => void;
}

class WorkerHandle {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();

  constructor() {
    this.worker = new Worker(new URL("../workers/femm-worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = (ev: MessageEvent) => {
      const data = ev.data;
      const req = this.pending.get(data.id);
      if (!req) return;
      if (data.progressLog !== undefined) {
        req.onProgress?.(data.progressLog);
        return;
      }
      this.pending.delete(data.id);
      if (data.ok) {
        req.resolve(data.result);
      } else {
        req.reject(new Error(data.error || "Worker error"));
      }
    };
    this.worker.onerror = (ev) => {
      const err = new Error(ev.message || "Web Worker crashed");
      for (const req of this.pending.values()) req.reject(err);
      this.pending.clear();
    };
  }

  call<T>(
    type: string,
    payload: Record<string, unknown> = {},
    onProgress?: (line: string) => void
  ): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        onProgress,
      });
      this.worker.postMessage({ id, type, payload });
    });
  }

  terminate() {
    for (const req of this.pending.values()) {
      req.reject(new Error("Operation cancelled"));
    }
    this.pending.clear();
    this.worker.terminate();
  }
}

export interface SolveResponse {
  summary: SolutionSummary;
  field: FieldPlotData;
  vectors: VectorFieldData;
  solutionText: string;
  elapsedMs: number;
  logs: string[];
}

export interface SweepStepOutput {
  stepIndex: number;
  paramValue: number;
  elapsedMs: number;
  numNodes: number;
  numElements: number;
  fieldMin: number;
  fieldMax: number;
  circuits: Array<Record<string, unknown>>;
  airGaps: AirGapResult[];
  blockIntegrals: Record<string, unknown> | null;
}

class FemmEngineClient {
  private primary: WorkerHandle | null = null;

  private getPrimary(): WorkerHandle {
    if (!this.primary) {
      this.primary = new WorkerHandle();
    }
    return this.primary;
  }

  cancelPrimary() {
    if (this.primary) {
      this.primary.terminate();
      this.primary = null;
    }
  }

  getVersionInfo() {
    return this.getPrimary().call<{ version: string; build: string }>("getVersionInfo");
  }

  parseDocument(physics: PhysicsType, text: string) {
    return this.getPrimary().call<{ ok: boolean; doc?: FemmDocument; error?: string }>(
      "parseDocument",
      { physics, text }
    );
  }

  serializeDocument(physics: PhysicsType, doc: FemmDocument) {
    return this.getPrimary().call<{ ok: boolean; text?: string; error?: string }>(
      "serializeDocument",
      { physics, doc }
    );
  }

  enforcePSLG(physics: PhysicsType, text: string) {
    return this.getPrimary().call<{ ok: boolean; text?: string; error?: string }>(
      "enforcePSLG",
      { physics, text }
    );
  }

  importDXF(physics: PhysicsType, text: string, dxf: string, tolerance = -1) {
    return this.getPrimary().call<{ ok: boolean; text?: string; error?: string }>(
      "importDXF",
      { physics, text, dxf, tolerance }
    );
  }

  exportDXF(physics: PhysicsType, text: string) {
    return this.getPrimary().call<{ ok: boolean; dxf?: string; error?: string }>(
      "exportDXF",
      { physics, text }
    );
  }

  createOpenBoundary(
    physics: PhysicsType,
    text: string,
    opts: {
      nLayers?: number;
      radius?: number;
      cx?: number;
      cy?: number;
      bcType?: number;
      useAuto?: boolean;
    } = {}
  ) {
    return this.getPrimary().call<{ ok: boolean; text?: string; error?: string }>(
      "createOpenBoundary",
      { physics, text, ...opts }
    );
  }

  meshPreview(physics: PhysicsType, text: string) {
    return this.getPrimary().call<
      ({ ok: true } & MeshPreviewData) | { ok: false; error: string }
    >("meshPreview", { physics, text });
  }

  solve(
    physics: PhysicsType,
    text: string,
    fieldKey: string,
    onProgress?: (line: string) => void
  ) {
    return this.getPrimary().call<SolveResponse>(
      "solve",
      { physics, text, fieldKey },
      onProgress
    );
  }

  loadSolution(physics: PhysicsType, solutionText: string, fieldKey: string) {
    return this.getPrimary().call<{
      summary: SolutionSummary;
      field: FieldPlotData;
      vectors: VectorFieldData;
    }>("loadSolution", { physics, solutionText, fieldKey });
  }

  getFieldValues(fieldKey: string, phaseDeg = 0) {
    return this.getPrimary().call<FieldPlotData>("getFieldValues", { fieldKey, phaseDeg });
  }

  getVectorField(maxArrows = 1200, phaseDeg = 0) {
    return this.getPrimary().call<VectorFieldData>("getVectorField", { maxArrows, phaseDeg });
  }

  getPointValues(x: number, y: number) {
    return this.getPrimary().call<PointValues>("getPointValues", { x, y });
  }

  computeBlockIntegrals(labelIndices: number[]) {
    return this.getPrimary().call<Record<string, unknown>>("computeBlockIntegrals", {
      labelIndices,
    });
  }

  computeLinePlot(
    points: Array<{ x: number; y: number }>,
    plotType: number,
    numSamples = 200
  ) {
    return this.getPrimary().call<LinePlotResult>("computeLinePlot", {
      points,
      plotType,
      numSamples,
    });
  }

  computeGapPlot(ageIdx: number, plotType: number, numSamples = 240) {
    return this.getPrimary().call<{
      ok: boolean;
      angles?: Float64Array;
      values?: Float64Array;
    }>("computeGapPlot", { ageIdx, plotType, numSamples });
  }

  /**
   * Executes a multi-step parametric or rotor-angle sweep in parallel across
   * an isolated pool of Web Workers.
   */
  async runParallelSweep(
    steps: Array<{
      stepIndex: number;
      paramValue: number;
      physics: PhysicsType;
      doc: FemmDocument;
      targetLabelIndices?: number[];
    }>,
    onStepComplete: (res: SweepStepOutput, completedCount: number, total: number) => void,
    signal?: AbortSignal
  ): Promise<SweepStepOutput[]> {
    const hw = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
    const concurrency = Math.max(1, Math.min(steps.length, Math.min(6, Math.max(2, hw - 1))));
    const workers = Array.from({ length: concurrency }, () => new WorkerHandle());
    const results: SweepStepOutput[] = new Array(steps.length);
    let cursor = 0;
    let completed = 0;

    const cleanup = () => {
      for (const w of workers) w.terminate();
    };

    if (signal) {
      signal.addEventListener("abort", cleanup, { once: true });
    }

    try {
      const workerLoop = async (w: WorkerHandle) => {
        while (cursor < steps.length) {
          if (signal?.aborted) throw new Error("Sweep cancelled");
          const myIdx = cursor++;
          const step = steps[myIdx];
          const res = await w.call<Omit<SweepStepOutput, "stepIndex" | "paramValue">>(
            "solveSweepStep",
            {
              physics: step.physics,
              doc: step.doc,
              targetLabelIndices: step.targetLabelIndices ?? [],
            }
          );
          const full: SweepStepOutput = {
            stepIndex: step.stepIndex,
            paramValue: step.paramValue,
            ...res,
          };
          results[myIdx] = full;
          completed += 1;
          onStepComplete(full, completed, steps.length);
        }
      };

      await Promise.all(workers.map((w) => workerLoop(w)));
      return results;
    } finally {
      if (signal) signal.removeEventListener("abort", cleanup);
      cleanup();
    }
  }
}

export const femmEngine = new FemmEngineClient();
