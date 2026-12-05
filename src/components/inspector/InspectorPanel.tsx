"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  Check,
  Copy,
  Crosshair,
  Download,
  Gauge,
  Layers,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  LENGTH_UNITS,
  PHYSICS_META,
  type AnyBoundary,
  type AnyCircuit,
  type MagBoundary,
  type MagCircuit,
  type PhysicsType,
  type PointValues,
} from "@/lib/femm/types";
import { parseCommittedNumber } from "@/lib/number-input";
import { downloadTextFile } from "@/lib/storage";
import { useWorkspaceStore, type ColormapId } from "@/lib/store/workspace-store";
import { femmEngine } from "@/lib/worker-pool";

function fmt(v: unknown, digits = 4): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1e4 || a < 1e-3) return v.toExponential(digits - 1);
  return v.toPrecision(digits);
}

function fmtComplex(v: unknown, scale = 1, digits = 4): string {
  if (typeof v === "number") return fmt(v * scale, digits);
  if (v && typeof v === "object" && "re" in v && "im" in v) {
    const re = Number((v as { re: unknown }).re) * scale;
    const im = Number((v as { im: unknown }).im) * scale;
    if (!Number.isFinite(re) || !Number.isFinite(im)) return "—";
    if (Math.abs(im) <= 1e-12 * Math.max(1, Math.abs(re))) return fmt(re, digits);
    const sign = im >= 0 ? " + j" : " - j";
    return `${fmt(re, digits)}${sign}${fmt(Math.abs(im), digits)}`;
  }
  return "—";
}

function buildProbeRows(
  physics: PhysicsType,
  problemType: number,
  pv: PointValues
): Array<{ label: string; value: string; unit: string }> {
  const c1 = problemType === 1 ? "r" : "x";
  const c2 = problemType === 1 ? "z" : "y";

  if (physics === 0) {
    const rows: Array<{ label: string; value: string; unit: string }> = [
      { label: "|B|", value: fmt(pv.Bmag), unit: "T" },
      { label: `B${c1}`, value: fmtComplex(pv.Bx), unit: "T" },
      { label: `B${c2}`, value: fmtComplex(pv.By), unit: "T" },
      { label: "|H|", value: fmt(pv.Hmag), unit: "A/m" },
      { label: `H${c1}`, value: fmtComplex(pv.Hx), unit: "A/m" },
      { label: `H${c2}`, value: fmtComplex(pv.Hy), unit: "A/m" },
      { label: problemType === 1 ? "2πr·A" : "Az", value: fmtComplex(pv.A), unit: problemType === 1 ? "Wb" : "Wb/m" },
      { label: `μ${c1}`, value: fmtComplex(pv.muX), unit: "" },
      { label: `μ${c2}`, value: fmtComplex(pv.muY), unit: "" },
      { label: "Je", value: fmtComplex(pv.Je, 1e-6), unit: "MA/m²" },
      { label: "Js", value: fmtComplex(pv.Js, 1e-6), unit: "MA/m²" },
      { label: "Energy", value: fmt(pv.energy), unit: "J/m³" },
    ];
    if (typeof pv.Ph === "number" && Math.abs(pv.Ph) > 0) {
      rows.push({ label: "Ph (hyst)", value: fmt(pv.Ph), unit: "W/m³" });
    }
    if (typeof pv.Pe === "number" && Math.abs(pv.Pe) > 0) {
      rows.push({ label: "Pe (eddy)", value: fmt(pv.Pe), unit: "W/m³" });
    }
    return rows;
  }

  if (physics === 1) {
    return [
      { label: "V", value: fmt(pv.V), unit: "V" },
      { label: "|E|", value: fmt(pv.Emag), unit: "V/m" },
      { label: `E${c1}`, value: fmt(pv.Ex), unit: "V/m" },
      { label: `E${c2}`, value: fmt(pv.Ey), unit: "V/m" },
      { label: "|D|", value: fmt(pv.Dmag), unit: "C/m²" },
      { label: `D${c1}`, value: fmt(pv.Dx), unit: "C/m²" },
      { label: `D${c2}`, value: fmt(pv.Dy), unit: "C/m²" },
      { label: `ε${c1}`, value: fmt(pv.ex), unit: "" },
      { label: `ε${c2}`, value: fmt(pv.ey), unit: "" },
      { label: "Energy", value: fmt(pv.energy), unit: "J/m³" },
    ];
  }

  if (physics === 2) {
    return [
      { label: "T", value: fmt(pv.T), unit: "K" },
      { label: "|F|", value: fmt(pv.Fmag), unit: "W/m²" },
      { label: `F${c1}`, value: fmt(pv.Fx), unit: "W/m²" },
      { label: `F${c2}`, value: fmt(pv.Fy), unit: "W/m²" },
      { label: "|G|", value: fmt(pv.Gmag), unit: "K/m" },
      { label: `G${c1}`, value: fmt(pv.Gx), unit: "K/m" },
      { label: `G${c2}`, value: fmt(pv.Gy), unit: "K/m" },
      { label: `K${c1}`, value: fmt(pv.Kx), unit: "W/(m·K)" },
      { label: `K${c2}`, value: fmt(pv.Ky), unit: "W/(m·K)" },
    ];
  }

  return [
    { label: "|V|", value: fmt(pv.Vmag), unit: "V" },
    { label: "V", value: fmtComplex(pv.V), unit: "V" },
    { label: "|J|", value: fmt(pv.Jmag), unit: "A/m²" },
    { label: `J${c1}`, value: fmtComplex(pv.Jx), unit: "A/m²" },
    { label: `J${c2}`, value: fmtComplex(pv.Jy), unit: "A/m²" },
    { label: "|E|", value: fmt(pv.Emag), unit: "V/m" },
    { label: `E${c1}`, value: fmtComplex(pv.Ex), unit: "V/m" },
    { label: `E${c2}`, value: fmtComplex(pv.Ey), unit: "V/m" },
    { label: `σ${c1}`, value: fmt(pv.ox), unit: "S/m" },
    { label: `σ${c2}`, value: fmt(pv.oy), unit: "S/m" },
  ];
}

function cleanCoord(v: number): number {
  if (!Number.isFinite(v) || Math.abs(v) < 1e-12) return 0;
  return Number(v.toPrecision(6));
}

function PointProbeCard({
  physics,
  problemType,
  unitName,
  pinnedProbe,
  onPin,
  onClear,
}: {
  physics: PhysicsType;
  problemType: number;
  unitName: string;
  pinnedProbe: { x: number; y: number; values: PointValues } | null;
  onPin: (x: number, y: number) => Promise<void>;
  onClear: () => void;
}) {
  const [xVal, setXVal] = useState<number>(() => cleanCoord(pinnedProbe?.x ?? 0));
  const [yVal, setYVal] = useState<number>(() => cleanCoord(pinnedProbe?.y ?? 0));
  const [copied, setCopied] = useState(false);

  const axisX = problemType === 1 ? "r" : "x";
  const axisY = problemType === 1 ? "z" : "y";
  const rows = useMemo(
    () =>
      pinnedProbe && pinnedProbe.values.inside
        ? buildProbeRows(physics, problemType, pinnedProbe.values)
        : [],
    [physics, problemType, pinnedProbe]
  );

  const handleCopy = () => {
    if (!pinnedProbe || !pinnedProbe.values.inside) return;
    const header = `Point (${axisX}=${fmt(pinnedProbe.x, 5)}, ${axisY}=${fmt(pinnedProbe.y, 5)}) ${unitName}`;
    const lines = [header, ...rows.map((r) => `${r.label} = ${r.value}${r.unit ? ` ${r.unit}` : ""}`)];
    void navigator.clipboard?.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleCoordKeyDown =
    (axis: "x" | "y") => (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const committed = parseCommittedNumber(e.currentTarget.value);
      const nextX = axis === "x" && committed !== null ? committed : xVal;
      const nextY = axis === "y" && committed !== null ? committed : yVal;
      void onPin(nextX, nextY);
    };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
          <Crosshair className="h-3.5 w-3.5 text-sky-400" /> Point Probe
        </h3>
        {pinnedProbe && (
          <div className="flex items-center gap-1">
            {pinnedProbe.values.inside && (
              <Button
                size="sm"
                variant="ghost"
                className="h-5 px-1.5 text-[0.625rem] text-slate-400 hover:text-slate-100"
                onClick={handleCopy}
                title="Copy point values to clipboard"
              >
                {copied ? <Check className="mr-1 h-3 w-3 text-emerald-400" /> : <Copy className="mr-1 h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-5 px-1.5 text-[0.625rem] text-slate-400 hover:text-slate-100"
              onClick={onClear}
            >
              Clear
            </Button>
          </div>
        )}
      </div>

      <form
        className="grid grid-cols-[1fr_1fr_auto] items-end gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void onPin(xVal, yVal);
        }}
      >
        <div>
          <Label className="text-[0.625rem] text-slate-400">
            {axisX} ({unitName})
          </Label>
          <NumberInput
            value={xVal}
            onValueChange={setXVal}
            onKeyDown={handleCoordKeyDown("x")}
            className="mt-0.5 h-7 bg-slate-900 font-mono text-xs"
          />
        </div>
        <div>
          <Label className="text-[0.625rem] text-slate-400">
            {axisY} ({unitName})
          </Label>
          <NumberInput
            value={yVal}
            onValueChange={setYVal}
            onKeyDown={handleCoordKeyDown("y")}
            className="mt-0.5 h-7 bg-slate-900 font-mono text-xs"
          />
        </div>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="h-7 border-slate-700 bg-slate-900 px-2 text-xs text-slate-200 hover:bg-slate-800"
        >
          Probe
        </Button>
      </form>

      {!pinnedProbe ? (
        <p className="text-[0.6875rem] text-slate-400">
          Select Field Point Probe (P) and click on the canvas — or enter coordinates above — to inspect full point values.
        </p>
      ) : !pinnedProbe.values.inside ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 text-[0.6875rem] text-amber-300">
          Point ({fmt(pinnedProbe.x)}, {fmt(pinnedProbe.y)}) {unitName} is outside the meshed region.
        </div>
      ) : (
        <div className="rounded-lg border border-sky-500/30 bg-slate-900/90 p-2.5 space-y-1 font-mono text-[0.6875rem]">
          {rows.map((r) => (
            <div key={r.label} className="flex justify-between gap-2">
              <span className="text-slate-400">{r.label}</span>
              <span className="text-sky-200">
                {r.value}
                {r.unit ? <span className="ml-1 text-slate-400">{r.unit}</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MiniLineChart({
  xs,
  ys,
  xLabel,
  yLabel,
}: {
  xs: Float64Array | number[];
  ys: Float64Array | number[];
  xLabel: string;
  yLabel: string;
}) {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  const spanX = Math.max(1e-12, maxX - minX);
  const spanY = Math.max(1e-12, maxY - minY);
  const w = 280;
  const h = 110;
  const padL = 38;
  const padR = 8;
  const padT = 8;
  const padB = 20;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const px = padL + ((xs[i] - minX) / spanX) * pw;
    const py = padT + ph - ((ys[i] - minY) / spanY) * ph;
    pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
  }

  return (
    <div className="rounded-md border border-slate-800 bg-slate-950 p-2">
      <div className="mb-1 flex items-center justify-between text-[0.625rem] text-slate-400">
        <span>{yLabel}</span>
        <span>vs {xLabel}</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28">
        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke="var(--color-slate-700)" strokeWidth="1" />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke="var(--color-slate-700)" strokeWidth="1" />
        <text x={2} y={padT + 8} fill="var(--color-slate-400)" fontSize="8" fontFamily="monospace">
          {fmt(maxY, 3)}
        </text>
        <text x={2} y={padT + ph} fill="var(--color-slate-400)" fontSize="8" fontFamily="monospace">
          {fmt(minY, 3)}
        </text>
        <text x={padL} y={h - 4} fill="var(--color-slate-400)" fontSize="8" fontFamily="monospace">
          {fmt(minX, 3)}
        </text>
        <text x={w - 36} y={h - 4} fill="var(--color-slate-400)" fontSize="8" fontFamily="monospace">
          {fmt(maxX, 3)}
        </text>
        <polyline fill="none" stroke="var(--color-sky-400)" strokeWidth="1.6" points={pts.join(" ")} />
      </svg>
    </div>
  );
}

export function InspectorPanel({
  onOpenMaterialLibrary,
}: {
  onOpenMaterialLibrary: () => void;
}) {
  const {
    doc,
    viewMode,
    selection,
    solution,
    fieldKey,
    fieldData,
    colormap,
    showDensity,
    showContours,
    numContours,
    showMeshOverlay,
    showVectors,
    phaseDeg,
    autoScale,
    scaleMin,
    scaleMax,
    pinnedProbe,
    selectedPostLabels,
    blockIntegrals,
    contourPoints,
    linePlot,
    linePlotType,
    solveLogs,
    updateDoc,
    setPlotOptions,
    switchField,
    pinProbePoint,
    clearPinnedProbe,
    setSelectedPostLabels,
    evaluateContour,
    setContourPoints,
  } = useWorkspaceStore();

  const [tab, setTab] = useState<string>("properties");
  const [gapPlot, setGapPlot] = useState<{
    angles: Float64Array;
    values: Float64Array;
    label: string;
  } | null>(null);

  // Switch automatically to Results tab when entering solution view
  const effectiveTab = viewMode === "solution" && solution && tab === "properties" ? "results" : tab;

  const meta = PHYSICS_META[doc.physics];

  const uniqueGroups = useMemo(() => {
    const set = new Set<number>();
    doc.blockLabels.forEach((b) => set.add(b.inGroup));
    return Array.from(set).sort((a, b) => a - b);
  }, [doc.blockLabels]);

  const addDefaultCircuit = () => {
    const idx = doc.circuits.length + 1;
    let next: AnyCircuit;
    if (doc.physics === 0) {
      next = { name: `Phase_${idx}`, amps: { re: 10, im: 0 }, type: 0 };
    } else if (doc.physics === 1) {
      next = { name: `Cond_${idx}`, v: 1, q: 0, type: 0 };
    } else if (doc.physics === 2) {
      next = { name: `Thermal_${idx}`, t: 350, q: 0, type: 0 };
    } else {
      next = { name: `Term_${idx}`, vc: { re: 1, im: 0 }, qc: { re: 0, im: 0 }, type: 0 };
    }
    updateDoc((d) => ({ ...d, circuits: [...d.circuits, next] }));
  };

  const addDefaultBoundary = () => {
    const idx = doc.boundaries.length + 1;
    let next: AnyBoundary;
    if (doc.physics === 0) {
      next = {
        name: `Bdry_${idx}`,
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
      };
    } else if (doc.physics === 1) {
      next = { name: `Bdry_${idx}`, format: 0, v: 0, qs: 0, c0: 0, c1: 0 };
    } else if (doc.physics === 2) {
      next = {
        name: `Conv_${idx}`,
        format: 2,
        tset: 300,
        qs: 0,
        tinf: 300,
        h: 25,
        beta: 0,
        tinfRad: 300,
      };
    } else {
      next = {
        name: `Bdry_${idx}`,
        format: 0,
        vs: { re: 0, im: 0 },
        c0: { re: 0, im: 0 },
        c1: { re: 0, im: 0 },
        qs: { re: 0, im: 0 },
      };
    }
    updateDoc((d) => ({ ...d, boundaries: [...d.boundaries, next] }));
  };

  const singleNode = selection.nodes.length === 1 ? doc.nodes[selection.nodes[0]] : null;
  const singleSeg = selection.segments.length === 1 ? doc.segments[selection.segments[0]] : null;
  const singleArc = selection.arcs.length === 1 ? doc.arcs[selection.arcs[0]] : null;
  const singleLabel = selection.labels.length === 1 ? doc.blockLabels[selection.labels[0]] : null;

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-slate-800 bg-slate-950 text-slate-100">
      <Tabs
        value={effectiveTab}
        onValueChange={setTab}
        className="flex h-full flex-col"
      >
        <div className="border-b border-slate-800 px-2 pt-2">
          <TabsList className="grid w-full grid-cols-3 bg-slate-900">
            <TabsTrigger value="properties" className="text-xs">
              <Sliders className="mr-1 h-3 w-3" /> Model
            </TabsTrigger>
            <TabsTrigger value="results" className="text-xs" disabled={!solution}>
              <Gauge className="mr-1 h-3 w-3" /> Results
            </TabsTrigger>
            <TabsTrigger value="logs" className="text-xs">
              <Activity className="mr-1 h-3 w-3" /> Log
            </TabsTrigger>
          </TabsList>
        </div>

        {/* === MODEL / PROPERTIES TAB === */}
        <TabsContent value="properties" className="mt-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full px-3 py-3">
            <div className="space-y-4 text-xs">
              {/* Contextual Selection Editor */}
              {singleLabel && (
                <div className="rounded-lg border border-sky-500/40 bg-slate-900/90 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-300">
                      Block Label #{selection.labels[0]}
                    </span>
                    <Badge variant="outline" className="text-[0.625rem]">
                      Group {singleLabel.inGroup}
                    </Badge>
                  </div>
                  <div>
                    <Label className="text-[0.6875rem] text-slate-400">Material</Label>
                    <select
                      value={singleLabel.blockType}
                      onChange={(e) => {
                        const idx = selection.labels[0];
                        updateDoc((d) => ({
                          ...d,
                          blockLabels: d.blockLabels.map((b, i) =>
                            i === idx ? { ...b, blockType: e.target.value } : b
                          ),
                        }));
                      }}
                      className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                    >
                      <option value="<None>">&lt;None&gt;</option>
                      <option value="<No Mesh>">&lt;No Mesh&gt; (Hole)</option>
                      {doc.materials.map((m) => (
                        <option key={m.name} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {doc.physics === 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[0.6875rem] text-slate-400">Circuit</Label>
                        <select
                          value={singleLabel.inCircuit}
                          onChange={(e) => {
                            const idx = selection.labels[0];
                            updateDoc((d) => ({
                              ...d,
                              blockLabels: d.blockLabels.map((b, i) =>
                                i === idx ? { ...b, inCircuit: e.target.value } : b
                              ),
                            }));
                          }}
                          className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-950 px-1.5 text-xs"
                        >
                          <option value="<None>">&lt;None&gt;</option>
                          {doc.circuits.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label className="text-[0.6875rem] text-slate-400">Turns</Label>
                        <NumberInput
                          key={`label-turns-${selection.labels[0]}`}
                          integer
                          value={singleLabel.turns}
                          onValueChange={(turns) => {
                            const idx = selection.labels[0];
                            updateDoc((d) => ({
                              ...d,
                              blockLabels: d.blockLabels.map((b, i) =>
                                i === idx ? { ...b, turns } : b
                              ),
                            }));
                          }}
                          className="mt-1 h-7 bg-slate-950 text-xs"
                        />
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Mesh Max Size (0=auto)</Label>
                      <NumberInput
                        key={`label-maxarea-${selection.labels[0]}`}
                        min={0}
                        value={singleLabel.maxArea}
                        onValueChange={(maxArea) => {
                          const idx = selection.labels[0];
                          updateDoc((d) => ({
                            ...d,
                            blockLabels: d.blockLabels.map((b, i) =>
                              i === idx ? { ...b, maxArea } : b
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Group</Label>
                      <NumberInput
                        key={`label-group-${selection.labels[0]}`}
                        integer
                        value={singleLabel.inGroup}
                        onValueChange={(inGroup) => {
                          const idx = selection.labels[0];
                          updateDoc((d) => ({
                            ...d,
                            blockLabels: d.blockLabels.map((b, i) =>
                              i === idx ? { ...b, inGroup } : b
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                  </div>
                  {doc.physics === 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[0.6875rem] text-slate-400">Mag Dir (deg)</Label>
                        <NumberInput
                          key={`label-magdir-${selection.labels[0]}`}
                          value={singleLabel.magDir}
                          onValueChange={(magDir) => {
                            const idx = selection.labels[0];
                            updateDoc((d) => ({
                              ...d,
                              blockLabels: d.blockLabels.map((b, i) =>
                                i === idx ? { ...b, magDir } : b
                              ),
                            }));
                          }}
                          className="mt-1 h-7 bg-slate-950 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-[0.6875rem] text-slate-400">Mag Formula</Label>
                        <Input
                          placeholder="e.g. theta"
                          value={singleLabel.magDirFctn}
                          onChange={(e) => {
                            const idx = selection.labels[0];
                            updateDoc((d) => ({
                              ...d,
                              blockLabels: d.blockLabels.map((b, i) =>
                                i === idx ? { ...b, magDirFctn: e.target.value } : b
                              ),
                            }));
                          }}
                          className="mt-1 h-7 bg-slate-950 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {singleNode && (
                <div className="rounded-lg border border-sky-500/40 bg-slate-900/90 p-3 space-y-2">
                  <div className="font-semibold text-sky-300">Node #{selection.nodes[0]}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">X</Label>
                      <NumberInput
                        key={`node-x-${selection.nodes[0]}`}
                        value={singleNode.x}
                        onValueChange={(x) => {
                          const idx = selection.nodes[0];
                          updateDoc((d) => ({
                            ...d,
                            nodes: d.nodes.map((n, i) =>
                              i === idx ? { ...n, x } : n
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Y</Label>
                      <NumberInput
                        key={`node-y-${selection.nodes[0]}`}
                        value={singleNode.y}
                        onValueChange={(y) => {
                          const idx = selection.nodes[0];
                          updateDoc((d) => ({
                            ...d,
                            nodes: d.nodes.map((n, i) =>
                              i === idx ? { ...n, y } : n
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {(singleSeg || singleArc) && (
                <div className="rounded-lg border border-sky-500/40 bg-slate-900/90 p-3 space-y-2">
                  <div className="font-semibold text-sky-300">
                    {singleSeg ? `Segment #${selection.segments[0]}` : `Arc #${selection.arcs[0]}`}
                  </div>
                  <div>
                    <Label className="text-[0.6875rem] text-slate-400">Boundary Condition</Label>
                    <select
                      value={(singleSeg ?? singleArc)!.boundaryMarker}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (singleSeg) {
                          const idx = selection.segments[0];
                          updateDoc((d) => ({
                            ...d,
                            segments: d.segments.map((s, i) =>
                              i === idx ? { ...s, boundaryMarker: val } : s
                            ),
                          }));
                        } else {
                          const idx = selection.arcs[0];
                          updateDoc((d) => ({
                            ...d,
                            arcs: d.arcs.map((a, i) =>
                              i === idx ? { ...a, boundaryMarker: val } : a
                            ),
                          }));
                        }
                      }}
                      className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                    >
                      <option value="">&lt;None&gt;</option>
                      {doc.boundaries.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {doc.physics !== 0 && (
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Conductor</Label>
                      <select
                        value={(singleSeg ?? singleArc)!.inConductor}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (singleSeg) {
                            const idx = selection.segments[0];
                            updateDoc((d) => ({
                              ...d,
                              segments: d.segments.map((s, i) =>
                                i === idx ? { ...s, inConductor: val } : s
                              ),
                            }));
                          } else {
                            const idx = selection.arcs[0];
                            updateDoc((d) => ({
                              ...d,
                              arcs: d.arcs.map((a, i) =>
                                i === idx ? { ...a, inConductor: val } : a
                              ),
                            }));
                          }
                        }}
                        className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                      >
                        <option value="">&lt;None&gt;</option>
                        {doc.circuits.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {singleArc && (
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Arc Sweep (deg)</Label>
                      <NumberInput
                        key={`arc-sweep-${selection.arcs[0]}`}
                        min={1}
                        max={180}
                        value={singleArc.arcLength}
                        onValueChange={(arcLength) => {
                          const idx = selection.arcs[0];
                          updateDoc((d) => ({
                            ...d,
                            arcs: d.arcs.map((a, i) =>
                              i === idx ? { ...a, arcLength } : a
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Problem Definition */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                    Problem Definition
                  </h3>
                  <Badge className="bg-sky-500/15 text-sky-300 border-sky-500/30 text-[0.625rem]">
                    {meta.name}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[0.6875rem] text-slate-400">Geometry</Label>
                    <select
                      value={doc.problemType}
                      onChange={(e) =>
                        updateDoc((d) => ({ ...d, problemType: parseInt(e.target.value, 10) }))
                      }
                      className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-900 px-2 text-xs"
                    >
                      <option value={0}>Planar (2D)</option>
                      <option value={1}>Axisymmetric</option>
                    </select>
                  </div>
                  <div>
                    <Label className="text-[0.6875rem] text-slate-400">Length Units</Label>
                    <select
                      value={doc.lengthUnits}
                      onChange={(e) =>
                        updateDoc((d) => ({ ...d, lengthUnits: parseInt(e.target.value, 10) }))
                      }
                      className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-900 px-2 text-xs"
                    >
                      {LENGTH_UNITS.map((u, idx) => (
                        <option key={u} value={idx}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[0.6875rem] text-slate-400">
                      Depth ({LENGTH_UNITS[doc.lengthUnits]})
                    </Label>
                    <NumberInput
                      value={doc.depth}
                      onValueChange={(depth) => updateDoc((d) => ({ ...d, depth }))}
                      className="mt-1 h-7 bg-slate-900 text-xs"
                    />
                  </div>
                  {(doc.physics === 0 || doc.physics === 3) && (
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Frequency (Hz)</Label>
                      <NumberInput
                        min={0}
                        value={doc.frequency ?? 0}
                        onValueChange={(frequency) => updateDoc((d) => ({ ...d, frequency }))}
                        className="mt-1 h-7 bg-slate-900 text-xs"
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <Label className="text-[0.6875rem] text-slate-400">SmartMesh Refinement</Label>
                  <Switch
                    checked={doc.smartMesh}
                    onCheckedChange={(v) => updateDoc((d) => ({ ...d, smartMesh: v }))}
                  />
                </div>
              </div>

              <Separator className="bg-slate-800" />

              {/* Materials Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                    Materials ({doc.materials.length})
                  </h3>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[0.6875rem] border-slate-700 bg-slate-900"
                    onClick={onOpenMaterialLibrary}
                  >
                    <BookOpen className="mr-1 h-3 w-3" /> Library &amp; B-H
                  </Button>
                </div>
                <div className="space-y-1">
                  {doc.materials.map((m, idx) => (
                    <div
                      key={`${m.name}-${idx}`}
                      className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1.5"
                    >
                      <div className="truncate">
                        <div className="font-medium text-slate-200 truncate">{m.name}</div>
                        <div className="text-[0.625rem] text-slate-400 font-mono">
                          {"muX" in m &&
                            (m.bhCurve.length > 0
                              ? `Nonlinear B-H (${m.bhCurve.length} pts)`
                              : m.hc > 0
                                ? `PM Hc=${fmt(m.hc, 3)} A/m`
                                : `μr=${m.muX}${m.sigma ? ` σ=${m.sigma} MS/m` : ""}`)}
                          {"ex" in m && !("ox" in m) && `εr=${m.ex}`}
                          {"kx" in m && `k=${m.kx} W/m·K`}
                          {"ox" in m && `σ=${fmt(m.ox, 3)} S/m`}
                        </div>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-slate-500 hover:text-rose-400"
                        onClick={() =>
                          updateDoc((d) => ({
                            ...d,
                            materials: d.materials.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <Separator className="bg-slate-800" />

              {/* Circuits / Conductors Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                    {meta.circuitTerm} ({doc.circuits.length})
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[0.6875rem] text-sky-400"
                    onClick={addDefaultCircuit}
                  >
                    <Plus className="mr-0.5 h-3 w-3" /> Add
                  </Button>
                </div>
                {doc.circuits.map((c, idx) => (
                  <div
                    key={`${c.name}-${idx}`}
                    className="rounded-md border border-slate-800 bg-slate-900/70 p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        value={c.name}
                        onChange={(e) =>
                          updateDoc((d) => ({
                            ...d,
                            circuits: d.circuits.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item
                            ),
                          }))
                        }
                        className="h-6 bg-slate-950 text-xs font-medium"
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 shrink-0 text-slate-500 hover:text-rose-400"
                        onClick={() =>
                          updateDoc((d) => ({
                            ...d,
                            circuits: d.circuits.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                    {doc.physics === 0 && (
                      <div className="flex items-center gap-2">
                        <Label className="text-[0.625rem] text-slate-400 w-12">Amps</Label>
                        <NumberInput
                          value={(c as MagCircuit).amps.re}
                          onValueChange={(re) =>
                            updateDoc((d) => ({
                              ...d,
                              circuits: d.circuits.map((item, i) =>
                                i === idx
                                  ? {
                                      ...(item as MagCircuit),
                                      amps: {
                                        ...(item as MagCircuit).amps,
                                        re,
                                      },
                                    }
                                  : item
                              ),
                            }))
                          }
                          className="h-6 bg-slate-950 font-mono text-xs"
                        />
                      </div>
                    )}
                    {doc.physics === 1 && "v" in c && (
                      <div className="flex items-center gap-2">
                        <Label className="text-[0.625rem] text-slate-400 w-12">Voltage</Label>
                        <NumberInput
                          value={c.v}
                          onValueChange={(v) =>
                            updateDoc((d) => ({
                              ...d,
                              circuits: d.circuits.map((item, i) =>
                                i === idx ? { ...item, v } : item
                              ),
                            }))
                          }
                          className="h-6 bg-slate-950 font-mono text-xs"
                        />
                      </div>
                    )}
                    {doc.physics === 2 && "t" in c && (
                      <div className="flex items-center gap-2">
                        <Label className="text-[0.625rem] text-slate-400 w-12">Temp (K)</Label>
                        <NumberInput
                          value={c.t}
                          onValueChange={(t) =>
                            updateDoc((d) => ({
                              ...d,
                              circuits: d.circuits.map((item, i) =>
                                i === idx ? { ...item, t } : item
                              ),
                            }))
                          }
                          className="h-6 bg-slate-950 font-mono text-xs"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <Separator className="bg-slate-800" />

              {/* Boundaries Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                    Boundaries ({doc.boundaries.length})
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[0.6875rem] text-sky-400"
                    onClick={addDefaultBoundary}
                  >
                    <Plus className="mr-0.5 h-3 w-3" /> Add
                  </Button>
                </div>
                {doc.boundaries.map((b, idx) => (
                  <div
                    key={`${b.name}-${idx}`}
                    className="rounded-md border border-slate-800 bg-slate-900/70 p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-200 truncate">{b.name}</span>
                      <Badge variant="secondary" className="text-[0.625rem] bg-slate-800">
                        {doc.physics === 0
                          ? ["Prescribed A", "Skin Depth", "Mixed", "SDI", "Periodic", "Anti-Per", "Sliding Band (P)", "Sliding Band (AP)"][
                              b.format
                            ] ?? `Type ${b.format}`
                          : `Format ${b.format}`}
                      </Badge>
                    </div>
                    {doc.physics === 0 && (b.format === 6 || b.format === 7) && (
                      <div className="flex items-center gap-2 pt-1">
                        <Label className="text-[0.625rem] text-sky-300 whitespace-nowrap">
                          Rotor Shift (°)
                        </Label>
                        <NumberInput
                          value={(b as MagBoundary).innerAngle}
                          onValueChange={(innerAngle) =>
                            updateDoc((d) => ({
                              ...d,
                              boundaries: d.boundaries.map((item, i) =>
                                i === idx
                                  ? {
                                      ...(item as MagBoundary),
                                      innerAngle,
                                    }
                                  : item
                              ),
                            }))
                          }
                          className="h-6 bg-slate-950 font-mono text-xs"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </ScrollArea>
        </TabsContent>

        {/* === RESULTS / POST-PROCESSOR TAB === */}
        <TabsContent value="results" className="mt-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full px-3 py-3">
            {solution && (
              <div className="space-y-4 text-xs">
                {/* Visualization Controls */}
                <div className="space-y-2.5">
                  <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                    Field Visualization
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Quantity</Label>
                      <select
                        value={fieldKey}
                        onChange={(e) => void switchField(e.target.value)}
                        className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-900 px-1.5 text-xs"
                      >
                        {meta.fields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Colormap</Label>
                      <select
                        value={colormap}
                        onChange={(e) =>
                          setPlotOptions({ colormap: e.target.value as ColormapId })
                        }
                        className="mt-1 h-7 w-full rounded-md border border-slate-700 bg-slate-900 px-1.5 text-xs"
                      >
                        <option value="turbo">Turbo (Perceptual)</option>
                        <option value="viridis">Viridis</option>
                        <option value="inferno">Inferno</option>
                        <option value="femm">Classic FEMM</option>
                        <option value="coolwarm">Cool-Warm</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-y-2 gap-x-3 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Density Map</span>
                      <Switch
                        checked={showDensity}
                        onCheckedChange={(v) => setPlotOptions({ showDensity: v })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Contours</span>
                      <Switch
                        checked={showContours}
                        onCheckedChange={(v) => setPlotOptions({ showContours: v })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Vectors</span>
                      <Switch
                        checked={showVectors}
                        onCheckedChange={(v) => setPlotOptions({ showVectors: v })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Mesh Lines</span>
                      <Switch
                        checked={showMeshOverlay}
                        onCheckedChange={(v) => setPlotOptions({ showMeshOverlay: v })}
                      />
                    </div>
                  </div>

                  {showContours && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[0.6875rem] text-slate-400">
                        <span>{meta.contourLabel}</span>
                        <span className="font-mono">{numContours}</span>
                      </div>
                      <Slider
                        min={3}
                        max={45}
                        step={2}
                        value={[numContours]}
                        onValueChange={(vals) => {
                          const v = Array.isArray(vals) ? vals[0] : vals;
                          setPlotOptions({ numContours: v });
                        }}
                      />
                    </div>
                  )}

                  {solution.frequency > 0 && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[0.6875rem] text-slate-400">
                        <span>AC Harmonic Phase ({solution.frequency} Hz)</span>
                        <span className="font-mono">{phaseDeg}°</span>
                      </div>
                      <Slider
                        min={0}
                        max={360}
                        step={5}
                        value={[phaseDeg]}
                        onValueChange={(vals) => {
                          const v = Array.isArray(vals) ? vals[0] : vals;
                          void switchField(fieldKey, v);
                        }}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[0.6875rem] text-slate-400">Auto Scale Range</span>
                    <Switch
                      checked={autoScale}
                      onCheckedChange={(v) =>
                        setPlotOptions({
                          autoScale: v,
                          scaleMin: fieldData?.min ?? scaleMin,
                          scaleMax: fieldData?.max ?? scaleMax,
                        })
                      }
                    />
                  </div>
                  {!autoScale && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[0.625rem] text-slate-400">Min</Label>
                        <NumberInput
                          value={scaleMin}
                          onValueChange={(scaleMin) => setPlotOptions({ scaleMin })}
                          className="h-7 bg-slate-900 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-[0.625rem] text-slate-400">Max</Label>
                        <NumberInput
                          value={scaleMax}
                          onValueChange={(scaleMax) => setPlotOptions({ scaleMax })}
                          className="h-7 bg-slate-900 font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <Separator className="bg-slate-800" />

                {/* Field Point Probe */}
                <PointProbeCard
                  key={pinnedProbe ? `${pinnedProbe.x},${pinnedProbe.y}` : "unpinned"}
                  physics={doc.physics}
                  problemType={doc.problemType}
                  unitName={LENGTH_UNITS[doc.lengthUnits] ?? "mm"}
                  pinnedProbe={pinnedProbe}
                  onPin={pinProbePoint}
                  onClear={clearPinnedProbe}
                />

                <Separator className="bg-slate-800" />

                {/* Air-Gap Sliding Band Results (Motor Design Highlight!) */}
                {solution.airGaps.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-emerald-400">
                      <Sparkles className="h-3.5 w-3.5" /> Air-Gap Sliding Band
                    </h3>
                    {solution.airGaps.map((ag, idx) => (
                      <div
                        key={ag.name}
                        className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-emerald-200">{ag.name}</span>
                          <span className="font-mono text-[0.625rem] text-slate-400">
                            θ={ag.innerAngle}°
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 font-mono text-[0.6875rem]">
                          <div className="rounded bg-slate-950/70 p-1.5">
                            <div className="text-[0.5625rem] text-slate-400">Torque</div>
                            <div className="text-emerald-300 font-semibold">
                              {fmt(ag.torque)} N·m
                            </div>
                          </div>
                          <div className="rounded bg-slate-950/70 p-1.5">
                            <div className="text-[0.5625rem] text-slate-400">Gap Energy</div>
                            <div className="text-sky-300">{fmt(ag.energy)} J</div>
                          </div>
                        </div>
                        <div className="flex gap-1.5 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 flex-1 text-[0.625rem] border-emerald-500/30 bg-slate-950/60"
                            onClick={async () => {
                              const gp = await femmEngine.computeGapPlot(idx, 2, 240);
                              if (gp.ok && gp.angles && gp.values) {
                                setGapPlot({
                                  angles: gp.angles,
                                  values: gp.values,
                                  label: "Air-Gap Br (T)",
                                });
                              }
                            }}
                          >
                            Plot Br(θ)
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 flex-1 text-[0.625rem] border-emerald-500/30 bg-slate-950/60"
                            onClick={async () => {
                              const gp = await femmEngine.computeGapPlot(idx, 3, 240);
                              if (gp.ok && gp.angles && gp.values) {
                                setGapPlot({
                                  angles: gp.angles,
                                  values: gp.values,
                                  label: "Air-Gap Bθ (T)",
                                });
                              }
                            }}
                          >
                            Plot Bθ(θ)
                          </Button>
                        </div>
                      </div>
                    ))}
                    {gapPlot && (
                      <MiniLineChart
                        xs={gapPlot.angles}
                        ys={gapPlot.values}
                        xLabel="Angle (°)"
                        yLabel={gapPlot.label}
                      />
                    )}
                    <Separator className="bg-slate-800" />
                  </div>
                )}

                {/* Circuits / Conductors Summary */}
                {solution.circuits.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                      {meta.circuitTerm} Results
                    </h3>
                    <div className="space-y-1.5">
                      {solution.circuits.map((c, idx) => (
                        <div
                          key={idx}
                          className="rounded-md border border-slate-800 bg-slate-900/70 p-2 font-mono text-[0.6875rem]"
                        >
                          <div className="font-sans font-semibold text-slate-200 mb-1">
                            {String(c.name)}
                          </div>
                          {doc.physics === 0 && (
                            <div className="grid grid-cols-2 gap-1 text-[0.625rem]">
                              <span className="text-slate-400">
                                I = {fmt((c.amps as { re: number })?.re)} A
                              </span>
                              <span className="text-sky-300">
                                ψ = {fmt((c.fluxLinkage as { re: number })?.re)} Wb
                              </span>
                              <span className="text-slate-400">
                                V = {fmt((c.voltage as { re: number })?.re)} V
                              </span>
                              {Math.abs((c.amps as { re: number })?.re || 0) > 1e-12 && (
                                <span className="text-emerald-300">
                                  L ={" "}
                                  {fmt(
                                    (((c.fluxLinkage as { re: number })?.re || 0) /
                                      ((c.amps as { re: number })?.re || 1)) *
                                      1e3
                                  )}{" "}
                                  mH
                                </span>
                              )}
                            </div>
                          )}
                          {doc.physics === 1 && (
                            <div className="grid grid-cols-2 gap-1 text-[0.625rem]">
                              <span className="text-slate-400">V = {fmt(c.voltage)} V</span>
                              <span className="text-sky-300">Q = {fmt(c.charge)} C</span>
                              {Math.abs(Number(c.voltage) || 0) > 1e-12 && (
                                <span className="text-emerald-300 col-span-2">
                                  C = {fmt((Number(c.charge) / Number(c.voltage)) * 1e12)} pF
                                </span>
                              )}
                            </div>
                          )}
                          {doc.physics === 2 && (
                            <div className="grid grid-cols-2 gap-1 text-[0.625rem]">
                              <span className="text-slate-400">T = {fmt(c.temperature)} K</span>
                              <span className="text-amber-300">Q = {fmt(c.heatFlux)} W</span>
                            </div>
                          )}
                          {doc.physics === 3 && (
                            <div className="grid grid-cols-2 gap-1 text-[0.625rem]">
                              <span className="text-slate-400">
                                V = {fmt((c.voltage as { re: number })?.re)} V
                              </span>
                              <span className="text-sky-300">
                                I = {fmt((c.current as { re: number })?.re)} A
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    <Separator className="bg-slate-800" />
                  </div>
                )}

                {/* Block Integrals */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                      <Layers className="h-3.5 w-3.5" /> Block Integrals
                    </h3>
                    {selectedPostLabels.length > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-5 px-1.5 text-[0.625rem] text-slate-400"
                        onClick={() => void setSelectedPostLabels([])}
                      >
                        Clear ({selectedPostLabels.length})
                      </Button>
                    )}
                  </div>
                  <p className="text-[0.6875rem] text-slate-400">
                    Click regions in the viewport or select a group to integrate:
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {uniqueGroups.map((g) => (
                      <Button
                        key={g}
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[0.625rem] border-slate-700 bg-slate-900"
                        onClick={() => {
                          const matching = solution.labels
                            .filter((l) => l.inGroup === g)
                            .map((l) => l.index);
                          void setSelectedPostLabels(matching);
                        }}
                      >
                        Group {g}
                      </Button>
                    ))}
                  </div>
                  {blockIntegrals && (
                    <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 space-y-1 font-mono text-[0.6875rem]">
                      {Object.entries(blockIntegrals)
                        .filter(([, v]) => typeof v === "number")
                        .map(([k, v]) => (
                          <div key={k} className="flex justify-between gap-2">
                            <span className="text-slate-400">{k}</span>
                            <span className="text-sky-200">{fmt(v)}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <Separator className="bg-slate-800" />

                {/* Contour Line Plot */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
                      Contour &amp; Line Plot
                    </h3>
                    {contourPoints.length > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-5 px-1.5 text-[0.625rem] text-slate-400"
                        onClick={() => setContourPoints([])}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                  {contourPoints.length < 2 ? (
                    <p className="text-[0.6875rem] text-slate-400">
                      Select the Contour tool (C) and click 2+ points on the canvas to extract line integrals &amp; XY plots.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <select
                        value={linePlotType}
                        onChange={(e) => void evaluateContour(parseInt(e.target.value, 10))}
                        className="h-7 w-full rounded-md border border-slate-700 bg-slate-900 px-2 text-xs"
                      >
                        {meta.linePlotTypes.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label} ({opt.unit})
                          </option>
                        ))}
                      </select>
                      {linePlot && linePlot.ok && (
                        <>
                          <MiniLineChart
                            xs={linePlot.dists}
                            ys={linePlot.values}
                            xLabel={`Dist (${LENGTH_UNITS[doc.lengthUnits]})`}
                            yLabel={
                              meta.linePlotTypes.find((p) => p.id === linePlotType)?.label ?? ""
                            }
                          />
                          {linePlot.integrals && (
                            <div className="rounded-md border border-slate-800 bg-slate-900/80 p-2 font-mono text-[0.625rem] space-y-0.5">
                              {Object.entries(linePlot.integrals).map(([k, v]) => (
                                <div key={k} className="flex justify-between">
                                  <span className="text-slate-400">{k}</span>
                                  <span className="text-emerald-300">{fmt(v)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full h-7 text-xs border-slate-700"
                            onClick={() => {
                              const rows = ["distance,value"];
                              for (let i = 0; i < linePlot.dists.length; i++) {
                                rows.push(`${linePlot.dists[i]},${linePlot.values[i]}`);
                              }
                              downloadTextFile("contour_plot.csv", rows.join("\n"), "text/csv");
                            }}
                          >
                            <Download className="mr-1.5 h-3 w-3" /> Export Contour CSV
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        {/* === SOLVER LOG TAB === */}
        <TabsContent value="logs" className="mt-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full p-3">
            <div className="space-y-1 font-mono text-[0.6875rem] text-slate-300">
              {solveLogs.length === 0 ? (
                <p className="text-slate-500">No solver output yet. Click Solve to run {meta.solver}.wasm.</p>
              ) : (
                solveLogs.map((line, idx) => (
                  <div key={idx} className="whitespace-pre-wrap break-all leading-relaxed">
                    {line}
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </aside>
  );
}
