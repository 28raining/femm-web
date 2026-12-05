"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Circle,
  CircleDot,
  Crosshair,
  ExternalLink,
  GitBranch,
  Minus,
  MousePointer2,
  Move,
  Orbit,
  Redo2,
  Route,
  Spline,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { FEMM_DOCS_URLS } from "@/lib/femm/error-help";
import {
  deleteSelectedGeometry,
  rotateSelection,
  translateSelection,
} from "@/lib/femm/geometry";
import { useWorkspaceStore, type CadTool } from "@/lib/store/workspace-store";

const TOOLS: Array<{ id: CadTool; label: string; shortcut: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "select", label: "Select / Inspect", shortcut: "V", icon: MousePointer2 },
  { id: "node", label: "Add Node", shortcut: "N", icon: CircleDot },
  { id: "segment", label: "Draw Segment", shortcut: "L", icon: Minus },
  { id: "arc", label: "Draw Arc", shortcut: "A", icon: Spline },
  { id: "label", label: "Place Block Label", shortcut: "B", icon: Circle },
  { id: "contour", label: "Draw Contour (Line Integral)", shortcut: "C", icon: Route },
  { id: "probe", label: "Field Point Probe", shortcut: "P", icon: Crosshair },
];

export function LeftToolRail() {
  const {
    doc,
    viewMode,
    solution,
    tool,
    selection,
    past,
    future,
    contourPoints,
    setTool,
    setContourPoints,
    clearPinnedProbe,
    clearSelection,
    updateDoc,
    undo,
    redo,
    runEnforcePSLG,
    runMakeABC,
  } = useWorkspaceStore();

  const isSolutionView = viewMode === "solution" && Boolean(solution);

  const [abcOpen, setAbcOpen] = useState(false);
  const [abcLayers, setAbcLayers] = useState(7);
  const [abcRadius, setAbcRadius] = useState(0);
  const [abcCx, setAbcCx] = useState(0);
  const [abcCy, setAbcCy] = useState(0);
  const [abcUseAuto, setAbcUseAuto] = useState(true);
  const [abcBcType, setAbcBcType] = useState(0);
  const [abcFillInterior, setAbcFillInterior] = useState(true);
  const [abcBgMaterial, setAbcBgMaterial] = useState("Air");

  const bgMaterialOptions = useMemo(() => {
    const names = doc.materials
      .map((m) => m.name)
      .filter((name) => name !== "<Inf>" && !/^[ue]\d+$/.test(name));
    const unique = Array.from(new Set(names));
    const hasAir = unique.includes("Air");
    const rest = unique.filter((n) => n !== "Air");
    return [
      { value: "Air", label: hasAir ? "Air" : "Air (will be added to model)" },
      ...rest.map((n) => ({ value: n, label: n })),
    ];
  }, [doc.materials]);

  const effectiveBgMaterial = bgMaterialOptions.some((o) => o.value === abcBgMaterial)
    ? abcBgMaterial
    : "Air";

  const hasExistingFixedOuterBc = useMemo(() => {
    const isFixedOuter = (marker: string) => marker === "A=0" || marker === "V=0";
    return (
      doc.arcs.some((a) => isFixedOuter(a.boundaryMarker)) ||
      doc.segments.some((s) => isFixedOuter(s.boundaryMarker))
    );
  }, [doc.arcs, doc.segments]);

  const [dx, setDx] = useState("0");
  const [dy, setDy] = useState("0");
  const [rotDeg, setRotDeg] = useState("15");

  const hasSelection =
    selection.nodes.length +
      selection.segments.length +
      selection.arcs.length +
      selection.labels.length >
    0;

  const handleDelete = () => {
    if (!hasSelection) return;
    updateDoc((d) =>
      deleteSelectedGeometry(
        d,
        new Set(selection.nodes),
        new Set(selection.segments),
        new Set(selection.arcs),
        new Set(selection.labels)
      )
    );
    clearSelection();
  };

  // Global keyboard shortcuts (when not typing in an input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === "Escape") {
        clearSelection();
        setContourPoints([]);
        clearPinnedProbe();
        setTool("select");
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const st = useWorkspaceStore.getState();
        const count =
          st.selection.nodes.length +
          st.selection.segments.length +
          st.selection.arcs.length +
          st.selection.labels.length;
        if (count > 0 && st.viewMode === "preprocess") {
          e.preventDefault();
          st.updateDoc((d) =>
            deleteSelectedGeometry(
              d,
              new Set(st.selection.nodes),
              new Set(st.selection.segments),
              new Set(st.selection.arcs),
              new Set(st.selection.labels)
            )
          );
          st.clearSelection();
        }
        return;
      }
      const key = e.key.toUpperCase();
      const match = TOOLS.find((t) => t.shortcut === key);
      if (match && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const st = useWorkspaceStore.getState();
        const solutionOnly = match.id === "contour" || match.id === "probe";
        if (solutionOnly && (st.viewMode !== "solution" || !st.solution)) return;
        setTool(match.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearPinnedProbe, clearSelection, redo, setContourPoints, setTool, undo]);

  return (
    <aside className="flex w-12 shrink-0 flex-col items-center border-r border-slate-800 bg-slate-950 py-2 gap-1">
      {TOOLS.map((item) => {
        const Icon = item.icon;
        const active = tool === item.id;
        const solutionOnly = item.id === "contour" || item.id === "probe";
        const disabled = solutionOnly && !isSolutionView;
        return (
          <Button
            key={item.id}
            size="icon"
            variant="ghost"
            disabled={disabled}
            title={
              disabled
                ? `${item.label} (${item.shortcut}) — Available in Solution view after solving`
                : `${item.label} (${item.shortcut})`
            }
            onClick={() => setTool(item.id)}
            className={`h-9 w-9 rounded-lg transition-colors disabled:opacity-30 ${
              active
                ? "bg-sky-500 text-black hover:bg-sky-400 hover:text-black"
                : "text-slate-400 hover:bg-slate-800 hover:text-slate-50"
            }`}
          >
            <Icon className="h-4 w-4" />
          </Button>
        );
      })}

      <Separator className="my-1 w-7 bg-slate-800" />

      <Button
        size="icon"
        variant="ghost"
        title="Undo (Ctrl+Z)"
        disabled={past.length === 0}
        onClick={undo}
        className="h-8 w-8 text-slate-400 hover:bg-slate-800 hover:text-slate-50 disabled:opacity-30"
      >
        <Undo2 className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title="Redo (Ctrl+Shift+Z)"
        disabled={future.length === 0}
        onClick={redo}
        className="h-8 w-8 text-slate-400 hover:bg-slate-800 hover:text-slate-50 disabled:opacity-30"
      >
        <Redo2 className="h-4 w-4" />
      </Button>

      <Separator className="my-1 w-7 bg-slate-800" />

      {/* Transform popover */}
      <Popover>
        <PopoverTrigger
          render={
            <Button
              size="icon"
              variant="ghost"
              title="Transform Selection (Move / Rotate)"
              disabled={!hasSelection}
              className="h-8 w-8 text-slate-400 hover:bg-slate-800 hover:text-slate-50 disabled:opacity-30"
            >
              <Move className="h-4 w-4" />
            </Button>
          }
        />
        <PopoverContent side="right" className="w-64 border-slate-700 bg-slate-900 text-slate-100">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Transform Selection
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Shift dX</Label>
                <Input
                  value={dx}
                  onChange={(e) => setDx(e.target.value)}
                  className="h-7 bg-slate-950 text-xs"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Shift dY</Label>
                <Input
                  value={dy}
                  onChange={(e) => setDy(e.target.value)}
                  className="h-7 bg-slate-950 text-xs"
                />
              </div>
            </div>
            <Button
              size="sm"
              className="w-full h-7 text-xs"
              onClick={() =>
                updateDoc((d) =>
                  translateSelection(
                    d,
                    new Set(selection.nodes),
                    new Set(selection.labels),
                    parseFloat(dx) || 0,
                    parseFloat(dy) || 0
                  )
                )
              }
            >
              Apply Translation
            </Button>
            <Separator className="bg-slate-800" />
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Label className="text-[0.6875rem] text-slate-400">Rotate (deg around 0,0)</Label>
                <Input
                  value={rotDeg}
                  onChange={(e) => setRotDeg(e.target.value)}
                  className="h-7 bg-slate-950 text-xs"
                />
              </div>
              <Button
                size="sm"
                className="h-7 text-xs"
                onClick={() =>
                  updateDoc((d) =>
                    rotateSelection(
                      d,
                      new Set(selection.nodes),
                      new Set(selection.labels),
                      parseFloat(rotDeg) || 0
                    )
                  )
                }
              >
                Rotate
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      <Button
        size="icon"
        variant="ghost"
        title="Delete Selected (Del)"
        disabled={!hasSelection}
        onClick={handleDelete}
        className="h-8 w-8 text-slate-400 hover:bg-rose-100 hover:text-rose-700 disabled:opacity-30 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
      >
        <Trash2 className="h-4 w-4" />
      </Button>

      <Separator className="my-1 w-7 bg-slate-800" />

      <Button
        size="icon"
        variant="ghost"
        title="Enforce PSLG (Split Intersecting Segments)"
        onClick={() => void runEnforcePSLG()}
        className="h-8 w-8 text-slate-400 hover:bg-slate-800 hover:text-slate-50"
      >
        <GitBranch className="h-4 w-4" />
      </Button>

      <Button
        size="icon"
        variant="ghost"
        title="Create Open Boundary (IABC / makeABC)"
        onClick={() => setAbcOpen(true)}
        className="h-8 w-8 text-slate-400 hover:bg-slate-800 hover:text-slate-50"
      >
        <Orbit className="h-4 w-4" />
      </Button>

      {/* Bottom contour clear shortcut */}
      {contourPoints.length > 0 && (
        <div className="mt-auto flex flex-col items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-1.5 text-[0.625rem] border-amber-500/50 text-amber-300"
            title="Clear Contour"
            onClick={() => setContourPoints([])}
          >
            Clr
          </Button>
        </div>
      )}

      {/* Open Boundary (makeABC) Dialog */}
      <Dialog open={abcOpen} onOpenChange={setAbcOpen}>
        <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Open Boundary (IABC)</DialogTitle>
            <DialogDescription className="text-slate-400">
              Uses FEMM 5.0&apos;s native <code>makeABC</code> generator to surround your geometry with nested annular layers approximating infinity.{" "}
              <a
                href={FEMM_DOCS_URLS.openBoundary}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-sky-400 underline underline-offset-2 hover:text-sky-300"
              >
                FEMM Open Boundary Guide
                <ExternalLink className="h-3 w-3" />
              </a>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="flex items-center justify-between">
              <Label>Auto-fit center &amp; radius from geometry</Label>
              <Switch checked={abcUseAuto} onCheckedChange={setAbcUseAuto} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-slate-400">Number of Layers (1–12)</Label>
                <NumberInput
                  integer
                  min={1}
                  max={12}
                  value={abcLayers}
                  onValueChange={setAbcLayers}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-slate-400">Outer Edge Condition</Label>
                <select
                  value={abcBcType}
                  onChange={(e) => setAbcBcType(parseInt(e.target.value, 10))}
                  className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                >
                  <option value={0}>Dirichlet (0)</option>
                  <option value={1}>Neumann (1)</option>
                </select>
              </div>
            </div>
            {!abcUseAuto && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-slate-400">Radius</Label>
                  <NumberInput
                    min={0}
                    value={abcRadius}
                    onValueChange={setAbcRadius}
                    className="mt-1 h-8 bg-slate-950"
                  />
                </div>
                <div>
                  <Label className="text-slate-400">Center X</Label>
                  <NumberInput
                    value={abcCx}
                    onValueChange={setAbcCx}
                    className="mt-1 h-8 bg-slate-950"
                  />
                </div>
                <div>
                  <Label className="text-slate-400">Center Y</Label>
                  <NumberInput
                    value={abcCy}
                    onValueChange={setAbcCy}
                    className="mt-1 h-8 bg-slate-950"
                  />
                </div>
              </div>
            )}

            <Separator className="bg-slate-800" />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="abc-fill-interior">Auto-label interior gap</Label>
                <Switch
                  id="abc-fill-interior"
                  checked={abcFillInterior}
                  onCheckedChange={setAbcFillInterior}
                />
              </div>
              {abcFillInterior ? (
                <div>
                  <Label htmlFor="abc-bg-material" className="text-slate-400">
                    Background Material
                  </Label>
                  <select
                    id="abc-bg-material"
                    value={effectiveBgMaterial}
                    onChange={(e) => setAbcBgMaterial(e.target.value)}
                    className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-xs"
                  >
                    {bgMaterialOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-[0.6875rem] text-slate-400">
                  FEMM&apos;s <code>makeABC</code> only labels the outer IABC shells. Place a Block Label (<code>B</code>) in the space between your model and the inner ring before solving.
                </p>
              )}
              {hasExistingFixedOuterBc && (
                <p className="rounded-md border border-amber-500/35 bg-amber-950/30 px-2.5 py-1.5 text-[0.6875rem] text-amber-200">
                  Note: this model already has an <code>A=0</code> / <code>V=0</code> boundary on existing edges, which will shield fields from reaching the open boundary unless cleared.
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbcOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                await runMakeABC({
                  nLayers: abcLayers,
                  radius: abcRadius,
                  cx: abcCx,
                  cy: abcCy,
                  bcType: abcBcType,
                  useAuto: abcUseAuto,
                  fillInterior: abcFillInterior,
                  backgroundMaterial: effectiveBgMaterial,
                });
                setAbcOpen(false);
              }}
            >
              Generate Open Boundary
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
