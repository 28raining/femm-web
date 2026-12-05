"use client";

import React, { useState } from "react";
import { Play, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { MagBoundary, MagCircuit } from "@/lib/femm/types";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { femmEngine } from "@/lib/worker-pool";

const DEFAULT_SCRIPT = `// Modern JS Automation Console (FEMM-style verbs)
// Example: inspect current model, solve, and print air-gap torque & circuits

print("Active model:", doc.comment || "(untitled)");
print("Nodes:", doc.nodes.length, "Segments:", doc.segments.length, "Arcs:", doc.arcs.length);

const sol = await mi_analyze();
print("Solved in", sol.elapsedMs.toFixed(0), "ms,", sol.summary.numElements, "elements");

for (const ag of sol.summary.airGaps) {
  print(\`AirGap "\${ag.name}" @ \${ag.innerAngle}° -> Torque = \${ag.torque.toFixed(5)} N·m\`);
}
for (const c of sol.summary.circuits) {
  print("Circuit:", c.name, JSON.stringify(c));
}
`;

export function ScriptConsole({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [code, setCode] = useState(DEFAULT_SCRIPT);
  const [output, setOutput] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  const runScript = async () => {
    setRunning(true);
    const lines: string[] = [];
    const print = (...args: unknown[]) => {
      const line = args
        .map((a) => (typeof a === "object" && a !== null ? JSON.stringify(a) : String(a)))
        .join(" ");
      lines.push(line);
      setOutput([...lines]);
    };

    try {
      const store = useWorkspaceStore.getState();

      const api = {
        print,
        doc: structuredClone(store.doc),
        mi_addnode: (x: number, y: number) => {
          useWorkspaceStore.getState().updateDoc((d) => ({
            ...d,
            nodes: [...d.nodes, { x, y, boundaryMarker: "", inConductor: "", inGroup: 0 }],
          }));
        },
        mi_addsegment: (n0: number, n1: number) => {
          useWorkspaceStore.getState().updateDoc((d) => ({
            ...d,
            segments: [
              ...d.segments,
              {
                n0,
                n1,
                maxSideLength: -1,
                boundaryMarker: "",
                inConductor: "",
                inGroup: 0,
                hidden: false,
              },
            ],
          }));
        },
        mi_modifycircprop: (name: string, ampsRe: number, ampsIm = 0) => {
          useWorkspaceStore.getState().updateDoc((d) => ({
            ...d,
            circuits: d.circuits.map((c) =>
              c.name === name && d.physics === 0
                ? { ...(c as MagCircuit), amps: { re: ampsRe, im: ampsIm } }
                : c
            ),
          }));
        },
        mi_modifyboundprop: (name: string, innerAngle: number) => {
          useWorkspaceStore.getState().updateDoc((d) => ({
            ...d,
            boundaries: d.boundaries.map((b) =>
              b.name === name && d.physics === 0
                ? { ...(b as MagBoundary), innerAngle }
                : b
            ),
          }));
        },
        mi_analyze: async () => {
          const cur = useWorkspaceStore.getState().doc;
          const ser = await femmEngine.serializeDocument(cur.physics, cur);
          if (!ser.ok || !ser.text) throw new Error(ser.error || "Serialize failed");
          const res = await femmEngine.solve(cur.physics, ser.text, useWorkspaceStore.getState().fieldKey);
          useWorkspaceStore.setState({
            solution: res.summary,
            solutionText: res.solutionText,
            fieldData: res.field,
            vectorData: res.vectors,
            viewMode: "solution",
            lastSolveMs: res.elapsedMs,
          });
          return res;
        },
        mo_getpointvalues: (x: number, y: number) => femmEngine.getPointValues(x, y),
        mo_blockintegral: (labelIndices: number[]) =>
          femmEngine.computeBlockIntegrals(labelIndices),
      };

      const argNames = Object.keys(api);
      const argVals = Object.values(api);
      const fn = new Function(
        ...argNames,
        `return (async () => {\n${code}\n})();`
      ) as (...a: unknown[]) => Promise<unknown>;

      await fn(...argVals);
      if (lines.length === 0) setOutput(["(Script finished with no console output)"]);
    } catch (err) {
      lines.push(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
      setOutput([...lines]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-sky-400" /> JavaScript Automation Console
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Programmatic browser scripting replacing legacy Lua 4. Supports async <code>mi_addnode</code>, <code>mi_modifycircprop</code>, <code>mi_modifyboundprop</code>, <code>mi_analyze</code>, <code>mo_getpointvalues</code>, and <code>mo_blockintegral</code>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            className="h-56 w-full resize-none rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-sky-100 focus:border-sky-500 focus:outline-none"
          />

          <div className="flex justify-end">
            <Button size="sm" disabled={running} onClick={() => void runScript()}>
              <Play className="mr-1.5 h-3.5 w-3.5" />
              {running ? "Running..." : "Run Script"}
            </Button>
          </div>

          <ScrollArea className="h-36 rounded-lg border border-slate-800 bg-black/70 p-2.5">
            <div className="font-mono text-[0.6875rem] text-emerald-300 space-y-1">
              {output.length === 0 ? (
                <span className="text-slate-500">Output will appear here...</span>
              ) : (
                output.map((l, i) => (
                  <div key={i} className="whitespace-pre-wrap">
                    {l}
                  </div>
                ))
              )}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}
