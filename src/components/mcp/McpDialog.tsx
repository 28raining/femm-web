"use client";

import React, { useState } from "react";
import { Bot, Check, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FEMM_MCP_TOOLS } from "@/lib/mcp/browser-mcp";

interface McpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SNIPPET = `// Call from any browser MCP (Playwright / Chrome DevTools) or WebMCP agent:
await window.femm.callTool("femm_generate_motor", {
  numSlots: 12,
  numPoles: 8,
  magArcFrac: 0.85,
  phaseAmps: 15,
  solve: true,
});

const sweep = await window.femm.callTool("femm_run_sweep", {
  mode: "cogging",
  start: 0,
  end: 15,
  steps: 7,
});
console.log(sweep.stats);`;

export function McpDialog({ open, onOpenChange }: McpDialogProps) {
  const [copied, setCopied] = useState(false);
  const webMcpAvailable =
    typeof navigator !== "undefined" && Boolean(navigator.modelContext);

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-sky-400" />
            Browser MCP &amp; LLM Tool API
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Zero-backend LLM control on static hosting (including GitHub Pages) via{" "}
            <code className="text-slate-200">window.femm</code> and W3C WebMCP (
            <code className="text-slate-200">navigator.modelContext</code>).
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
            window.femm Ready ({FEMM_MCP_TOOLS.length} tools)
          </Badge>
          <Badge
            className={
              webMcpAvailable
                ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                : "bg-slate-800 text-slate-400 border-slate-700"
            }
          >
            WebMCP navigator.modelContext:{" "}
            {webMcpAvailable ? "Registered" : "Not exposed by this browser"}
          </Badge>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
              Quick Example (Playwright / Chrome DevTools MCP)
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[0.6875rem] text-slate-300"
              onClick={() => void copySnippet()}
            >
              {copied ? (
                <>
                  <Check className="mr-1 h-3 w-3 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="mr-1 h-3 w-3" /> Copy
                </>
              )}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[0.6875rem] text-sky-200">
            {SNIPPET}
          </pre>
        </div>

        <div className="space-y-1.5">
          <div className="text-[0.6875rem] font-semibold uppercase tracking-wider text-slate-400">
            Registered MCP Tools ({FEMM_MCP_TOOLS.length})
          </div>
          <ScrollArea className="h-56 rounded-lg border border-slate-800 bg-slate-950/70 p-2">
            <div className="space-y-1.5 pr-2">
              {FEMM_MCP_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2"
                >
                  <div className="font-mono text-xs font-semibold text-sky-300">
                    {tool.name}
                  </div>
                  <div className="mt-0.5 text-[0.6875rem] leading-snug text-slate-400">
                    {tool.description}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}
