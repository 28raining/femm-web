"use client";

import React, { useState } from "react";
import { Cpu, Flame, Magnet, Sparkles, Zap } from "lucide-react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { withBasePath } from "@/lib/base-path";
import {
  DEFAULT_MOTOR_PARAMS,
  generateBusbarCurrentDocument,
  generateCoaxCapacitorDocument,
  generateSpmMotorDocument,
  generateThermalHeatsinkDocument,
  type MotorParams,
} from "@/lib/femm/motor-generator";
import type { PhysicsType } from "@/lib/femm/types";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

interface ExampleEntry {
  file: string;
  title: string;
  physics: PhysicsType;
  description: string;
  highlight?: string;
}

const UPSTREAM_EXAMPLES: ExampleEntry[] = [
  {
    file: "my_SPM_motor_AGB.fem",
    title: "Surface PM Motor (Air-Gap Sliding Band)",
    physics: 0,
    description: "Official FEMM 5.0 SPM motor with nonlinear silicon steel, NdFeB magnets, 3-phase windings, and sliding-band air gap.",
    highlight: "Motor Design",
  },
  {
    file: "CoggingTorque.fem",
    title: "Brushless Motor Cogging Torque",
    physics: 0,
    description: "Permanent magnet motor model built for zero-current cogging torque analysis.",
    highlight: "Motor Design",
  },
  {
    file: "lrk.fem",
    title: "LRK Outrunner Brushless Motor",
    physics: 0,
    description: "Classic 12-slot 14-pole outrunner BLDC motor cross-section.",
    highlight: "Motor Design",
  },
  {
    file: "2horse.fem",
    title: "2-HP Induction Motor (Time-Harmonic AC)",
    physics: 0,
    description: "AC slip-frequency induction motor with rotor squirrel cage bars.",
    highlight: "AC Motor",
  },
  {
    file: "SpeakerMotor.fem",
    title: "Axisymmetric Loudspeaker Voice-Coil Motor",
    physics: 0,
    description: "Axisymmetric magnet + iron pole-piece actuator for Lorentz force analysis.",
  },
  {
    file: "coil.fem",
    title: "Axisymmetric Air-Core Solenoid",
    physics: 0,
    description: "Classic FEMM magnetics tutorial coil with open boundary.",
  },
  {
    file: "bdemo1.fee",
    title: "Electrostatic Capacitor Demo 1",
    physics: 1,
    description: "Axisymmetric high-voltage electrode capacitance benchmark (belasolv).",
  },
  {
    file: "bdemo2.fee",
    title: "Electrostatic Microstrip / Shield Demo 2",
    physics: 1,
    description: "Planar dielectric + conductor voltage and electric field problem.",
  },
  {
    file: "htutor.feh",
    title: "Heat Flow Thermal Conduction & Convection",
    physics: 2,
    description: "Official FEMM heat-flow tutorial with internal generation and convective boundary (hsolv).",
  },
  {
    file: "cdemo2.fec",
    title: "Current Flow Conduction Demo",
    physics: 3,
    description: "2D current density and resistive loss benchmark (csolv).",
  },
  {
    file: "ACElec2.fec",
    title: "AC Harmonic Current Flow",
    physics: 3,
    description: "Complex AC conductivity + permittivity displacement current problem.",
  },
];

const PHYSICS_BADGE: Record<PhysicsType, { label: string; color: string }> = {
  0: { label: "Magnetics", color: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  1: { label: "Electrostatics", color: "bg-violet-500/15 text-violet-300 border-violet-500/30" },
  2: { label: "Heat Flow", color: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  3: { label: "Current Flow", color: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
};

export function TemplateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { loadDocument, loadRawFile, runSolve } = useWorkspaceStore();
  const [motor, setMotor] = useState<MotorParams>(DEFAULT_MOTOR_PARAMS);
  const [loadingFile, setLoadingFile] = useState<string | null>(null);

  const loadExample = async (ex: ExampleEntry, autoSolve = false) => {
    setLoadingFile(ex.file);
    try {
      const resp = await fetch(withBasePath(`/femm-data/examples/${ex.file}`));
      const text = await resp.text();
      await loadRawFile(ex.physics, ex.file, text, false);
      onOpenChange(false);
      if (autoSolve) {
        void runSolve();
      }
    } finally {
      setLoadingFile(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Parametric Motor Builder &amp; Multi-Physics Templates</DialogTitle>
          <DialogDescription className="text-slate-400">
            Generate parametric electric motors &amp; multi-physics geometries, or open bundled FEMM 5.0 examples.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="motor" className="w-full">
          <TabsList className="grid w-full grid-cols-3 bg-slate-950">
            <TabsTrigger value="motor" className="text-xs">
              <Magnet className="mr-1.5 h-3.5 w-3.5" /> Parametric Motor
            </TabsTrigger>
            <TabsTrigger value="multiphysics" className="text-xs">
              <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Quick Multi-Physics
            </TabsTrigger>
            <TabsTrigger value="examples" className="text-xs">
              <Cpu className="mr-1.5 h-3.5 w-3.5" /> FEMM 5.0 Examples
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Parametric Electric Motor Builder */}
          <TabsContent value="motor" className="space-y-4 pt-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Stator Slots</Label>
                <Input
                  type="number"
                  min={6}
                  max={48}
                  step={3}
                  value={motor.numSlots}
                  onChange={(e) =>
                    setMotor({ ...motor, numSlots: Math.max(3, parseInt(e.target.value, 10) || 12) })
                  }
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Rotor Poles (even)</Label>
                <Input
                  type="number"
                  min={2}
                  max={32}
                  step={2}
                  value={motor.numPoles}
                  onChange={(e) => {
                    const v = Math.max(2, parseInt(e.target.value, 10) || 8);
                    setMotor({ ...motor, numPoles: v % 2 === 0 ? v : v + 1 });
                  }}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Stator Outer R (mm)</Label>
                <Input
                  type="number"
                  step="any"
                  value={motor.statorOR}
                  onChange={(e) => setMotor({ ...motor, statorOR: parseFloat(e.target.value) || 55 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Stator Bore R (mm)</Label>
                <Input
                  type="number"
                  step="any"
                  value={motor.statorIR}
                  onChange={(e) => setMotor({ ...motor, statorIR: parseFloat(e.target.value) || 32 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Slot Depth (mm)</Label>
                <Input
                  type="number"
                  step="any"
                  value={motor.slotDepth}
                  onChange={(e) => setMotor({ ...motor, slotDepth: parseFloat(e.target.value) || 14 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Airgap (mm)</Label>
                <Input
                  type="number"
                  step="0.1"
                  min={0.3}
                  value={motor.airgap}
                  onChange={(e) =>
                    setMotor({ ...motor, airgap: Math.max(0.3, parseFloat(e.target.value) || 1) })
                  }
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Magnet Thickness (mm)</Label>
                <Input
                  type="number"
                  step="0.2"
                  value={motor.magThick}
                  onChange={(e) => setMotor({ ...motor, magThick: parseFloat(e.target.value) || 3.5 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Magnet Arc Fraction</Label>
                <Input
                  type="number"
                  step="0.05"
                  min={0.5}
                  max={0.95}
                  value={motor.magArcFrac}
                  onChange={(e) =>
                    setMotor({
                      ...motor,
                      magArcFrac: Math.min(0.95, Math.max(0.5, parseFloat(e.target.value) || 0.82)),
                    })
                  }
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Stack Depth (mm)</Label>
                <Input
                  type="number"
                  step="any"
                  value={motor.stackDepth}
                  onChange={(e) => setMotor({ ...motor, stackDepth: parseFloat(e.target.value) || 50 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Turns / Slot</Label>
                <Input
                  type="number"
                  value={motor.turnsPerSlot}
                  onChange={(e) =>
                    setMotor({ ...motor, turnsPerSlot: parseInt(e.target.value, 10) || 24 })
                  }
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Peak Phase Current (A)</Label>
                <Input
                  type="number"
                  step="any"
                  value={motor.phaseAmps}
                  onChange={(e) => setMotor({ ...motor, phaseAmps: parseFloat(e.target.value) || 0 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
              <div>
                <Label className="text-[0.6875rem] text-slate-400">Tooth Width Ratio</Label>
                <Input
                  type="number"
                  step="0.02"
                  min={0.3}
                  max={0.7}
                  value={motor.toothRatio}
                  onChange={(e) => setMotor({ ...motor, toothRatio: parseFloat(e.target.value) || 0.48 })}
                  className="mt-1 h-8 bg-slate-950"
                />
              </div>
            </div>

            <div className="rounded-lg border border-sky-500/30 bg-sky-950/20 p-3 text-xs text-slate-300">
              Builds a complete nonlinear M-19 silicon steel stator, NdFeB N42 radial rotor magnets, 3-phase copper windings, and an automatic 360° <strong>Air-Gap Sliding Band</strong> ready for parallel torque &amp; cogging sweeps.
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                className="border-slate-700"
                onClick={() => {
                  const d = generateSpmMotorDocument(motor);
                  loadDocument(d, `SPM Motor ${motor.numSlots}S-${motor.numPoles}P`);
                  onOpenChange(false);
                }}
              >
                Build Geometry Only
              </Button>
              <Button
                onClick={() => {
                  const d = generateSpmMotorDocument(motor);
                  loadDocument(d, `SPM Motor ${motor.numSlots}S-${motor.numPoles}P`);
                  onOpenChange(false);
                  setTimeout(() => void runSolve(), 50);
                }}
              >
                Build &amp; Solve Now
              </Button>
            </div>
          </TabsContent>

          {/* TAB 2: Multi-Physics Quick Generators */}
          <TabsContent value="multiphysics" className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3">
            <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950 p-3.5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-violet-300 font-semibold text-sm">
                  <Zap className="h-4 w-4" /> Coaxial Capacitor
                </div>
                <p className="text-xs text-slate-400">
                  Electrostatics (.fee) PTFE-insulated coaxial cable at 1 kV. Computes electric field |E| and exact capacitance in pF/m.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  loadDocument(generateCoaxCapacitorDocument(), "Coaxial Cable Capacitor");
                  onOpenChange(false);
                  setTimeout(() => void runSolve(), 50);
                }}
              >
                Generate &amp; Solve
              </Button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950 p-3.5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-amber-300 font-semibold text-sm">
                  <Flame className="h-4 w-4" /> Stator Thermal Slot
                </div>
                <p className="text-xs text-slate-400">
                  Heat Flow (.feh) copper winding with volumetric I²R heat, epoxy liner, and convective aluminum housing.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  loadDocument(generateThermalHeatsinkDocument(), "Stator Winding Thermal Slot");
                  onOpenChange(false);
                  setTimeout(() => void runSolve(), 50);
                }}
              >
                Generate &amp; Solve
              </Button>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950 p-3.5 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-emerald-300 font-semibold text-sm">
                  <Cpu className="h-4 w-4" /> L-Bend Copper Busbar
                </div>
                <p className="text-xs text-slate-400">
                  Current Flow (.fec) 90° copper busbar showing inner-corner current crowding and ohmic power loss.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  loadDocument(generateBusbarCurrentDocument(), "L-Bend Copper Busbar");
                  onOpenChange(false);
                  setTimeout(() => void runSolve(), 50);
                }}
              >
                Generate &amp; Solve
              </Button>
            </div>
          </TabsContent>

          {/* TAB 3: Bundled Upstream Examples */}
          <TabsContent value="examples" className="pt-2">
            <ScrollArea className="h-80 pr-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {UPSTREAM_EXAMPLES.map((ex) => {
                  const badge = PHYSICS_BADGE[ex.physics];
                  return (
                    <div
                      key={ex.file}
                      className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">{ex.title}</span>
                          <Badge className={`text-[0.625rem] ${badge.color}`}>{badge.label}</Badge>
                        </div>
                        <p className="mt-1 text-[0.6875rem] text-slate-400 leading-relaxed">
                          {ex.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="font-mono text-[0.625rem] text-slate-500">{ex.file}</span>
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[0.6875rem]"
                            disabled={loadingFile === ex.file}
                            onClick={() => void loadExample(ex, false)}
                          >
                            Open
                          </Button>
                          <Button
                            size="sm"
                            className="h-6 px-2.5 text-[0.6875rem]"
                            disabled={loadingFile === ex.file}
                            onClick={() => void loadExample(ex, true)}
                          >
                            {loadingFile === ex.file ? "Loading..." : "Open & Solve"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
