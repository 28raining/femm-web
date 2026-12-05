"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { withBasePath } from "@/lib/base-path";
import {
  parseMaterialLibraryDat,
  type MaterialLibraryItem,
} from "@/lib/femm/matlib-parser";
import {
  PHYSICS_META,
  type AnyMaterial,
  type BHPoint,
  type MagMaterial,
} from "@/lib/femm/types";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

function BHCurvePreview({ points }: { points: BHPoint[] }) {
  if (points.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-500">
        Linear material (no nonlinear B-H curve)
      </div>
    );
  }
  const maxH = Math.max(...points.map((p) => p.h), 1);
  const maxB = Math.max(...points.map((p) => p.b), 0.1);
  const w = 320;
  const h = 140;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const poly = points
    .map((pt) => {
      const x = padL + (pt.h / maxH) * pw;
      const y = padT + ph - (pt.b / maxB) * ph;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
      <div className="mb-1 flex justify-between text-[0.625rem] text-slate-400">
        <span>B (Tesla) vs H (A/m)</span>
        <span className="font-mono">{points.length} pts</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-32 w-full">
        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke="var(--color-slate-700)" strokeWidth="1" />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke="var(--color-slate-700)" strokeWidth="1" />
        <text x={4} y={padT + 8} fill="var(--color-slate-400)" fontSize="9" fontFamily="monospace">
          {maxB.toFixed(2)}T
        </text>
        <text x={4} y={padT + ph} fill="var(--color-slate-400)" fontSize="9" fontFamily="monospace">
          0
        </text>
        <text x={w - 64} y={h - 5} fill="var(--color-slate-400)" fontSize="9" fontFamily="monospace">
          {maxH.toExponential(1)} A/m
        </text>
        <polyline fill="none" stroke="var(--color-sky-400)" strokeWidth="2" points={poly} />
        {points.map((pt, i) => {
          const x = padL + (pt.h / maxH) * pw;
          const y = padT + ph - (pt.b / maxB) * ph;
          return <circle key={i} cx={x} cy={y} r="2.2" fill="#facc15" />;
        })}
      </svg>
    </div>
  );
}

export function MaterialDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { doc, updateDoc } = useWorkspaceStore();
  const [items, setItems] = useState<MaterialLibraryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<MaterialLibraryItem | null>(null);
  const [customName, setCustomName] = useState("");
  const [customMu, setCustomMu] = useState("1000");
  const [customHc, setCustomHc] = useState("0");

  const meta = PHYSICS_META[doc.physics];

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const resp = await fetch(withBasePath(`/femm-data/matlibs/${meta.matlibFile}`));
        const text = await resp.text();
        if (cancelled) return;
        const parsed = parseMaterialLibraryDat(doc.physics, text);
        setItems(parsed);
        setSelected(parsed[0] ?? null);
      } catch {
        // ignore fetch errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, doc.physics, meta.matlibFile]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.material.name.toLowerCase().includes(q) ||
        it.folderPath.some((f) => f.toLowerCase().includes(q))
    );
  }, [items, search]);

  const existingNames = useMemo(
    () => new Set(doc.materials.map((m) => m.name)),
    [doc.materials]
  );

  const addMaterialToDoc = (mat: AnyMaterial) => {
    updateDoc((d) => {
      const exists = d.materials.some((m) => m.name === mat.name);
      if (exists) {
        return {
          ...d,
          materials: d.materials.map((m) => (m.name === mat.name ? mat : m)),
        };
      }
      return { ...d, materials: [...d.materials, mat] };
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>FEMM 5.0 Material Library — {meta.name}</DialogTitle>
          <DialogDescription className="text-slate-400">
            Provenance-backed upstream <code>{meta.matlibFile}</code> library ({items.length} entries). Click any material to inspect its properties &amp; B-H curve, then add it to your active model.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
          {/* Left: searchable list */}
          <div className="md:col-span-6 space-y-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search steel, NdFeB, M-19, copper..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 bg-slate-950 pl-8 text-xs"
              />
            </div>
            <ScrollArea className="h-80 rounded-lg border border-slate-800 bg-slate-950 p-1.5">
              {loading ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  Loading {meta.matlibFile}...
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">No matching materials</div>
              ) : (
                <div className="space-y-0.5">
                  {filtered.slice(0, 250).map((it, idx) => {
                    const isSel = selected?.material.name === it.material.name;
                    const inDoc = existingNames.has(it.material.name);
                    return (
                      <button
                        key={`${it.material.name}-${idx}`}
                        onClick={() => setSelected(it)}
                        className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors ${
                          isSel
                            ? "bg-sky-500/20 text-sky-200"
                            : "text-slate-300 hover:bg-slate-900"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{it.material.name}</div>
                          {it.folderPath.length > 0 && (
                            <div className="truncate text-[0.625rem] text-slate-500">
                              {it.folderPath.join(" / ")}
                            </div>
                          )}
                        </div>
                        {inDoc && (
                          <Badge className="ml-2 shrink-0 bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[0.5625rem]">
                            In Model
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </div>

          {/* Right: detail & B-H curve */}
          <div className="md:col-span-6 flex flex-col justify-between space-y-3">
            {selected ? (
              <div className="space-y-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-50">{selected.material.name}</h4>
                  <p className="text-[0.6875rem] text-slate-400">
                    {selected.folderPath.join(" › ") || "Root Library"}
                  </p>
                </div>

                {doc.physics === 0 && (
                  <>
                    <BHCurvePreview points={(selected.material as MagMaterial).bhCurve} />
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[0.6875rem]">
                      <div>μx / μy: {(selected.material as MagMaterial).muX} / {(selected.material as MagMaterial).muY}</div>
                      <div>Hc: {(selected.material as MagMaterial).hc} A/m</div>
                      <div>σ: {(selected.material as MagMaterial).sigma} MS/m</div>
                      <div>Lam Fill: {(selected.material as MagMaterial).lamFill}</div>
                    </div>
                  </>
                )}

                {doc.physics === 1 && "ex" in selected.material && !("ox" in selected.material) && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs">
                    <div>εx: {selected.material.ex}</div>
                    <div>εy: {selected.material.ey}</div>
                    <div className="col-span-2">Charge Density qv: {selected.material.qv} C/m³</div>
                  </div>
                )}

                {doc.physics === 2 && "kx" in selected.material && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs">
                    <div>kx: {selected.material.kx} W/m·K</div>
                    <div>ky: {selected.material.ky} W/m·K</div>
                    <div>Heat Cap: {selected.material.kt} MJ/m³·K</div>
                    <div>T-K pts: {selected.material.tkCurve.length}</div>
                  </div>
                )}

                {doc.physics === 3 && "ox" in selected.material && (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs">
                    <div>σx: {selected.material.ox} S/m</div>
                    <div>σy: {selected.material.oy} S/m</div>
                    <div>εx: {selected.material.ex}</div>
                    <div>tan δ: {selected.material.ltx}</div>
                  </div>
                )}

                <Button
                  className="w-full"
                  onClick={() => addMaterialToDoc(selected.material)}
                >
                  {existingNames.has(selected.material.name) ? (
                    <>
                      <Check className="mr-1.5 h-4 w-4" /> Update in Active Model
                    </>
                  ) : (
                    <>
                      <Plus className="mr-1.5 h-4 w-4" /> Add &quot;{selected.material.name}&quot; to Model
                    </>
                  )}
                </Button>
              </div>
            ) : (
              <div className="text-xs text-slate-500">Select a material to inspect.</div>
            )}

            {/* Quick custom material creator for magnetics */}
            {doc.physics === 0 && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-2">
                <div className="text-[0.6875rem] font-semibold text-slate-300">
                  Quick Custom Linear / PM Material
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label className="text-[0.625rem] text-slate-400">Name</Label>
                    <Input
                      placeholder="Custom Iron"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      className="h-7 bg-slate-900 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[0.625rem] text-slate-400">μr</Label>
                    <Input
                      type="number"
                      value={customMu}
                      onChange={(e) => setCustomMu(e.target.value)}
                      className="h-7 bg-slate-900 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[0.625rem] text-slate-400">Hc (A/m)</Label>
                    <Input
                      type="number"
                      value={customHc}
                      onChange={(e) => setCustomHc(e.target.value)}
                      className="h-7 bg-slate-900 text-xs"
                    />
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full h-7 text-xs border-slate-700"
                  disabled={!customName.trim()}
                  onClick={() => {
                    const mu = parseFloat(customMu) || 1;
                    const hc = parseFloat(customHc) || 0;
                    addMaterialToDoc({
                      name: customName.trim(),
                      muX: mu,
                      muY: mu,
                      hc,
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
                    });
                    setCustomName("");
                  }}
                >
                  Create &amp; Add Custom Material
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
