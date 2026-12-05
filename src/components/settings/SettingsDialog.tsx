"use client";

import React from "react";
import { Magnet, Moon, Settings, Sun, Type } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import {
  setTextScale,
  setTheme,
  useTextScale,
  useTheme,
  type ColorTheme,
  type TextScale,
} from "@/lib/theme";

const THEME_OPTIONS: Array<{ value: ColorTheme; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
];

const TEXT_SCALE_OPTIONS: Array<{ value: TextScale; label: string; pct: string }> = [
  { value: "normal", label: "Normal", pct: "100%" },
  { value: "medium", label: "Medium", pct: "115%" },
  { value: "max", label: "Max", pct: "130%" },
];

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const theme = useTheme();
  const textScale = useTextScale();
  const {
    gridSnap,
    nodeSnap,
    gridStep,
    defaultArcAngle,
    setSnapOptions,
    setDefaultArcAngle,
  } = useWorkspaceStore();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-50">
            <Settings className="h-4 w-4 text-sky-400" />
            Workspace Settings
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Customize appearance, text size scaling, and CAD snapping behavior.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Appearance */}
          <div className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
              <Type className="h-3.5 w-3.5 text-sky-400" />
              Appearance
            </h3>

            {/* Theme */}
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Theme</Label>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-800 bg-slate-950 p-1">
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTheme(opt.value)}
                      aria-pressed={active}
                      className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "bg-sky-500 text-black shadow-sm"
                          : "text-slate-300 hover:bg-slate-800 hover:text-slate-50"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Text Size */}
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-300">Text Size</Label>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-800 bg-slate-950 p-1">
                {TEXT_SCALE_OPTIONS.map((opt) => {
                  const active = textScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTextScale(opt.value)}
                      aria-pressed={active}
                      className={`flex flex-col items-center justify-center rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "bg-sky-500 text-black shadow-sm"
                          : "text-slate-300 hover:bg-slate-800 hover:text-slate-50"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`font-mono text-[0.625rem] ${
                          active ? "text-black/80" : "text-slate-400"
                        }`}
                      >
                        {opt.pct}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs">
                <span className="text-slate-400">Preview: Flux Density</span>
                <span className="font-mono text-sky-300">|B| = 1.425 T</span>
              </div>
            </div>
          </div>

          <Separator className="bg-slate-800" />

          {/* Drafting & Snapping */}
          <div className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
              <Magnet className="h-3.5 w-3.5 text-sky-400" />
              Drafting &amp; Snapping
            </h3>

            <div className="flex items-center justify-between gap-3">
              <div>
                <Label className="text-xs text-slate-200">Snap to Nodes</Label>
                <p className="text-[0.6875rem] text-slate-400">
                  Snap drawing, contours, and probes to nearby geometry nodes.
                </p>
              </div>
              <Switch
                checked={nodeSnap}
                onCheckedChange={(v) => setSnapOptions({ nodeSnap: v })}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <Label className="text-xs text-slate-200">Snap to Grid</Label>
                <p className="text-[0.6875rem] text-slate-400">
                  Align points to multiples of the grid spacing.
                </p>
              </div>
              <Switch
                checked={gridSnap}
                onCheckedChange={(v) => setSnapOptions({ gridSnap: v })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Grid Spacing</Label>
                <Input
                  type="number"
                  step="any"
                  value={gridStep}
                  onChange={(e) =>
                    setSnapOptions({ gridStep: Math.max(1e-4, parseFloat(e.target.value) || 1) })
                  }
                  className="mt-1 h-8 bg-slate-950 font-mono text-xs"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Default Arc Angle (deg)</Label>
                <Input
                  type="number"
                  min={1}
                  max={180}
                  value={defaultArcAngle}
                  onChange={(e) =>
                    setDefaultArcAngle(Math.max(1, Math.min(180, parseFloat(e.target.value) || 90)))
                  }
                  className="mt-1 h-8 bg-slate-950 font-mono text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
