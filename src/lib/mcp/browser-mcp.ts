"use client";

import { withBasePath } from "@/lib/base-path";
import { rotateGroup } from "@/lib/femm/geometry";
import {
  DEFAULT_MOTOR_PARAMS,
  generateBusbarCurrentDocument,
  generateCoaxCapacitorDocument,
  generateSpmMotorDocument,
  generateThermalHeatsinkDocument,
  type MotorParams,
} from "@/lib/femm/motor-generator";
import {
  PHYSICS_META,
  type CurrCircuit,
  type ElecCircuit,
  type FemmArc,
  type FemmBlockLabel,
  type FemmDocument,
  type FemmNode,
  type FemmSegment,
  type MagBoundary,
  type MagCircuit,
  type PhysicsType,
} from "@/lib/femm/types";
import { detectPhysicsFromFilename } from "@/lib/storage";
import {
  useWorkspaceStore,
  type ColormapId,
  type ViewMode,
} from "@/lib/store/workspace-store";
import { femmEngine, type SweepStepOutput } from "@/lib/worker-pool";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface WebMcpModelContext {
  registerTool?: (tool: {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    execute: (args: Record<string, unknown>) => Promise<unknown>;
  }) => void;
  unregisterTool?: (name: string) => void;
  provideContext?: (ctx: {
    tools: Array<{
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
      execute: (args: Record<string, unknown>) => Promise<unknown>;
    }>;
  }) => void;
}

export interface FemmBrowserMcpApi {
  version: string;
  webMcpSupported: boolean;
  listTools: () => McpToolDefinition[];
  callTool: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
  // Direct convenience methods for browser automation / DevTools / Playwright MCP
  getState: () => Promise<unknown>;
  loadExample: (file: string, solve?: boolean) => Promise<unknown>;
  loadFile: (filename: string, content: string, physics?: PhysicsType) => Promise<unknown>;
  generateMotor: (params?: Partial<MotorParams>, solve?: boolean) => Promise<unknown>;
  generateTemplate: (
    kind: "coax_capacitor" | "thermal_slot" | "busbar_current",
    params?: Record<string, number>,
    solve?: boolean
  ) => Promise<unknown>;
  editGeometry: (args: Record<string, unknown>) => Promise<unknown>;
  setCircuit: (args: Record<string, unknown>) => Promise<unknown>;
  mesh: () => Promise<unknown>;
  solve: () => Promise<unknown>;
  probePoint: (x: number, y: number) => Promise<unknown>;
  getBlockIntegrals: (args?: Record<string, unknown>) => Promise<unknown>;
  evaluateContour: (
    points: Array<{ x: number; y: number }>,
    plotType?: number
  ) => Promise<unknown>;
  runSweep: (args: Record<string, unknown>) => Promise<unknown>;
  setView: (args: Record<string, unknown>) => Promise<unknown>;
  exportModel: (format?: "native" | "dxf" | "solution") => Promise<unknown>;
}

declare global {
  interface Window {
    femm?: FemmBrowserMcpApi;
  }
  interface Navigator {
    modelContext?: WebMcpModelContext;
  }
}

export const BUNDLED_EXAMPLES: Array<{ file: string; physics: PhysicsType; label: string }> = [
  { file: "my_SPM_motor_AGB.fem", physics: 0, label: "SPM Motor (Air-Gap Sliding Band)" },
  { file: "demo2.fem", physics: 0, label: "C-Core Actuator & Coil" },
  { file: "magnetostatic.fem", physics: 0, label: "Magnetostatic Reference" },
  { file: "iabc.fem", physics: 0, label: "Open Boundary (IABC) Coil" },
  { file: "bdemo1.fee", physics: 1, label: "Parallel Conductors (Electrostatics)" },
  { file: "bdemo2.fee", physics: 1, label: "Axisymmetric Insulator (Electrostatics)" },
  { file: "b_periodic.fee", physics: 1, label: "Periodic Electrostatic Array" },
  { file: "htutor.feh", physics: 2, label: "Thermal Conduction Tutorial" },
  { file: "hdemo2.feh", physics: 2, label: "Convection & Radiation Wall" },
  { file: "cdemo1.fec", physics: 3, label: "AC Conduction & Dielectric Loss" },
  { file: "cdemo2.fec", physics: 3, label: "Current Crowding Bend" },
];

export const FEMM_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "femm_get_state",
    description:
      "Return the active FEMM 5.0 project metadata, physics type, geometry counts, materials, circuits, boundaries, mesh status, and current solution summary (air-gap torque/energy, circuit flux/inductance/charge/current, and field range).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "femm_load_example",
    description:
      "Load one of the 11 bundled upstream FEMM 5.0 examples (e.g. 'my_SPM_motor_AGB.fem', 'bdemo1.fee', 'htutor.feh', 'cdemo2.fec'). Optionally solve immediately.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          description: "Example filename",
          enum: BUNDLED_EXAMPLES.map((e) => e.file),
        },
        solve: {
          type: "boolean",
          description: "If true, immediately solve after loading",
        },
      },
      required: ["file"],
    },
  },
  {
    name: "femm_load_file",
    description:
      "Load raw native FEMM model text (.fem, .fee, .feh, .fec), solution file (.ans, .res, .anh, .anc), or .dxf CAD text into the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        filename: { type: "string", description: "Filename with extension (e.g. motor.fem or part.dxf)" },
        content: { type: "string", description: "Full UTF-8 text content of the file" },
        physics: {
          type: "integer",
          enum: [0, 1, 2, 3],
          description: "Optional physics override (0=Magnetics, 1=Electrostatics, 2=Heat, 3=Current)",
        },
      },
      required: ["filename", "content"],
    },
  },
  {
    name: "femm_generate_motor",
    description:
      "Generate a parametric 3-phase Surface Permanent Magnet (SPM/BLDC/PMSM) motor with M-19 nonlinear steel, NdFeB N42 magnets, 3-phase windings, and a 360-degree Air-Gap Sliding Band.",
    inputSchema: {
      type: "object",
      properties: {
        statorOR: { type: "number", description: "Stator outer radius (mm), default 55" },
        statorIR: { type: "number", description: "Stator inner bore radius (mm), default 32" },
        slotDepth: { type: "number", description: "Stator slot depth (mm), default 14" },
        numSlots: { type: "integer", description: "Number of stator slots (e.g. 12, 18, 24), default 12" },
        toothRatio: { type: "number", description: "Tooth width ratio (0.35..0.65), default 0.48" },
        numPoles: { type: "integer", description: "Number of rotor poles (even, e.g. 8, 10, 12), default 8" },
        airgap: { type: "number", description: "Mechanical airgap (mm), default 1.0" },
        magThick: { type: "number", description: "Permanent magnet radial thickness (mm), default 3.5" },
        magArcFrac: { type: "number", description: "Magnet pole-arc fraction (0.55..0.95), default 0.82" },
        shaftR: { type: "number", description: "Rotor shaft radius (mm), default 12" },
        stackDepth: { type: "number", description: "Axial stack length (mm), default 50" },
        turnsPerSlot: { type: "integer", description: "Series turns per slot, default 24" },
        phaseAmps: { type: "number", description: "Peak phase current (A); set 0 for cogging torque, default 12" },
        elecAngleDeg: { type: "number", description: "Electrical phase angle (deg), default 270" },
        solve: { type: "boolean", description: "If true, immediately solve after generating" },
      },
    },
  },
  {
    name: "femm_generate_template",
    description:
      "Generate a parametric multi-physics starter model for Electrostatics (coax_capacitor), Heat Flow (thermal_slot), or Current Flow (busbar_current).",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["coax_capacitor", "thermal_slot", "busbar_current"],
        },
        params: {
          type: "object",
          description:
            "Optional numeric overrides: coax_capacitor {innerR, outerR, voltage, permittivity}; thermal_slot {heatPowerDensity, convH, ambientK}; busbar_current {voltage}.",
        },
        solve: { type: "boolean", description: "If true, immediately solve after generating" },
      },
      required: ["kind"],
    },
  },
  {
    name: "femm_edit_geometry",
    description:
      "Modify the active FEMM document: append nodes, segments, arcs, or block labels; update problem settings (depth, frequency, precision, problemType, lengthUnits); or run enforcePSLG / createOpenBoundary.",
    inputSchema: {
      type: "object",
      properties: {
        addNodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              x: { type: "number" },
              y: { type: "number" },
              inGroup: { type: "integer" },
              boundaryMarker: { type: "string" },
            },
            required: ["x", "y"],
          },
        },
        addSegments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              n0: { type: "integer" },
              n1: { type: "integer" },
              boundaryMarker: { type: "string" },
              inConductor: { type: "string" },
              inGroup: { type: "integer" },
            },
            required: ["n0", "n1"],
          },
        },
        addArcs: {
          type: "array",
          items: {
            type: "object",
            properties: {
              n0: { type: "integer" },
              n1: { type: "integer" },
              arcLength: { type: "number" },
              maxSideLength: { type: "number" },
              boundaryMarker: { type: "string" },
              inConductor: { type: "string" },
              inGroup: { type: "integer" },
            },
            required: ["n0", "n1", "arcLength"],
          },
        },
        addBlockLabels: {
          type: "array",
          items: {
            type: "object",
            properties: {
              x: { type: "number" },
              y: { type: "number" },
              blockType: { type: "string" },
              inCircuit: { type: "string" },
              turns: { type: "integer" },
              magDir: { type: "number" },
              inGroup: { type: "integer" },
              maxArea: { type: "number" },
            },
            required: ["x", "y", "blockType"],
          },
        },
        problemSettings: {
          type: "object",
          properties: {
            depth: { type: "number" },
            frequency: { type: "number" },
            precision: { type: "number" },
            problemType: { type: "integer", enum: [0, 1] },
            lengthUnits: { type: "integer", enum: [0, 1, 2, 3, 4, 5] },
          },
        },
        enforcePSLG: { type: "boolean" },
        createOpenBoundary: {
          type: "object",
          properties: {
            nLayers: { type: "integer" },
            radius: { type: "number" },
            cx: { type: "number" },
            cy: { type: "number" },
            bcType: { type: "integer" },
            useAuto: { type: "boolean" },
          },
        },
      },
    },
  },
  {
    name: "femm_set_circuit",
    description:
      "Update a circuit current (Magnetics) or conductor voltage/charge (Electrostatics / Current Flow) by circuit/conductor name.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Existing circuit or conductor name (e.g. 'Phase A', 'A', 'Inner Core')" },
        ampsRe: { type: "number", description: "Magnetics real current (A)" },
        ampsIm: { type: "number", description: "Magnetics imaginary current (A)" },
        voltage: { type: "number", description: "Electrostatics / Current Flow voltage (V)" },
        charge: { type: "number", description: "Electrostatics total charge (C)" },
      },
      required: ["name"],
    },
  },
  {
    name: "femm_mesh",
    description: "Generate the finite element triangular mesh using upstream FEMM 5.0 Tangle and display it in Mesh view.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "femm_solve",
    description:
      "Run the upstream FEMM 5.0 WebAssembly finite element solver (fkn/belasolv/hsolv/csolv) in a Web Worker, switch to Solution view, and return numerical summary results.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "femm_probe_point",
    description:
      "Evaluate exact field quantities at world coordinates (x, y) in the active solved model (|B|, Bx, By, |H|, A, V, |E|, |D|, T, |F|, |J|).",
    inputSchema: {
      type: "object",
      properties: {
        x: { type: "number" },
        y: { type: "number" },
      },
      required: ["x", "y"],
    },
  },
  {
    name: "femm_block_integrals",
    description:
      "Compute upstream FEMM 5.0 block integrals (torque, force, energy, coenergy, hysteresis/eddy losses, total current, area, volume) over selected block label indices, group number, or material name.",
    inputSchema: {
      type: "object",
      properties: {
        labelIndices: { type: "array", items: { type: "integer" } },
        group: { type: "integer", description: "Select all blocks belonging to this group ID" },
        material: { type: "string", description: "Select all blocks matching this material name" },
      },
    },
  },
  {
    name: "femm_contour_integral",
    description:
      "Evaluate a polyline contour in the active solved model and return line integrals plus sampled XY field values.",
    inputSchema: {
      type: "object",
      properties: {
        points: {
          type: "array",
          minItems: 2,
          items: {
            type: "object",
            properties: { x: { type: "number" }, y: { type: "number" } },
            required: ["x", "y"],
          },
        },
        plotType: { type: "integer", description: "FEMM line plot quantity ID (default 1)" },
      },
      required: ["points"],
    },
  },
  {
    name: "femm_run_sweep",
    description:
      "Run a parallel multi-worker parametric sweep across browser CPU cores (air-gap sliding-band angle torque, cogging torque, group rotation, or circuit current sweep) and return per-step metrics plus summary stats.",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["airgap_angle", "cogging", "circuit_amps", "group_rotate"],
          description: "Sweep type",
        },
        start: { type: "number", description: "Start value (deg or A)" },
        end: { type: "number", description: "End value (deg or A)" },
        steps: { type: "integer", description: "Number of sweep points (2..72)" },
        targetName: { type: "string", description: "Air-gap boundary name or circuit name" },
        group: { type: "integer", description: "Rotor group ID for group_rotate mode" },
      },
      required: ["mode", "start", "end", "steps"],
    },
  },
  {
    name: "femm_set_view",
    description:
      "Control the interactive WebGL2 viewport display mode, field quantity, colormap, contours, vectors, region fills, and AC phase angle.",
    inputSchema: {
      type: "object",
      properties: {
        viewMode: { type: "string", enum: ["preprocess", "mesh", "solution"] },
        fieldKey: { type: "string", description: "Field key such as Bmag, Bx, By, Hmag, Jmag, A, V, Emag, T, Fmag" },
        colormap: { type: "string", enum: ["turbo", "viridis", "inferno", "femm", "coolwarm"] },
        showDensity: { type: "boolean" },
        showContours: { type: "boolean" },
        numContours: { type: "integer" },
        showMeshOverlay: { type: "boolean" },
        showVectors: { type: "boolean" },
        showRegionFills: { type: "boolean" },
        showLabelsOverlay: { type: "boolean" },
        phaseDeg: { type: "number" },
      },
    },
  },
  {
    name: "femm_export_model",
    description:
      "Export the current model as native FEMM text (.fem/.fee/.feh/.fec), DXF CAD text, or the active solution file (.ans/.res/.anh/.anc).",
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["native", "dxf", "solution"], default: "native" },
      },
    },
  },
];

function summarizeWorkspace() {
  const s = useWorkspaceStore.getState();
  const meta = PHYSICS_META[s.doc.physics];
  return {
    projectId: s.projectId,
    projectName: s.projectName,
    femmVersion: s.femmVersion,
    physics: s.doc.physics,
    physicsName: meta.name,
    viewMode: s.viewMode,
    problem: {
      problemType: s.doc.problemType === 0 ? "planar" : "axisymmetric",
      lengthUnits: s.doc.lengthUnits,
      depth: s.doc.depth,
      frequency: s.doc.frequency ?? 0,
      precision: s.doc.precision,
    },
    counts: {
      nodes: s.doc.nodes.length,
      segments: s.doc.segments.length,
      arcs: s.doc.arcs.length,
      blockLabels: s.doc.blockLabels.length,
      materials: s.doc.materials.length,
      boundaries: s.doc.boundaries.length,
      circuits: s.doc.circuits.length,
    },
    materials: s.doc.materials.map((m) => m.name),
    boundaries: s.doc.boundaries.map((b) => ({ name: b.name, format: b.format })),
    circuits: s.doc.circuits,
    mesh: s.mesh
      ? { numNodes: s.mesh.numNodes, numElements: s.mesh.numElements }
      : null,
    solution: s.solution
      ? {
          numNodes: s.solution.numNodes,
          numElements: s.solution.numElements,
          fieldKey: s.fieldKey,
          fieldMin: s.fieldData?.min ?? null,
          fieldMax: s.fieldData?.max ?? null,
          fieldUnit: s.fieldData?.unit ?? null,
          airGaps: s.solution.airGaps,
          circuits: s.solution.circuits,
          lastSolveMs: s.lastSolveMs,
        }
      : null,
  };
}

async function executeTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const store = useWorkspaceStore.getState();

  switch (name) {
    case "femm_get_state":
      return summarizeWorkspace();

    case "femm_load_example": {
      const file = String(args.file ?? "");
      const ex = BUNDLED_EXAMPLES.find((e) => e.file === file);
      if (!ex) {
        throw new Error(
          `Unknown example "${file}". Available: ${BUNDLED_EXAMPLES.map((e) => e.file).join(", ")}`
        );
      }
      const resp = await fetch(withBasePath(`/femm-data/examples/${ex.file}`));
      if (!resp.ok) throw new Error(`Failed to fetch example ${ex.file}: HTTP ${resp.status}`);
      const text = await resp.text();
      await useWorkspaceStore.getState().loadRawFile(ex.physics, ex.file, text, false);
      if (args.solve) {
        await useWorkspaceStore.getState().runSolve();
      }
      return summarizeWorkspace();
    }

    case "femm_load_file": {
      const filename = String(args.filename ?? "model.fem");
      const content = String(args.content ?? "");
      if (filename.toLowerCase().endsWith(".dxf")) {
        await useWorkspaceStore.getState().importDxfText(content);
        return summarizeWorkspace();
      }
      const detected = detectPhysicsFromFilename(filename);
      const physics =
        typeof args.physics === "number"
          ? (args.physics as PhysicsType)
          : detected?.physics ?? 0;
      const isSolution = detected?.isSolution ?? false;
      await useWorkspaceStore.getState().loadRawFile(physics, filename, content, isSolution);
      return summarizeWorkspace();
    }

    case "femm_generate_motor": {
      const params: MotorParams = {
        ...DEFAULT_MOTOR_PARAMS,
        ...(args as Partial<MotorParams>),
      };
      const doc = generateSpmMotorDocument(params);
      useWorkspaceStore
        .getState()
        .loadDocument(doc, `SPM Motor ${params.numSlots}S-${params.numPoles}P`);
      if (args.solve) {
        await useWorkspaceStore.getState().runSolve();
      }
      return summarizeWorkspace();
    }

    case "femm_generate_template": {
      const kind = String(args.kind ?? "");
      const p = (args.params ?? {}) as Record<string, number>;
      let doc: FemmDocument;
      let label: string;
      if (kind === "coax_capacitor") {
        doc = generateCoaxCapacitorDocument(
          p.innerR ?? 5,
          p.outerR ?? 16,
          p.voltage ?? 1000,
          p.permittivity ?? 2.25
        );
        label = "Coaxial Cable Capacitor";
      } else if (kind === "thermal_slot") {
        doc = generateThermalHeatsinkDocument(
          p.heatPowerDensity ?? 2.5e6,
          p.convH ?? 45,
          p.ambientK ?? 300
        );
        label = "Stator Thermal Slot";
      } else if (kind === "busbar_current") {
        doc = generateBusbarCurrentDocument(p.voltage ?? 0.05);
        label = "L-Bend Copper Busbar";
      } else {
        throw new Error(`Unknown template kind "${kind}"`);
      }
      useWorkspaceStore.getState().loadDocument(doc, label);
      if (args.solve) {
        await useWorkspaceStore.getState().runSolve();
      }
      return summarizeWorkspace();
    }

    case "femm_edit_geometry": {
      const addNodes = Array.isArray(args.addNodes)
        ? (args.addNodes as Array<Partial<FemmNode> & { x: number; y: number }>)
        : [];
      const addSegments = Array.isArray(args.addSegments)
        ? (args.addSegments as Array<Partial<FemmSegment> & { n0: number; n1: number }>)
        : [];
      const addArcs = Array.isArray(args.addArcs)
        ? (args.addArcs as Array<Partial<FemmArc> & { n0: number; n1: number; arcLength: number }>)
        : [];
      const addBlockLabels = Array.isArray(args.addBlockLabels)
        ? (args.addBlockLabels as Array<
            Partial<FemmBlockLabel> & { x: number; y: number; blockType: string }
          >)
        : [];
      const ps = args.problemSettings as Record<string, number> | undefined;

      if (addNodes.length || addSegments.length || addArcs.length || addBlockLabels.length || ps) {
        useWorkspaceStore.getState().updateDoc((d) => ({
          ...d,
          ...(ps?.depth !== undefined ? { depth: ps.depth } : {}),
          ...(ps?.frequency !== undefined ? { frequency: ps.frequency } : {}),
          ...(ps?.precision !== undefined ? { precision: ps.precision } : {}),
          ...(ps?.problemType !== undefined ? { problemType: ps.problemType as 0 | 1 } : {}),
          ...(ps?.lengthUnits !== undefined ? { lengthUnits: ps.lengthUnits } : {}),
          nodes: [
            ...d.nodes,
            ...addNodes.map((n) => ({
              x: n.x,
              y: n.y,
              boundaryMarker: n.boundaryMarker ?? "",
              inConductor: n.inConductor ?? "",
              inGroup: n.inGroup ?? 0,
            })),
          ],
          segments: [
            ...d.segments,
            ...addSegments.map((s) => ({
              n0: s.n0,
              n1: s.n1,
              maxSideLength: s.maxSideLength ?? -1,
              boundaryMarker: s.boundaryMarker ?? "",
              inConductor: s.inConductor ?? "",
              inGroup: s.inGroup ?? 0,
              hidden: false,
            })),
          ],
          arcs: [
            ...d.arcs,
            ...addArcs.map((a) => ({
              n0: a.n0,
              n1: a.n1,
              arcLength: a.arcLength,
              maxSideLength: a.maxSideLength ?? 5,
              boundaryMarker: a.boundaryMarker ?? "",
              inConductor: a.inConductor ?? "",
              inGroup: a.inGroup ?? 0,
              hidden: false,
            })),
          ],
          blockLabels: [
            ...d.blockLabels,
            ...addBlockLabels.map((b) => ({
              x: b.x,
              y: b.y,
              blockType: b.blockType,
              maxArea: b.maxArea ?? 0,
              inCircuit: b.inCircuit ?? "<None>",
              magDir: b.magDir ?? 0,
              magDirFctn: b.magDirFctn ?? "",
              inGroup: b.inGroup ?? 0,
              turns: b.turns ?? 1,
              isExternal: false,
              isDefault: false,
            })),
          ],
        }));
      }

      if (args.enforcePSLG) {
        await useWorkspaceStore.getState().runEnforcePSLG();
      }
      if (args.createOpenBoundary && typeof args.createOpenBoundary === "object") {
        const abc = args.createOpenBoundary as Record<string, unknown>;
        await useWorkspaceStore.getState().runMakeABC({
          nLayers: Number(abc.nLayers ?? 7),
          radius: Number(abc.radius ?? 0),
          cx: Number(abc.cx ?? 0),
          cy: Number(abc.cy ?? 0),
          bcType: Number(abc.bcType ?? 0),
          useAuto: abc.useAuto !== false,
        });
      }
      return summarizeWorkspace();
    }

    case "femm_set_circuit": {
      const target = String(args.name ?? "");
      let matched = false;
      useWorkspaceStore.getState().updateDoc((d) => ({
        ...d,
        circuits: d.circuits.map((c) => {
          if (c.name !== target) return c;
          matched = true;
          if (d.physics === 0) {
            const mc = c as MagCircuit;
            return {
              ...mc,
              amps: {
                re: typeof args.ampsRe === "number" ? args.ampsRe : mc.amps.re,
                im: typeof args.ampsIm === "number" ? args.ampsIm : mc.amps.im,
              },
            };
          }
          if (d.physics === 1) {
            const ec = c as ElecCircuit;
            return {
              ...ec,
              v: typeof args.voltage === "number" ? args.voltage : ec.v,
              q: typeof args.charge === "number" ? args.charge : ec.q,
            };
          }
          if (d.physics === 3) {
            const cc = c as CurrCircuit;
            return {
              ...cc,
              vc: {
                re: typeof args.voltage === "number" ? args.voltage : cc.vc.re,
                im: cc.vc.im,
              },
            };
          }
          return c;
        }),
      }));
      if (!matched) {
        throw new Error(
          `Circuit/conductor "${target}" not found. Available: ${useWorkspaceStore
            .getState()
            .doc.circuits.map((c) => c.name)
            .join(", ")}`
        );
      }
      return summarizeWorkspace();
    }

    case "femm_mesh": {
      await store.runMeshPreview();
      const after = useWorkspaceStore.getState();
      if (after.errorMessage) throw new Error(after.errorMessage);
      return {
        numNodes: after.mesh?.numNodes ?? 0,
        numElements: after.mesh?.numElements ?? 0,
        statusMessage: after.statusMessage,
      };
    }

    case "femm_solve": {
      await store.runSolve();
      const after = useWorkspaceStore.getState();
      if (after.errorMessage) throw new Error(after.errorMessage);
      return summarizeWorkspace().solution;
    }

    case "femm_probe_point": {
      const x = Number(args.x);
      const y = Number(args.y);
      if (!useWorkspaceStore.getState().solution) {
        throw new Error("No active solution. Call femm_solve first.");
      }
      const res = await femmEngine.getPointValues(x, y);
      useWorkspaceStore.setState({ probeResult: res });
      return res;
    }

    case "femm_block_integrals": {
      const state = useWorkspaceStore.getState();
      if (!state.solution) throw new Error("No active solution. Call femm_solve first.");
      let indices: number[] = [];
      if (Array.isArray(args.labelIndices)) {
        indices = args.labelIndices.map(Number);
      } else if (typeof args.group === "number") {
        indices = state.solution.labels
          .filter((l) => l.inGroup === args.group)
          .map((l) => l.index);
      } else if (typeof args.material === "string") {
        const needle = args.material.toLowerCase();
        indices = state.solution.labels
          .filter((l) => l.material.toLowerCase() === needle)
          .map((l) => l.index);
      } else {
        indices = state.solution.labels
          .filter((l) => l.material !== "<No Mesh>" && l.material !== "<None>")
          .map((l) => l.index);
      }
      await state.setSelectedPostLabels(indices);
      return {
        labelIndices: indices,
        integrals: useWorkspaceStore.getState().blockIntegrals,
      };
    }

    case "femm_contour_integral": {
      const state = useWorkspaceStore.getState();
      if (!state.solution) throw new Error("No active solution. Call femm_solve first.");
      const points = (args.points as Array<{ x: number; y: number }>) ?? [];
      if (points.length < 2) throw new Error("Contour requires at least 2 points.");
      state.setContourPoints(points);
      const plotType = typeof args.plotType === "number" ? args.plotType : undefined;
      await useWorkspaceStore.getState().evaluateContour(plotType);
      const lp = useWorkspaceStore.getState().linePlot;
      return lp
        ? {
            integrals: lp.integrals,
            sampleCount: lp.dists.length,
            minVal: Math.min(...Array.from(lp.values)),
            maxVal: Math.max(...Array.from(lp.values)),
            distance: Array.from(lp.dists),
            values: Array.from(lp.values),
          }
        : null;
    }

    case "femm_run_sweep": {
      const state = useWorkspaceStore.getState();
      const doc = state.doc;
      const mode = String(args.mode ?? "airgap_angle");
      const start = Number(args.start ?? 0);
      const end = Number(args.end ?? 30);
      const steps = Math.max(2, Math.min(72, Math.round(Number(args.steps ?? 9))));
      const targetName = typeof args.targetName === "string" ? args.targetName : "";
      const group = typeof args.group === "number" ? args.group : 1;

      const jobs: Array<{ stepIndex: number; paramValue: number; physics: PhysicsType; doc: FemmDocument }> = [];
      for (let i = 0; i < steps; i++) {
        const val = start + ((end - start) * i) / (steps - 1);
        let modDoc: FemmDocument = doc;
        if (mode === "airgap_angle" || mode === "cogging") {
          modDoc = {
            ...doc,
            boundaries: doc.boundaries.map((b) => {
              if (doc.physics === 0 && (b as MagBoundary).format >= 6) {
                if (!targetName || b.name === targetName) {
                  return { ...(b as MagBoundary), innerAngle: val };
                }
              }
              return b;
            }),
            circuits:
              mode === "cogging" && doc.physics === 0
                ? doc.circuits.map((c) => ({ ...(c as MagCircuit), amps: { re: 0, im: 0 } }))
                : doc.circuits,
          };
        } else if (mode === "group_rotate") {
          modDoc = rotateGroup(doc, group, val);
        } else if (mode === "circuit_amps" && doc.physics === 0) {
          modDoc = {
            ...doc,
            circuits: doc.circuits.map((c) =>
              !targetName || c.name === targetName
                ? { ...(c as MagCircuit), amps: { re: val, im: 0 } }
                : c
            ),
          };
        }
        jobs.push({ stepIndex: i, paramValue: val, physics: modDoc.physics, doc: modDoc });
      }

      const results: SweepStepOutput[] = await femmEngine.runParallelSweep(jobs, () => {});
      const torques = results
        .map((r) => r.airGaps?.[0]?.torque)
        .filter((t): t is number => typeof t === "number" && Number.isFinite(t));

      const stats =
        torques.length > 0
          ? {
              minTorque: Math.min(...torques),
              maxTorque: Math.max(...torques),
              avgTorque: torques.reduce((a, b) => a + b, 0) / torques.length,
              peakToPeakTorque: Math.max(...torques) - Math.min(...torques),
            }
          : null;

      return {
        mode,
        steps: results.map((r) => ({
          stepIndex: r.stepIndex,
          paramValue: r.paramValue,
          elapsedMs: r.elapsedMs,
          numNodes: r.numNodes,
          numElements: r.numElements,
          fieldMin: r.fieldMin,
          fieldMax: r.fieldMax,
          airGaps: r.airGaps,
          circuits: r.circuits,
        })),
        stats,
      };
    }

    case "femm_set_view": {
      const s = useWorkspaceStore.getState();
      if (typeof args.viewMode === "string") {
        s.setViewMode(args.viewMode as ViewMode);
      }
      const plotUpdates: Record<string, unknown> = {};
      for (const k of [
        "colormap",
        "showDensity",
        "showContours",
        "numContours",
        "showMeshOverlay",
        "showVectors",
      ]) {
        if (args[k] !== undefined) plotUpdates[k] = args[k];
      }
      if (Object.keys(plotUpdates).length > 0) {
        s.setPlotOptions(plotUpdates as Partial<{ colormap: ColormapId; showDensity: boolean; showContours: boolean; numContours: number; showMeshOverlay: boolean; showVectors: boolean }>);
      }
      const snapUpdates: Record<string, unknown> = {};
      for (const k of ["showRegionFills", "showLabelsOverlay"]) {
        if (args[k] !== undefined) snapUpdates[k] = args[k];
      }
      if (Object.keys(snapUpdates).length > 0) {
        s.setSnapOptions(snapUpdates as Partial<{ showRegionFills: boolean; showLabelsOverlay: boolean }>);
      }
      if (typeof args.fieldKey === "string" || typeof args.phaseDeg === "number") {
        await useWorkspaceStore
          .getState()
          .switchField(
            typeof args.fieldKey === "string" ? args.fieldKey : useWorkspaceStore.getState().fieldKey,
            typeof args.phaseDeg === "number" ? args.phaseDeg : undefined
          );
      }
      return summarizeWorkspace();
    }

    case "femm_export_model": {
      const format = String(args.format ?? "native");
      const s = useWorkspaceStore.getState();
      const meta = PHYSICS_META[s.doc.physics];
      if (format === "solution") {
        if (!s.solutionText) throw new Error("No solved results available to export.");
        return { format, ext: meta.resultsExt, content: s.solutionText };
      }
      const ser = await femmEngine.serializeDocument(s.doc.physics, s.doc);
      if (!ser.ok || !ser.text) throw new Error(ser.error || "Serialization failed");
      if (format === "dxf") {
        const res = await femmEngine.exportDXF(s.doc.physics, ser.text);
        if (!res.ok || !res.dxf) throw new Error(res.error || "DXF export failed");
        return { format: "dxf", ext: ".dxf", content: res.dxf };
      }
      return { format: "native", ext: meta.ext, content: ser.text };
    }

    default:
      throw new Error(`Unknown FEMM MCP tool "${name}"`);
  }
}

export function installBrowserMcp(): () => void {
  if (typeof window === "undefined") return () => {};

  const mc = navigator.modelContext;
  const webMcpSupported = Boolean(mc && (mc.registerTool || mc.provideContext));

  const api: FemmBrowserMcpApi = {
    version: "1.0.0",
    webMcpSupported,
    listTools: () => FEMM_MCP_TOOLS,
    callTool: (name, args) => executeTool(name, args),
    getState: () => executeTool("femm_get_state"),
    loadExample: (file, solve) => executeTool("femm_load_example", { file, solve }),
    loadFile: (filename, content, physics) =>
      executeTool("femm_load_file", { filename, content, physics }),
    generateMotor: (params, solve) =>
      executeTool("femm_generate_motor", { ...(params ?? {}), solve }),
    generateTemplate: (kind, params, solve) =>
      executeTool("femm_generate_template", { kind, params, solve }),
    editGeometry: (args) => executeTool("femm_edit_geometry", args),
    setCircuit: (args) => executeTool("femm_set_circuit", args),
    mesh: () => executeTool("femm_mesh"),
    solve: () => executeTool("femm_solve"),
    probePoint: (x, y) => executeTool("femm_probe_point", { x, y }),
    getBlockIntegrals: (args) => executeTool("femm_block_integrals", args),
    evaluateContour: (points, plotType) =>
      executeTool("femm_contour_integral", { points, plotType }),
    runSweep: (args) => executeTool("femm_run_sweep", args),
    setView: (args) => executeTool("femm_set_view", args),
    exportModel: (format = "native") => executeTool("femm_export_model", { format }),
  };

  window.femm = api;

  const registeredNames: string[] = [];
  if (mc) {
    try {
      if (typeof mc.provideContext === "function") {
        mc.provideContext({
          tools: FEMM_MCP_TOOLS.map((t) => ({
            ...t,
            execute: (toolArgs) => executeTool(t.name, toolArgs),
          })),
        });
      } else if (typeof mc.registerTool === "function") {
        for (const t of FEMM_MCP_TOOLS) {
          try {
            mc.registerTool({
              ...t,
              execute: (toolArgs) => executeTool(t.name, toolArgs),
            });
            registeredNames.push(t.name);
          } catch {
            // Ignore duplicate registration across hot reloads
          }
        }
      }
    } catch {
      // Ignore WebMCP host mismatch
    }
  }

  return () => {
    if (mc && typeof mc.unregisterTool === "function") {
      for (const name of registeredNames) {
        try {
          mc.unregisterTool(name);
        } catch {
          // ignore
        }
      }
    }
  };
}
