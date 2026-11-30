"use client";

import React, { useEffect, useState } from "react";
import {
  Circle,
  CircleDot,
  Crosshair,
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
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
    tool,
    selection,
    past,
    future,
    defaultArcAngle,
    gridSnap,
    nodeSnap,
    gridStep,
    contourPoints,
    setTool,
    setDefaultArcAngle,
    setSnapOptions,
    setContourPoints,
    clearSelection,
    updateDoc,
    undo,
    redo,
    runEnforcePSLG,
    runMakeABC,
  } = useWorkspaceStore();

  const [abcOpen, setAbcOpen] = useState(false);
  const [abcLayers, setAbcLayers] = useState(7);
  const [abcRadius, setAbcRadius] = useState(0);
  const [abcCx, setAbcCx] = useState(0);
  const [abcCy, setAbcCy] = useState(0);
  const [abcUseAuto, setAbcUseAuto] = useState(true);
  const [abcBcType, setAbcBcType] = useState(0);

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
        setTool(match.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelection, redo, setContourPoints, setTool, undo]);

  return (
    <aside className="flex w-12 shrink-0 flex-col items-center border-r border-slate-800 bg-slate-950 py-2 gap-1">
      {TOOLS.map((item) => {
        const Icon = item.icon;
        const active = tool === item.id;
        return (
          <Button
            key={item.id}
            size="icon"
            variant="ghost"
            title={`${item.label} (${item.shortcut})`}
            onClick={() => setTool(item.id)}
            className={`h-9 w-9 rounded-lg transition-colors ${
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
                <Label className="text-[11px] text-slate-400">Shift dX</Label>
                <Input
                  value={dx}
                  onChange={(e) => setDx(e.target.value)}
                  className="h-7 bg-slate-950 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px] text-slate-400">Shift dY</Label>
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
                <Label className="text-[11px] text-slate-400">Rotate (deg around 0,0)</Label>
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

      {/* Bottom snap & arc settings */}
      <div className="mt-auto flex flex-col items-center gap-1.5">
        {contourPoints.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-1.5 text-[10px] border-amber-500/50 text-amber-300"
            title="Clear Contour"
            onClick={() => setContourPoints([])}
          >
            Clr
          </Button>
        )}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-9 px-0 text-[10px] font-mono text-slate-400 hover:text-slate-50"
                title="Snap & Arc Settings"
              >
                SNAP
              </Button>
            }
          />
          <PopoverContent side="right" className="w-60 border-slate-700 bg-slate-900 text-slate-100">
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-slate-300">Snap to Grid</Label>
                <Switch
                  checked={gridSnap}
                  onCheckedChange={(v) => setSnapOptions({ gridSnap: v })}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label className="text-xs text-slate-300">Snap to Nodes</Label>
                <Switch
                  checked={nodeSnap}
                  onCheckedChange={(v) => setSnapOptions({ nodeSnap: v })}
                />
              </div>
              <div>
                <Label className="text-[11px] text-slate-400">Grid Spacing</Label>
                <Input
                  type="number"
                  step="any"
                  value={gridStep}
                  onChange={(e) =>
                    setSnapOptions({ gridStep: Math.max(1e-4, parseFloat(e.target.value) || 1) })
                  }
                  className="mt-1 h-7 bg-slate-950 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px] text-slate-400">Default Arc Angle (deg)</Label>
                <Input
                  type="number"
                  min={1}
                  max={180}
                  value={defaultArcAngle}
                  onChange={(e) =>
                    setDefaultArcAngle(Math.max(1, Math.min(180, parseFloat(e.target.value) || 90)))
                  }
                  className="mt-1 h-7 bg-slate-950 text-xs"
                />
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Open Boundary (makeABC) Dialog */}
      <Dialog open={abcOpen} onOpenChange={setAbcOpen}>
        <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Open Boundary (IABC)</DialogTitle>
            <DialogDescription className="text-slate-400">
              Uses FEMM 5.0&apos;s native <code>makeABC</code> generator to surround your geometry with nested annular layers approximating infinity.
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
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={abcLayers}
                  onChange={(e) => setAbcLayers(parseInt(e.target.value, 10) || 7)}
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
                  <Input
                    type="number"
                    value={abcRadius}
                    onChange={(e) => setAbcRadius(parseFloat(e.target.value) || 0)}
                    className="mt-1 h-8 bg-slate-950"
                  />
                </div>
                <div>
                  <Label className="text-slate-400">Center X</Label>
                  <Input
                    type="number"
                    value={abcCx}
                    onChange={(e) => setAbcCx(parseFloat(e.target.value) || 0)}
                    className="mt-1 h-8 bg-slate-950"
                  />
                </div>
                <div>
                  <Label className="text-slate-400">Center Y</Label>
                  <Input
                    type="number"
                    value={abcCy}
                    onChange={(e) => setAbcCy(parseFloat(e.target.value) || 0)}
                    className="mt-1 h-8 bg-slate-950"
                  />
                </div>
              </div>
            )}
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
