"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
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
} from "@/lib/femm/types";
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
    selectedPostLabels,
    blockIntegrals,
    contourPoints,
    linePlot,
    linePlotType,
    solveLogs,
    updateDoc,
    setPlotOptions,
    switchField,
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
                        <Input
                          type="number"
                          value={singleLabel.turns}
                          onChange={(e) => {
                            const idx = selection.labels[0];
                            updateDoc((d) => ({
                              ...d,
                              blockLabels: d.blockLabels.map((b, i) =>
                                i === idx ? { ...b, turns: parseInt(e.target.value, 10) || 0 } : b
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
                      <Input
                        type="number"
                        step="any"
                        value={singleLabel.maxArea}
                        onChange={(e) => {
                          const idx = selection.labels[0];
                          updateDoc((d) => ({
                            ...d,
                            blockLabels: d.blockLabels.map((b, i) =>
                              i === idx ? { ...b, maxArea: parseFloat(e.target.value) || 0 } : b
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Group</Label>
                      <Input
                        type="number"
                        value={singleLabel.inGroup}
                        onChange={(e) => {
                          const idx = selection.labels[0];
                          updateDoc((d) => ({
                            ...d,
                            blockLabels: d.blockLabels.map((b, i) =>
                              i === idx ? { ...b, inGroup: parseInt(e.target.value, 10) || 0 } : b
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
                        <Input
                          type="number"
                          step="any"
                          value={singleLabel.magDir}
                          onChange={(e) => {
                            const idx = selection.labels[0];
                            updateDoc((d) => ({
                              ...d,
                              blockLabels: d.blockLabels.map((b, i) =>
                                i === idx ? { ...b, magDir: parseFloat(e.target.value) || 0 } : b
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
                      <Input
                        type="number"
                        step="any"
                        value={singleNode.x}
                        onChange={(e) => {
                          const idx = selection.nodes[0];
                          updateDoc((d) => ({
                            ...d,
                            nodes: d.nodes.map((n, i) =>
                              i === idx ? { ...n, x: parseFloat(e.target.value) || 0 } : n
                            ),
                          }));
                        }}
                        className="mt-1 h-7 bg-slate-950 text-xs"
                      />
                    </div>
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Y</Label>
                      <Input
                        type="number"
                        step="any"
                        value={singleNode.y}
                        onChange={(e) => {
                          const idx = selection.nodes[0];
                          updateDoc((d) => ({
                            ...d,
                            nodes: d.nodes.map((n, i) =>
                              i === idx ? { ...n, y: parseFloat(e.target.value) || 0 } : n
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
                      <Input
                        type="number"
                        min={1}
                        max={180}
                        value={singleArc.arcLength}
                        onChange={(e) => {
                          const idx = selection.arcs[0];
                          updateDoc((d) => ({
                            ...d,
                            arcs: d.arcs.map((a, i) =>
                              i === idx ? { ...a, arcLength: parseFloat(e.target.value) || 90 } : a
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
                    <Input
                      type="number"
                      step="any"
                      value={doc.depth}
                      onChange={(e) =>
                        updateDoc((d) => ({ ...d, depth: parseFloat(e.target.value) || 1 }))
                      }
                      className="mt-1 h-7 bg-slate-900 text-xs"
                    />
                  </div>
                  {(doc.physics === 0 || doc.physics === 3) && (
                    <div>
                      <Label className="text-[0.6875rem] text-slate-400">Frequency (Hz)</Label>
                      <Input
                        type="number"
                        step="any"
                        min={0}
                        value={doc.frequency ?? 0}
                        onChange={(e) =>
                          updateDoc((d) => ({ ...d, frequency: parseFloat(e.target.value) || 0 }))
                        }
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
                        <Input
                          type="number"
                          step="any"
                          value={(c as MagCircuit).amps.re}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              circuits: d.circuits.map((item, i) =>
                                i === idx
                                  ? {
                                      ...(item as MagCircuit),
                                      amps: {
                                        ...(item as MagCircuit).amps,
                                        re: parseFloat(e.target.value) || 0,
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
                        <Input
                          type="number"
                          step="any"
                          value={c.v}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              circuits: d.circuits.map((item, i) =>
                                i === idx ? { ...item, v: parseFloat(e.target.value) || 0 } : item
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
                        <Input
                          type="number"
                          step="any"
                          value={c.t}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              circuits: d.circuits.map((item, i) =>
                                i === idx ? { ...item, t: parseFloat(e.target.value) || 0 } : item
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
                        <Input
                          type="number"
                          step="any"
                          value={(b as MagBoundary).innerAngle}
                          onChange={(e) =>
                            updateDoc((d) => ({
                              ...d,
                              boundaries: d.boundaries.map((item, i) =>
                                i === idx
                                  ? {
                                      ...(item as MagBoundary),
                                      innerAngle: parseFloat(e.target.value) || 0,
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
                        <Input
                          type="number"
                          step="any"
                          value={scaleMin}
                          onChange={(e) =>
                            setPlotOptions({ scaleMin: parseFloat(e.target.value) || 0 })
                          }
                          className="h-7 bg-slate-900 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-[0.625rem] text-slate-400">Max</Label>
                        <Input
                          type="number"
                          step="any"
                          value={scaleMax}
                          onChange={(e) =>
                            setPlotOptions({ scaleMax: parseFloat(e.target.value) || 1 })
                          }
                          className="h-7 bg-slate-900 font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>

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
