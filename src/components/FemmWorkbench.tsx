"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Bot,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Grid,
  Loader2,
  Magnet,
  Play,
  Save,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { LeftToolRail } from "@/components/cad/LeftToolRail";
import { InspectorPanel } from "@/components/inspector/InspectorPanel";
import { MaterialDialog } from "@/components/materials/MaterialDialog";
import { McpDialog } from "@/components/mcp/McpDialog";
import { ScriptConsole } from "@/components/scripting/ScriptConsole";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { SweepStudio } from "@/components/sweeps/SweepStudio";
import { TemplateDialog } from "@/components/templates/TemplateDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FemmCanvas } from "@/components/viewport/FemmCanvas";
import { withBasePath } from "@/lib/base-path";
import { getErrorHelp } from "@/lib/femm/error-help";
import { installBrowserMcp } from "@/lib/mcp/browser-mcp";
import {
  createEmptyDocument,
  PHYSICS_META,
  type PhysicsType,
} from "@/lib/femm/types";
import {
  deleteProjectFromDb,
  detectPhysicsFromFilename,
  downloadTextFile,
  listSavedProjects,
  saveProjectToDb,
  type SavedProject,
} from "@/lib/storage";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { femmEngine } from "@/lib/worker-pool";

export function FemmWorkbench() {
  const {
    projectId,
    projectName,
    dirty,
    femmVersion,
    femmBuild,
    doc,
    solutionText,
    isBooting,
    isMeshing,
    isSolving,
    lastSolveMs,
    statusMessage,
    errorMessage,
    initEngine,
    setBootState,
    loadDocument,
    loadRawFile,
    runMeshPreview,
    runSolve,
    cancelSolve,
    importDxfText,
    clearError,
  } = useWorkspaceStore();

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [sweepsOpen, setSweepsOpen] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<SavedProject[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bootStartedRef = useRef(false);

  // Register window.femm + WebMCP navigator.modelContext tools for LLM interaction
  useEffect(() => {
    return installBrowserMcp();
  }, []);

  // Boot WASM engine and auto-load the official FEMM 5.0 SPM Motor example in parallel
  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;
    (async () => {
      setBootState(true, "Loading FEMM 5.0 WebAssembly engine…");
      const examplePromise = fetch(withBasePath("/femm-data/examples/my_SPM_motor_AGB.fem"))
        .then((resp) => (resp.ok ? resp.text() : null))
        .catch(() => null);
      try {
        await initEngine();
        setBootState(true, "Loading default SPM motor model…");
        const text = await examplePromise;
        // Skip overwriting if the user already loaded/created a document while booting
        if (text && useWorkspaceStore.getState().doc.nodes.length === 0) {
          await loadRawFile(0, "my_SPM_motor_AGB.fem", text, false);
        } else if (useWorkspaceStore.getState().doc.nodes.length === 0) {
          useWorkspaceStore.setState({ statusMessage: "Ready" });
        }
      } finally {
        setBootState(false);
      }
    })();
  }, [initEngine, loadRawFile, setBootState]);

  const handleFileImport = async (file: File) => {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith(".dxf")) {
      await importDxfText(text);
      return;
    }
    const detected = detectPhysicsFromFilename(file.name);
    if (!detected) {
      useWorkspaceStore.setState({
        errorMessage: `Unsupported file "${file.name}". Supported: .fem, .fee, .feh, .fec, .ans, .res, .anh, .anc, .dxf`,
      });
      return;
    }
    await loadRawFile(detected.physics, file.name, text, detected.isSolution);
  };

  const handleExportNative = async () => {
    const meta = PHYSICS_META[doc.physics];
    const ser = await femmEngine.serializeDocument(doc.physics, doc);
    if (ser.ok && ser.text) {
      const safeName = projectName.replace(/[^a-zA-Z0-9._-]+/g, "_") || "model";
      downloadTextFile(`${safeName}${meta.ext}`, ser.text);
    }
  };

  const handleExportDxf = async () => {
    const ser = await femmEngine.serializeDocument(doc.physics, doc);
    if (!ser.ok || !ser.text) return;
    const res = await femmEngine.exportDXF(doc.physics, ser.text);
    if (res.ok && res.dxf) {
      const safeName = projectName.replace(/[^a-zA-Z0-9._-]+/g, "_") || "model";
      downloadTextFile(`${safeName}.dxf`, res.dxf);
    }
  };

  const handleSaveLocal = async () => {
    await saveProjectToDb({
      id: projectId,
      name: projectName,
      physics: doc.physics,
      updatedAt: Date.now(),
      doc,
    });
    useWorkspaceStore.setState({
      dirty: false,
      statusMessage: `Saved "${projectName}" to browser IndexedDB`,
    });
  };

  const openProjectsModal = async () => {
    const list = await listSavedProjects();
    setSavedProjects(list);
    setProjectsOpen(true);
  };

  const switchPhysicsNew = (p: PhysicsType) => {
    const m = PHYSICS_META[p];
    loadDocument(createEmptyDocument(p), `Untitled ${m.name}`);
  };

  const meta = PHYSICS_META[doc.physics];

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const f = e.dataTransfer.files[0];
        if (f) void handleFileImport(f);
      }}
    >
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".fem,.fee,.feh,.fec,.ans,.res,.anh,.anc,.dxf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileImport(f);
          e.target.value = "";
        }}
      />

      {/* Top Application Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-950 px-3">
        <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500 text-black font-bold">
              <Magnet className="h-4 w-4" />
            </div>
            <div className="hidden sm:block leading-tight whitespace-nowrap">
              <div className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-slate-50">
                FEMM Web
                <Badge className="bg-sky-500/15 text-sky-300 border-sky-500/30 font-mono text-[0.625rem] px-1.5 py-0">
                  v{femmVersion}
                </Badge>
              </div>
              <div className="hidden 2xl:block text-[0.625rem] text-slate-400">
                Serverless WebAssembly Multi-Physics Studio
              </div>
            </div>
          </div>

          <div className="h-5 w-px shrink-0 bg-slate-800 hidden sm:block" />

          {/* File Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 shrink-0 px-2.5 text-xs text-slate-300 hover:text-slate-50"
                >
                  <FolderOpen className="mr-1.5 h-3.5 w-3.5" /> File
                </Button>
              }
            />
            <DropdownMenuContent className="w-56 border-slate-700 bg-slate-900 text-slate-100">
              <DropdownMenuItem onClick={() => switchPhysicsNew(0)}>
                New Magnetics (.fem)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => switchPhysicsNew(1)}>
                New Electrostatics (.fee)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => switchPhysicsNew(2)}>
                New Heat Flow (.feh)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => switchPhysicsNew(3)}>
                New Current Flow (.fec)
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-slate-800" />
              <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
                <Upload className="mr-2 h-3.5 w-3.5" /> Import .fem/.fee/.feh/.fec/.dxf
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void handleSaveLocal()}>
                <Save className="mr-2 h-3.5 w-3.5" /> Save to Browser Workspace
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void openProjectsModal()}>
                <FolderOpen className="mr-2 h-3.5 w-3.5" /> Saved Browser Projects...
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-slate-800" />
              <DropdownMenuItem onClick={() => void handleExportNative()}>
                <Download className="mr-2 h-3.5 w-3.5" /> Export Native {meta.ext}
              </DropdownMenuItem>
              {solutionText && (
                <DropdownMenuItem
                  onClick={() =>
                    downloadTextFile(
                      `${projectName.replace(/[^a-zA-Z0-9._-]+/g, "_")}${meta.resultsExt}`,
                      solutionText
                    )
                  }
                >
                  <Download className="mr-2 h-3.5 w-3.5" /> Export Solution {meta.resultsExt}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => void handleExportDxf()}>
                <FileCode2 className="mr-2 h-3.5 w-3.5" /> Export DXF Geometry
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Active Project Name + Physics Pill */}
          <div className="hidden 2xl:flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-xs min-w-0">
            <span className="font-mono text-[0.625rem] font-semibold text-sky-400">
              {meta.shortName}
            </span>
            <span className="truncate max-w-[200px] text-slate-200">
              {projectName}
              {dirty ? " *" : ""}
            </span>
          </div>
        </div>

        {/* Center/Right Feature Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-50"
            onClick={() => setTemplatesOpen(true)}
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-amber-400" />
            <span className="hidden md:inline">Motors &amp; Templates</span>
            <span className="md:hidden">Templates</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-50"
            onClick={() => setMaterialsOpen(true)}
          >
            <BookOpen className="mr-1.5 h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden md:inline">Materials</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-50"
            onClick={() => setSweepsOpen(true)}
          >
            <Zap className="mr-1.5 h-3.5 w-3.5 text-sky-400" />
            <span className="hidden md:inline">Parallel Sweeps</span>
            <span className="md:hidden">Sweeps</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-50 hidden sm:inline-flex"
            onClick={() => setScriptOpen(true)}
          >
            <Terminal className="mr-1.5 h-3.5 w-3.5 text-violet-400" />
            <span className="hidden xl:inline">Script</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-50 hidden sm:inline-flex"
            onClick={() => setMcpOpen(true)}
            title="Browser MCP & LLM Tool API (window.femm / WebMCP)"
          >
            <Bot className="mr-1.5 h-3.5 w-3.5 text-cyan-400" />
            <span className="hidden xl:inline">MCP</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-50 md:hidden"
            onClick={() => setMobileInspectorOpen((v) => !v)}
            title="Toggle Inspector"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </Button>

          <Button
            size="sm"
            variant="ghost"
            className="h-8 w-8 px-0 text-slate-300 hover:bg-slate-800 hover:text-slate-50"
            onClick={() => setSettingsOpen(true)}
            title="Workspace Settings (Theme, Text Size, Snapping)"
            aria-label="Workspace Settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </Button>

          <div className="mx-1 h-5 w-px bg-slate-800" />

          <Button
            size="sm"
            variant="outline"
            disabled={isBooting || isMeshing || isSolving || doc.nodes.length === 0}
            onClick={() => void runMeshPreview()}
            className="h-8 border-slate-700 bg-slate-900 px-2.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            {isMeshing ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Grid className="mr-1.5 h-3.5 w-3.5 text-sky-400" />
            )}
            Mesh
          </Button>

          {isSolving ? (
            <Button
              size="sm"
              variant="destructive"
              onClick={cancelSolve}
              className="h-8 px-3 text-xs font-semibold"
            >
              <Square className="mr-1.5 h-3 w-3" /> Cancel
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={isBooting || doc.nodes.length === 0}
              onClick={() => void runSolve()}
              className="h-8 bg-sky-500 px-3.5 text-xs font-semibold text-black hover:bg-sky-400"
            >
              <Play className="mr-1.5 h-3.5 w-3.5 fill-current" /> Solve
            </Button>
          )}
        </div>
      </header>

      {/* Error Toast Banner */}
      {errorMessage && (() => {
        const help = getErrorHelp(errorMessage, doc.physics);
        return (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-rose-500/40 bg-rose-950/90 px-4 py-1.5 text-xs text-rose-100"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-200" />
              <span className="break-words" title={errorMessage}>
                {errorMessage}
              </span>
              {help.hint && (
                <span className="text-rose-200/90">— {help.hint}</span>
              )}
              <a
                href={help.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-medium text-white underline underline-offset-2 hover:text-sky-200"
              >
                {help.label}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <button
              onClick={clearError}
              aria-label="Dismiss error"
              className="shrink-0 text-rose-100 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })()}

      {/* Main 3-Pane CAD & Post-Processing Workspace */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        <LeftToolRail />
        <main className="relative flex-1 min-w-0">
          <FemmCanvas />
        </main>
        <div className="hidden md:flex">
          <InspectorPanel onOpenMaterialLibrary={() => setMaterialsOpen(true)} />
        </div>
        {mobileInspectorOpen && (
          <div className="fixed inset-y-12 right-0 z-40 flex md:hidden shadow-2xl">
            <InspectorPanel onOpenMaterialLibrary={() => setMaterialsOpen(true)} />
          </div>
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-slate-800 bg-slate-950 px-3 text-[0.6875rem] text-slate-400">
        <div className="flex items-center gap-3 truncate">
          <span className="flex items-center gap-1.5 text-slate-300">
            <Cpu className="h-3 w-3 text-emerald-400" />
            Client-Side WASM ({meta.solver}.wasm)
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5 truncate">
            {isBooting && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-sky-400" />}
            <span className="truncate">{statusMessage}</span>
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0 font-mono text-[0.625rem]">
          {lastSolveMs !== null && (
            <span className="text-emerald-400">Last solve: {lastSolveMs.toFixed(0)} ms</span>
          )}
          <span className="hidden sm:inline text-slate-500">
            Upstream femm-qt v{femmVersion} {femmBuild ? `(b${femmBuild})` : ""}
          </span>
          <button
            onClick={() => setLicensesOpen(true)}
            className="text-slate-400 underline hover:text-slate-200"
          >
            MIT / GPL-3.0
          </button>
        </div>
      </footer>

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm">
          <div className="rounded-xl border-2 border-dashed border-sky-400 bg-slate-900/90 px-10 py-8 text-center">
            <Upload className="mx-auto mb-2 h-8 w-8 text-sky-400" />
            <p className="text-base font-semibold text-slate-50">Drop FEMM or DXF File</p>
            <p className="mt-1 text-xs text-slate-400">
              Supports .fem, .fee, .feh, .fec, .ans, .res, .anh, .anc, and .dxf
            </p>
          </div>
        </div>
      )}

      {/* Modals */}
      <TemplateDialog open={templatesOpen} onOpenChange={setTemplatesOpen} />
      <MaterialDialog open={materialsOpen} onOpenChange={setMaterialsOpen} />
      <SweepStudio open={sweepsOpen} onOpenChange={setSweepsOpen} />
      <ScriptConsole open={scriptOpen} onOpenChange={setScriptOpen} />
      <McpDialog open={mcpOpen} onOpenChange={setMcpOpen} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />

      {/* Saved Browser Projects Dialog */}
      <Dialog open={projectsOpen} onOpenChange={setProjectsOpen}>
        <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Saved Browser Projects (IndexedDB)</DialogTitle>
            <DialogDescription className="text-slate-400">
              Projects are stored locally in your browser with zero server storage required.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {savedProjects.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No saved projects yet. Use File → Save to Browser Workspace.
              </p>
            ) : (
              savedProjects.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-50">{p.name}</div>
                    <div className="text-[0.625rem] text-slate-400">
                      {PHYSICS_META[p.physics].name} •{" "}
                      {new Date(p.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        loadDocument(p.doc, p.name, p.id);
                        setProjectsOpen(false);
                      }}
                    >
                      Open
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-rose-400"
                      onClick={async () => {
                        await deleteProjectFromDb(p.id);
                        setSavedProjects(await listSavedProjects());
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Licensing & Upstream Attribution Dialog */}
      <Dialog open={licensesOpen} onOpenChange={setLicensesOpen}>
        <DialogContent className="border-slate-700 bg-slate-900 text-slate-100 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Upstream FEMM 5.0 Attribution &amp; Licenses</DialogTitle>
            <DialogDescription className="text-slate-400">
              Compiled unmodified from David Meeker&apos;s official FEMM 5.0 (<code>dcm3c/femm-qt</code>) via Emscripten WebAssembly.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
            <p>
              <strong>Core Engine, Mesher &amp; Post-Processor (<code>femm_core.wasm</code>):</strong>{" "}
              Built from upstream <code>tangle/</code>, <code>common/</code>, and <code>libfemm/</code> under the{" "}
              <a
                href={withBasePath("/licenses/LICENSE-FEMM-MIT.txt")}
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 underline"
              >
                MIT License
              </a>
              .
            </p>
            <p>
              <strong>Finite Element Solvers (<code>fkn.wasm</code>, <code>belasolv.wasm</code>, <code>hsolv.wasm</code>, <code>csolv.wasm</code>):</strong>{" "}
              Built from upstream <code>solvers/</code> under the{" "}
              <a
                href={withBasePath("/licenses/LICENSE-FEMM-SOLVERS-GPLv3.txt")}
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 underline"
              >
                GNU General Public License v3 or later (GPL-3.0-or-later)
              </a>
              .
            </p>
            <p className="text-slate-400">
              All computation executes 100% locally in your browser&apos;s Web Workers using Emscripten MEMFS — no designs leave your machine.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
