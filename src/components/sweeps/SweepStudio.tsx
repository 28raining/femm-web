"use client";

import React, { useMemo, useRef, useState } from "react";
import { Download, Play, Square, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { rotateGroup } from "@/lib/femm/geometry";
import type {
  ElecCircuit,
  FemmDocument,
  HeatCircuit,
  MagBoundary,
  MagCircuit,
} from "@/lib/femm/types";
import { downloadTextFile } from "@/lib/storage";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { femmEngine, type SweepStepOutput } from "@/lib/worker-pool";

type SweepMode = "sliding_band" | "group_rotate" | "circuit_amps" | "zero_current_cogging";
type MetricKey = "gap_torque" | "wst_torque" | "field_max" | "energy" | "flux_linkage";

function fmt(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1e4 || a < 1e-3) return v.toExponential(digits - 1);
  return v.toPrecision(digits);
}

function SweepChart({
  data,
  xLabel,
  yLabel,
}: {
  data: Array<{ x: number; y: number }>;
  xLabel: string;
  yLabel: string;
}) {
  if (data.length < 2) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-500">
        Run a sweep to plot {yLabel} vs {xLabel}
      </div>
    );
  }
  const minX = Math.min(...data.map((d) => d.x));
  const maxX = Math.max(...data.map((d) => d.x));
  let minY = Math.min(...data.map((d) => d.y));
  let maxY = Math.max(...data.map((d) => d.y));
  if (Math.abs(maxY - minY) < 1e-12) {
    minY -= 1;
    maxY += 1;
  }
  const w = 580;
  const h = 210;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const spanX = Math.max(1e-12, maxX - minX);
  const spanY = Math.max(1e-12, maxY - minY);

  const toX = (x: number) => padL + ((x - minX) / spanX) * pw;
  const toY = (y: number) => padT + ph - ((y - minY) / spanY) * ph;
  const poly = data.map((d) => `${toX(d.x).toFixed(1)},${toY(d.y).toFixed(1)}`).join(" ");

  const zeroY = minY < 0 && maxY > 0 ? toY(0) : null;

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
      <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
        <span className="font-medium">{yLabel}</span>
        <span className="text-[0.6875rem] text-slate-400">vs {xLabel}</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-48 w-full">
        {/* Grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = padT + ph * (1 - f);
          const val = minY + spanY * f;
          return (
            <g key={f}>
              <line x1={padL} y1={y} x2={padL + pw} y2={y} stroke="var(--color-slate-800)" strokeWidth="1" />
              <text x={4} y={y + 3} fill="var(--color-slate-400)" fontSize="9" fontFamily="monospace">
                {fmt(val, 3)}
              </text>
            </g>
          );
        })}
        {zeroY !== null && (
          <line
            x1={padL}
            y1={zeroY}
            x2={padL + pw}
            y2={zeroY}
            stroke="var(--color-slate-600)"
            strokeDasharray="4,3"
            strokeWidth="1"
          />
        )}
        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke="var(--color-slate-700)" />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke="var(--color-slate-700)" />
        <text x={padL} y={h - 6} fill="var(--color-slate-400)" fontSize="10" fontFamily="monospace">
          {fmt(minX, 4)}
        </text>
        <text x={padL + pw / 2 - 14} y={h - 6} fill="var(--color-slate-400)" fontSize="10" fontFamily="monospace">
          {fmt((minX + maxX) * 0.5, 4)}
        </text>
        <text x={w - 50} y={h - 6} fill="var(--color-slate-400)" fontSize="10" fontFamily="monospace">
          {fmt(maxX, 4)}
        </text>
        <polyline fill="none" stroke="var(--color-sky-400)" strokeWidth="2.2" points={poly} />
        {data.map((d, i) => (
          <circle key={i} cx={toX(d.x)} cy={toY(d.y)} r="3" fill="#facc15" />
        ))}
      </svg>
    </div>
  );
}

export function SweepStudio({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { doc } = useWorkspaceStore();

  const ageBoundaries = useMemo(
    () =>
      doc.physics === 0
        ? (doc.boundaries as MagBoundary[]).filter((b) => b.format === 6 || b.format === 7)
        : [],
    [doc]
  );

  const [mode, setMode] = useState<SweepMode>(
    ageBoundaries.length > 0 ? "sliding_band" : "circuit_amps"
  );
  const [targetName, setTargetName] = useState<string>(
    ageBoundaries[0]?.name ?? doc.circuits[0]?.name ?? ""
  );
  const [targetGroup, setTargetGroup] = useState<number>(1);
  const [startVal, setStartVal] = useState<string>("0");
  const [endVal, setEndVal] = useState<string>("30");
  const [stepsCount, setStepsCount] = useState<string>("11");
  const [metric, setMetric] = useState<MetricKey>(
    ageBoundaries.length > 0 ? "gap_torque" : "field_max"
  );

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [wallMs, setWallMs] = useState<number | null>(null);
  const [results, setResults] = useState<SweepStepOutput[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const activeMode =
    (mode === "sliding_band" || mode === "zero_current_cogging") && ageBoundaries.length === 0
      ? "group_rotate"
      : mode;

  const extractY = (r: SweepStepOutput): number => {
    if (metric === "gap_torque") return r.airGaps[0]?.torque ?? 0;
    if (metric === "wst_torque") return Number(r.blockIntegrals?.wstTorque ?? 0);
    if (metric === "energy")
      return Number(r.blockIntegrals?.energy ?? r.airGaps[0]?.energy ?? 0);
    if (metric === "flux_linkage") {
      const c = r.circuits[0] as { fluxLinkage?: { re: number } } | undefined;
      return c?.fluxLinkage?.re ?? 0;
    }
    return r.fieldMax;
  };

  const chartData = useMemo(
    () =>
      results
        .filter(Boolean)
        .sort((a, b) => a.stepIndex - b.stepIndex)
        .map((r) => ({ x: r.paramValue, y: extractY(r) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [results, metric]
  );

  const stats = useMemo(() => {
    if (chartData.length === 0) return null;
    const ys = chartData.map((d) => d.y);
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    const avg = ys.reduce((a, b) => a + b, 0) / ys.length;
    const ripple = Math.abs(avg) > 1e-9 ? ((max - min) / Math.abs(avg)) * 100 : 0;
    return { min, max, avg, pp: max - min, ripple };
  }, [chartData]);

  const handleRun = async () => {
    const s0 = parseFloat(startVal);
    const s1 = parseFloat(endVal);
    const n = Math.max(2, Math.min(61, parseInt(stepsCount, 10) || 11));
    if (!Number.isFinite(s0) || !Number.isFinite(s1)) return;

    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setError(null);
    setResults([]);
    setWallMs(null);
    setProgress({ done: 0, total: n });

    const bdryName = targetName || ageBoundaries[0]?.name || "";
    const circName = targetName || doc.circuits[0]?.name || "";
    const groupLabelIndices = doc.blockLabels
      .map((b, i) => (b.inGroup === targetGroup ? i : -1))
      .filter((i) => i >= 0);

    const steps = Array.from({ length: n }, (_, idx) => {
      const val = s0 + ((s1 - s0) * idx) / (n - 1);
      let stepDoc: FemmDocument = doc;

      if (activeMode === "sliding_band" || activeMode === "zero_current_cogging") {
        stepDoc = {
          ...doc,
          boundaries: (doc.boundaries as MagBoundary[]).map((b) =>
            b.name === bdryName || (!bdryName && (b.format === 6 || b.format === 7))
              ? { ...b, innerAngle: val }
              : b
          ),
          circuits:
            activeMode === "zero_current_cogging"
              ? (doc.circuits as MagCircuit[]).map((c) => ({
                  ...c,
                  amps: { re: 0, im: 0 },
                }))
              : doc.circuits,
        };
      } else if (activeMode === "group_rotate") {
        stepDoc = rotateGroup(doc, targetGroup, val, 0, 0);
      } else if (activeMode === "circuit_amps") {
        stepDoc = {
          ...doc,
          circuits: doc.circuits.map((c) => {
            if (c.name !== circName && circName) return c;
            if (doc.physics === 0) {
              return { ...(c as MagCircuit), amps: { re: val, im: 0 } };
            }
            if (doc.physics === 1) {
              return { ...(c as ElecCircuit), v: val };
            }
            if (doc.physics === 2) {
              return { ...(c as HeatCircuit), t: val };
            }
            return c;
          }),
        };
      }

      return {
        stepIndex: idx,
        paramValue: val,
        physics: doc.physics,
        doc: stepDoc,
        targetLabelIndices:
          activeMode === "group_rotate" || metric === "wst_torque" || metric === "energy"
            ? groupLabelIndices.length > 0
              ? groupLabelIndices
              : [0]
            : [],
      };
    });

    const t0 = performance.now();
    try {
      const out = await femmEngine.runParallelSweep(
        steps,
        (stepRes, done, total) => {
          setProgress({ done, total });
          setResults((prev) => [...prev, stepRes]);
        },
        ac.signal
      );
      setResults(out);
      setWallMs(performance.now() - t0);
    } catch (err) {
      if (!ac.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const xLabel =
    activeMode === "circuit_amps"
      ? doc.physics === 0
        ? "Current (A)"
        : doc.physics === 1
          ? "Voltage (V)"
          : "Temperature (K)"
      : "Rotor Angle (°)";

  const yLabelMap: Record<MetricKey, string> = {
    gap_torque: "Air-Gap Torque (N·m)",
    wst_torque: "Weighted Stress Tensor Torque (N·m)",
    field_max: doc.physics === 0 ? "Peak |B| (T)" : doc.physics === 1 ? "Peak |E| (V/m)" : doc.physics === 2 ? "Peak T (K)" : "Peak |J| (A/m²)",
    energy: "Stored Energy (J)",
    flux_linkage: "Circuit Flux Linkage (Wb)",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-sky-400" /> Parallel Parametric &amp; Rotor-Angle Sweep Studio
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Fans out FEMM 5.0 WebAssembly solves concurrently across multiple browser Web Workers — no Lua scripts or cloud servers needed.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="col-span-2">
              <Label className="text-[0.6875rem] text-slate-400">Sweep Parameter</Label>
              <select
                value={activeMode}
                onChange={(e) => {
                  const next = e.target.value as SweepMode;
                  setMode(next);
                  if (next === "sliding_band" || next === "zero_current_cogging") {
                    setMetric("gap_torque");
                  } else if (next === "group_rotate") {
                    setMetric("wst_torque");
                  }
                }}
                className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
              >
                {ageBoundaries.length > 0 && (
                  <>
                    <option value="sliding_band">Air-Gap Sliding Band Angle (Load Torque)</option>
                    <option value="zero_current_cogging">
                      Air-Gap Sliding Band Angle (Zero-Current Cogging Torque)
                    </option>
                  </>
                )}
                <option value="group_rotate">Rotate Geometry Group (deg)</option>
                <option value="circuit_amps">Circuit / Conductor Excitation Sweep</option>
              </select>
            </div>

            <div className="col-span-2">
              <Label className="text-[0.6875rem] text-slate-400">Plot Metric</Label>
              <select
                value={metric}
                onChange={(e) => setMetric(e.target.value as MetricKey)}
                className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
              >
                {ageBoundaries.length > 0 && (
                  <option value="gap_torque">Air-Gap Sliding Band Torque (N·m)</option>
                )}
                <option value="wst_torque">Block WST Torque (N·m)</option>
                <option value="flux_linkage">Circuit Flux Linkage (Wb)</option>
                <option value="energy">Stored Energy (J)</option>
                <option value="field_max">Peak Field Magnitude</option>
              </select>
            </div>

            <div>
              <Label className="text-[0.6875rem] text-slate-400">Start</Label>
              <Input
                type="number"
                step="any"
                value={startVal}
                onChange={(e) => setStartVal(e.target.value)}
                className="mt-1 h-8 bg-slate-950 font-mono text-xs"
              />
            </div>
            <div>
              <Label className="text-[0.6875rem] text-slate-400">End</Label>
              <Input
                type="number"
                step="any"
                value={endVal}
                onChange={(e) => setEndVal(e.target.value)}
                className="mt-1 h-8 bg-slate-950 font-mono text-xs"
              />
            </div>
            <div>
              <Label className="text-[0.6875rem] text-slate-400">Steps (2–61)</Label>
              <Input
                type="number"
                min={2}
                max={61}
                value={stepsCount}
                onChange={(e) => setStepsCount(e.target.value)}
                className="mt-1 h-8 bg-slate-950 font-mono text-xs"
              />
            </div>
            <div>
              {activeMode === "group_rotate" ? (
                <>
                  <Label className="text-[0.6875rem] text-slate-400">Rotor Group #</Label>
                  <Input
                    type="number"
                    value={targetGroup}
                    onChange={(e) => setTargetGroup(parseInt(e.target.value, 10) || 0)}
                    className="mt-1 h-8 bg-slate-950 font-mono text-xs"
                  />
                </>
              ) : activeMode === "circuit_amps" ? (
                <>
                  <Label className="text-[0.6875rem] text-slate-400">Circuit</Label>
                  <select
                    value={targetName}
                    onChange={(e) => setTargetName(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                  >
                    {doc.circuits.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <Label className="text-[0.6875rem] text-slate-400">Sliding Band</Label>
                  <select
                    value={targetName || ageBoundaries[0]?.name || ""}
                    onChange={(e) => setTargetName(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                  >
                    {ageBoundaries.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex-1">
              {running && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[0.6875rem] text-slate-400">
                    <span>Solving in parallel Web Workers...</span>
                    <span className="font-mono">
                      {progress.done} / {progress.total}
                    </span>
                  </div>
                  <Progress
                    value={progress.total > 0 ? (progress.done / progress.total) * 100 : 0}
                    className="h-2"
                  />
                </div>
              )}
              {!running && wallMs !== null && (
                <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 font-mono text-[0.6875rem]">
                  Completed {results.length} steps in {(wallMs / 1000).toFixed(2)}s wall time
                </Badge>
              )}
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </div>

            <div className="flex gap-2">
              {chartData.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="border-slate-700"
                  onClick={() => {
                    const header = `param,gap_torque_Nm,wst_torque_Nm,field_max,energy_J`;
                    const rows = results
                      .filter(Boolean)
                      .sort((a, b) => a.stepIndex - b.stepIndex)
                      .map(
                        (r) =>
                          `${r.paramValue},${r.airGaps[0]?.torque ?? 0},${r.blockIntegrals?.wstTorque ?? 0},${r.fieldMax},${r.blockIntegrals?.energy ?? r.airGaps[0]?.energy ?? 0}`
                      );
                    downloadTextFile("femm_sweep_results.csv", [header, ...rows].join("\n"), "text/csv");
                  }}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" /> CSV
                </Button>
              )}
              {running ? (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square className="mr-1.5 h-3.5 w-3.5" /> Stop
                </Button>
              ) : (
                <Button size="sm" onClick={() => void handleRun()}>
                  <Play className="mr-1.5 h-3.5 w-3.5" /> Run Parallel Sweep
                </Button>
              )}
            </div>
          </div>

          <SweepChart data={chartData} xLabel={xLabel} yLabel={yLabelMap[metric]} />

          {stats && (
            <div className="grid grid-cols-4 gap-2 font-mono text-xs">
              <div className="rounded-md border border-slate-800 bg-slate-950 p-2">
                <div className="text-[0.625rem] font-sans text-slate-400">Average</div>
                <div className="text-sky-300 font-semibold">{fmt(stats.avg)}</div>
              </div>
              <div className="rounded-md border border-slate-800 bg-slate-950 p-2">
                <div className="text-[0.625rem] font-sans text-slate-400">Peak-to-Peak</div>
                <div className="text-amber-300 font-semibold">{fmt(stats.pp)}</div>
              </div>
              <div className="rounded-md border border-slate-800 bg-slate-950 p-2">
                <div className="text-[0.625rem] font-sans text-slate-400">Min / Max</div>
                <div className="text-slate-200 text-[0.6875rem]">
                  {fmt(stats.min, 3)} / {fmt(stats.max, 3)}
                </div>
              </div>
              <div className="rounded-md border border-slate-800 bg-slate-950 p-2">
                <div className="text-[0.625rem] font-sans text-slate-400">Ripple %</div>
                <div className="text-emerald-300 font-semibold">{stats.ripple.toFixed(1)}%</div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
