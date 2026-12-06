"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Eye,
  Grid3X3,
  Layers,
  Loader2,
  Maximize2,
  Palette,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  distToArc,
  distToSegment,
  getArcCircle,
  getDocumentBounds,
} from "@/lib/femm/geometry";
import { getRegionColor, getRegionLegend } from "@/lib/femm/region-colors";
import { LENGTH_UNITS, PHYSICS_META } from "@/lib/femm/types";
import { useWorkspaceStore } from "@/lib/store/workspace-store";
import { TEXT_SCALE_FACTORS, useTextScale, useTheme } from "@/lib/theme";
import { getColormapCssGradient } from "@/lib/webgl/colormaps";
import { FemmWebGLRenderer } from "@/lib/webgl/field-renderer";
import { createWheelBudget, zoomFactorForPixels } from "@/lib/webgl/wheel-zoom";

interface Camera {
  cx: number;
  cy: number;
  zoom: number; // CSS pixels per world unit
}

function fmtNum(v: unknown, digits = 4): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1e4 || a < 1e-3) return v.toExponential(digits - 1);
  return v.toPrecision(digits);
}

export function FemmCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<FemmWebGLRenderer | null>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [camera, setCamera] = useState<Camera>({ cx: 0, cy: 0, zoom: 5 });
  const cameraRef = useRef(camera);
  const sizeRef = useRef(size);
  const theme = useTheme();
  const textScale = useTextScale();
  const textScaleFactor = TEXT_SCALE_FACTORS[textScale];
  useEffect(() => {
    cameraRef.current = camera;
    sizeRef.current = size;
  }, [camera, size]);

  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, cx: 0, cy: 0 });
  const boxSelectRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const lastProbeTsRef = useRef(0);
  const lastDocIdRef = useRef<string>("");

  const {
    projectId,
    doc,
    isBooting,
    bootMessage,
    viewMode,
    tool,
    selection,
    contourPoints,
    pendingStartNode,
    defaultArcAngle,
    gridSnap,
    nodeSnap,
    showGrid,
    gridStep,
    showGeometryOverlay,
    showLabelsOverlay,
    showRegionFills,
    mesh,
    regionMesh,
    solution,
    fieldKey,
    fieldData,
    vectorData,
    colormap,
    showDensity,
    showContours,
    numContours,
    showMeshOverlay,
    showVectors,
    autoScale,
    scaleMin,
    scaleMax,
    cursorWorld,
    probeResult,
    pinnedProbe,
    selectedPostLabels,
    setViewMode,
    setSelection,
    setPendingStartNode,
    setContourPoints,
    setSnapOptions,
    setCursorWorld,
    updateDoc,
    probePoint,
    pinProbePoint,
    togglePostLabel,
    evaluateContour,
  } = useWorkspaceStore();

  const screenToWorld = useCallback(
    (sx: number, sy: number, cam = cameraRef.current) => {
      const w = size.width;
      const h = size.height;
      return {
        x: cam.cx + (sx - w / 2) / cam.zoom,
        y: cam.cy - (sy - h / 2) / cam.zoom,
      };
    },
    [size]
  );

  const zoomToFit = useCallback(() => {
    const b = getDocumentBounds(doc);
    const dw = Math.max(1e-3, b.maxX - b.minX);
    const dh = Math.max(1e-3, b.maxY - b.minY);
    const padFactor = 0.86;
    const zoom = Math.min((size.width * padFactor) / dw, (size.height * padFactor) / dh);
    setCamera({
      cx: (b.minX + b.maxX) * 0.5,
      cy: (b.minY + b.maxY) * 0.5,
      zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 5,
    });
  }, [doc, size]);

  // Auto zoom-to-fit whenever a different project is loaded
  useEffect(() => {
    if (projectId !== lastDocIdRef.current && size.width > 100) {
      lastDocIdRef.current = projectId;
      zoomToFit();
    }
  }, [projectId, size.width, zoomToFit]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Init WebGL2 renderer
  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    try {
      const r = new FemmWebGLRenderer(canvas);
      rendererRef.current = r;
      return () => {
        r.destroy();
        rendererRef.current = null;
      };
    } catch (err) {
      console.error("WebGL2 init failed:", err);
    }
  }, []);

  useEffect(() => {
    rendererRef.current?.setColormap(colormap);
  }, [colormap]);

  // Upload mesh / solution geometry into WebGL2 buffers
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    if (viewMode === "solution" && solution) {
      r.uploadMesh(solution.coords, solution.triangles);
    } else if (viewMode === "mesh" && mesh) {
      r.uploadMesh(mesh.coords, mesh.triangles);
    }
  }, [viewMode, solution, mesh]);

  // Upload color-coded block region fills into WebGL2 buffers
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    if (!regionMesh || doc.blockLabels.length === 0) {
      r.clearRegionFills();
      return;
    }
    // Tangle assigns 1-based region_attrib over [NumBlockLabels] only (excluding <No Mesh> holes written to [NumHoles])
    const meshedLabels = doc.blockLabels.filter((b) => b.blockType !== "<No Mesh>");
    const colors = meshedLabels.map(
      (b) => getRegionColor(doc, b.blockType, b.inCircuit).rgba
    );
    r.uploadRegionFills(regionMesh.coords, regionMesh.triangles, regionMesh.regions, colors);
  }, [regionMesh, doc]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !fieldData) return;
    r.uploadFieldValues(fieldData.values);
  }, [fieldData]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !solution) return;
    r.uploadContours(
      solution.coords,
      solution.triangles,
      solution.potential,
      solution.potentialMin,
      solution.potentialMax,
      numContours
    );
  }, [solution, numContours]);

  // Snap point helper
  const snapWorldPoint = useCallback(
    (rawX: number, rawY: number) => {
      if (nodeSnap) {
        const tolWorld = 14 / cameraRef.current.zoom;
        let bestIdx = -1;
        let bestDist = tolWorld;
        for (let i = 0; i < doc.nodes.length; i++) {
          const d = Math.hypot(doc.nodes[i].x - rawX, doc.nodes[i].y - rawY);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          return { x: doc.nodes[bestIdx].x, y: doc.nodes[bestIdx].y, snappedNode: bestIdx };
        }
      }
      if (gridSnap && gridStep > 0) {
        return {
          x: Math.round(rawX / gridStep) * gridStep,
          y: Math.round(rawY / gridStep) * gridStep,
          snappedNode: -1,
        };
      }
      return { x: rawX, y: rawY, snappedNode: -1 };
    },
    [doc.nodes, gridSnap, gridStep, nodeSnap]
  );

  // Main render loop (WebGL2 + Canvas2D overlay)
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const glCanvas = glCanvasRef.current;
    const ovCanvas = overlayCanvasRef.current;
    if (!glCanvas || !ovCanvas) return;

    const pw = Math.floor(size.width * dpr);
    const ph = Math.floor(size.height * dpr);
    if (glCanvas.width !== pw || glCanvas.height !== ph) {
      glCanvas.width = pw;
      glCanvas.height = ph;
    }
    if (ovCanvas.width !== pw || ovCanvas.height !== ph) {
      ovCanvas.width = pw;
      ovCanvas.height = ph;
    }

    // 1. WebGL2 pass
    const r = rendererRef.current;
    const lightCanvas = theme === "light";
    if (r) {
      const minV = autoScale && fieldData ? fieldData.min : scaleMin;
      const maxV = autoScale && fieldData ? fieldData.max : scaleMax;
      r.render({
        width: pw,
        height: ph,
        cx: camera.cx,
        cy: camera.cy,
        zoom: camera.zoom * dpr,
        showRegions:
          showRegionFills &&
          !!regionMesh &&
          (viewMode === "preprocess" || viewMode === "mesh"),
        showDensity: viewMode === "solution" && !!solution && !!fieldData && showDensity,
        minVal: minV,
        maxVal: maxV,
        showMesh:
          (viewMode === "mesh" && !!mesh) ||
          (viewMode === "solution" && !!solution && showMeshOverlay),
        meshColor:
          viewMode === "mesh"
            ? lightCanvas
              ? [0.05, 0.4, 0.58, 0.8]
              : [0.35, 0.78, 0.95, 0.45]
            : lightCanvas
              ? [0.08, 0.1, 0.16, 0.35]
              : [1.0, 1.0, 1.0, 0.16],
        showContours: viewMode === "solution" && !!solution && showContours,
        contourColor: showDensity
          ? [0.06, 0.08, 0.12, 0.72]
          : lightCanvas
            ? [0.02, 0.4, 0.55, 0.95]
            : [0.22, 0.85, 0.96, 0.9],
      });
    }

    // 2. Crisp Canvas2D overlay pass
    const ctx = ovCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const w2s = (wx: number, wy: number) => ({
      x: size.width / 2 + (wx - camera.cx) * camera.zoom,
      y: size.height / 2 - (wy - camera.cy) * camera.zoom,
    });

    // Adaptive engineering grid (only in preprocess/mesh or when density is hidden)
    if (showGrid && (viewMode !== "solution" || !showDensity)) {
      let step: number;
      if (gridSnap && gridStep > 0) {
        // Match the actual snap grid step (coarsen by clean multiples if zoomed far out)
        step = gridStep;
        while (step * camera.zoom < 14) step *= 2;
      } else {
        const minPx = 28;
        const rawStep = minPx / camera.zoom;
        const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, rawStep))));
        const norm = rawStep / mag;
        step = norm < 2 ? mag : norm < 5 ? 2 * mag : 5 * mag;
      }
      const left = camera.cx - size.width / (2 * camera.zoom);
      const right = camera.cx + size.width / (2 * camera.zoom);
      const bottom = camera.cy - size.height / (2 * camera.zoom);
      const top = camera.cy + size.height / (2 * camera.zoom);

      ctx.strokeStyle = lightCanvas ? "rgba(15, 23, 42, 0.12)" : "rgba(148, 163, 184, 0.09)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = Math.floor(left / step) * step; gx <= right; gx += step) {
        const sx = w2s(gx, 0).x;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, size.height);
      }
      for (let gy = Math.floor(bottom / step) * step; gy <= top; gy += step) {
        const sy = w2s(0, gy).y;
        ctx.moveTo(0, sy);
        ctx.lineTo(size.width, sy);
      }
      ctx.stroke();

      // Origin axes
      const origin = w2s(0, 0);
      ctx.strokeStyle =
        doc.problemType === 1
          ? "rgba(217, 119, 6, 0.75)"
          : lightCanvas
            ? "rgba(15, 23, 42, 0.28)"
            : "rgba(148, 163, 184, 0.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(origin.x, 0);
      ctx.lineTo(origin.x, size.height);
      ctx.moveTo(0, origin.y);
      ctx.lineTo(size.width, origin.y);
      ctx.stroke();
    }

    // Vector field arrows in solution mode
    if (viewMode === "solution" && showVectors && vectorData && vectorData.maxMag > 0) {
      const { xs, ys, vxs, vys, maxMag } = vectorData;
      ctx.strokeStyle = lightCanvas ? "rgba(15, 23, 42, 0.8)" : "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < xs.length; i++) {
        const vx = vxs[i];
        const vy = vys[i];
        const m = Math.hypot(vx, vy);
        if (m < maxMag * 0.03) continue;
        const p = w2s(xs[i], ys[i]);
        if (p.x < -20 || p.x > size.width + 20 || p.y < -20 || p.y > size.height + 20) continue;
        const len = 6 + 14 * Math.sqrt(m / maxMag);
        const ux = vx / m;
        const uy = -vy / m; // screen Y inverted
        const ex = p.x + ux * len;
        const ey = p.y + uy * len;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(ex, ey);
        const hx = ex - ux * 4 - uy * 2.4;
        const hy = ey - uy * 4 + ux * 2.4;
        const hx2 = ex - ux * 4 + uy * 2.4;
        const hy2 = ey - uy * 4 - ux * 2.4;
        ctx.moveTo(ex, ey);
        ctx.lineTo(hx, hy);
        ctx.moveTo(ex, ey);
        ctx.lineTo(hx2, hy2);
      }
      ctx.stroke();
    }

    // CAD Geometry overlay (segments, arcs, nodes, block labels)
    if (viewMode !== "solution" || showGeometryOverlay) {
      const selSegs = new Set(selection.segments);
      const selArcs = new Set(selection.arcs);
      const selNodes = new Set(selection.nodes);
      const selLabels = new Set(selection.labels);
      const selPost = new Set(selectedPostLabels);

      // Segments
      for (let i = 0; i < doc.segments.length; i++) {
        const seg = doc.segments[i];
        const n0 = doc.nodes[seg.n0];
        const n1 = doc.nodes[seg.n1];
        if (!n0 || !n1) continue;
        const p0 = w2s(n0.x, n0.y);
        const p1 = w2s(n1.x, n1.y);
        const isSel = selSegs.has(i);
        const hasBdry = Boolean(seg.boundaryMarker || seg.inConductor);
        ctx.strokeStyle = isSel
          ? "#f43f5e"
          : viewMode === "solution"
            ? lightCanvas
              ? "rgba(15, 23, 42, 0.75)"
              : "rgba(241, 245, 249, 0.72)"
            : hasBdry
              ? lightCanvas
                ? "#0369a1"
                : "#38bdf8"
              : lightCanvas
                ? "#334155"
                : "#cbd5e1";
        ctx.lineWidth = isSel ? 2.6 : viewMode === "solution" ? 1.1 : 1.5;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }

      // Arcs
      for (let i = 0; i < doc.arcs.length; i++) {
        const arc = doc.arcs[i];
        const n0 = doc.nodes[arc.n0];
        const n1 = doc.nodes[arc.n1];
        if (!n0 || !n1) continue;
        const circle = getArcCircle(n0, n1, arc.arcLength);
        const isSel = selArcs.has(i);
        const hasBdry = Boolean(arc.boundaryMarker || arc.inConductor);
        ctx.strokeStyle = isSel
          ? "#f43f5e"
          : viewMode === "solution"
            ? lightCanvas
              ? "rgba(15, 23, 42, 0.75)"
              : "rgba(241, 245, 249, 0.72)"
            : hasBdry
              ? lightCanvas
                ? "#0369a1"
                : "#38bdf8"
              : lightCanvas
                ? "#334155"
                : "#cbd5e1";
        ctx.lineWidth = isSel ? 2.6 : viewMode === "solution" ? 1.1 : 1.5;
        ctx.beginPath();
        if (circle) {
          const steps = Math.max(12, Math.ceil(Math.abs(arc.arcLength) / 4));
          for (let s = 0; s <= steps; s++) {
            const ang = circle.startAngle + (circle.sweepRad * s) / steps;
            const pt = w2s(circle.cx + circle.r * Math.cos(ang), circle.cy + circle.r * Math.sin(ang));
            if (s === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
        } else {
          const p0 = w2s(n0.x, n0.y);
          const p1 = w2s(n1.x, n1.y);
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
        }
        ctx.stroke();
      }

      // Nodes: always in preprocess mode, and in solution mode when snapping contours or probes
      const showSolutionSnapNodes =
        viewMode === "solution" && nodeSnap && (tool === "contour" || tool === "probe");
      if (viewMode === "preprocess" || showSolutionSnapNodes) {
        for (let i = 0; i < doc.nodes.length; i++) {
          const n = doc.nodes[i];
          const p = w2s(n.x, n.y);
          const isSel = viewMode === "preprocess" && (selNodes.has(i) || pendingStartNode === i);
          ctx.fillStyle = isSel
            ? "#f43f5e"
            : showSolutionSnapNodes
              ? "#facc15"
              : lightCanvas
                ? "#0369a1"
                : "#38bdf8";
          ctx.beginPath();
          ctx.arc(p.x, p.y, isSel ? 4.5 : showSolutionSnapNodes ? 3.2 : 2.6, 0, Math.PI * 2);
          ctx.fill();
          if (showSolutionSnapNodes) {
            ctx.strokeStyle = "rgba(9, 13, 22, 0.9)";
            ctx.lineWidth = 1.25;
            ctx.stroke();
          }
        }
      }

      // Block Labels (color-coded dots + collision-decluttered high-contrast pill badges)
      if (showLabelsOverlay) {
        const meshedDocLabels = doc.blockLabels.filter((b) => b.blockType !== "<No Mesh>");
        const rawLabels =
          viewMode === "solution" && solution
            ? solution.labels.map((l) => {
                const matchDoc = meshedDocLabels[l.index];
                const info = getRegionColor(doc, l.material, matchDoc?.inCircuit);
                return {
                  idx: l.index,
                  x: l.x,
                  y: l.y,
                  text:
                    matchDoc?.inCircuit && matchDoc.inCircuit !== "<None>"
                      ? `${l.material} [${matchDoc.inCircuit}]`
                      : l.material,
                  selected: selPost.has(l.index),
                  isHole: info.isHole,
                  color: info.hex,
                };
              })
            : doc.blockLabels.map((b, idx) => {
                const info = getRegionColor(doc, b.blockType, b.inCircuit);
                return {
                  idx,
                  x: b.x,
                  y: b.y,
                  text:
                    b.inCircuit && b.inCircuit !== "<None>"
                      ? `${b.blockType} [${b.inCircuit}]`
                      : b.blockType,
                  selected: selLabels.has(idx),
                  isHole: info.isHole,
                  color: info.hex,
                };
              });

        // Find hovered label dot (within 16 px of cursor)
        let hoveredIdx = -1;
        if (cursorWorld) {
          const curScr = w2s(cursorWorld.x, cursorWorld.y);
          let bestDist = 16;
          for (const lbl of rawLabels) {
            const sp = w2s(lbl.x, lbl.y);
            const d = Math.hypot(sp.x - curScr.x, sp.y - curScr.y);
            if (d < bestDist) {
              bestDist = d;
              hoveredIdx = lbl.idx;
            }
          }
        }

        // First pass: draw all crisp color-coded block dots
        const screenLabels = rawLabels
          .map((lbl) => ({
            ...lbl,
            p: w2s(lbl.x, lbl.y),
            hovered: lbl.idx === hoveredIdx,
          }))
          .filter((l) => l.p.x >= -40 && l.p.x <= size.width + 40 && l.p.y >= -30 && l.p.y <= size.height + 30);

        for (const lbl of screenLabels) {
          ctx.fillStyle = lbl.selected ? "#f43f5e" : lbl.hovered ? (lightCanvas ? "#0f172a" : "#ffffff") : lbl.color;
          ctx.beginPath();
          ctx.arc(lbl.p.x, lbl.p.y, lbl.selected || lbl.hovered ? 5 : 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#090d16";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Second pass: collision-avoidant high-contrast pill labels
        const labelFontPx = Math.round(11 * textScaleFactor);
        ctx.font = `500 ${labelFontPx}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
        ctx.textBaseline = "middle";

        // Prioritize: hovered -> selected -> first unique instance of each label text -> remaining
        const seenTexts = new Set<string>();
        const prioritized = [...screenLabels].sort((a, b) => {
          const pa = a.hovered ? 0 : a.selected ? 1 : 2;
          const pb = b.hovered ? 0 : b.selected ? 1 : 2;
          if (pa !== pb) return pa - pb;
          // Prefer labels closer to the outside (larger radius) for cleaner radial placement
          return Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y);
        });
        const uniqueFirst: typeof screenLabels = [];
        const duplicates: typeof screenLabels = [];
        for (const lbl of prioritized) {
          if (lbl.hovered || lbl.selected || !seenTexts.has(lbl.text)) {
            seenTexts.add(lbl.text);
            uniqueFirst.push(lbl);
          } else {
            duplicates.push(lbl);
          }
        }
        const ordered = [...uniqueFirst, ...duplicates];

        interface Box {
          x0: number;
          y0: number;
          x1: number;
          y1: number;
        }
        const placed: Box[] = [];
        const padX = Math.round(6 * textScaleFactor);
        const pillH = Math.round(18 * textScaleFactor);
        const margin = 4;
        const overlaps = (a: Box, b: Box) =>
          !(a.x1 + margin < b.x0 || a.x0 - margin > b.x1 || a.y1 + margin < b.y0 || a.y0 - margin > b.y1);

        const drawPill = (lbl: (typeof screenLabels)[number], bx: number, by: number, bw: number) => {
          const r = 4;
          ctx.fillStyle = lbl.hovered
            ? "rgba(15, 23, 42, 0.96)"
            : "rgba(9, 13, 22, 0.86)";
          ctx.strokeStyle = lbl.selected
            ? "rgba(244, 63, 94, 0.85)"
            : lbl.hovered
              ? "#ffffff"
              : `${lbl.color}88`;
          ctx.lineWidth = lbl.hovered || lbl.selected ? 1.25 : 0.9;

          ctx.beginPath();
          ctx.roundRect(bx, by, bw, pillH, r);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = lbl.selected ? "#fda4af" : lbl.hovered ? "#ffffff" : "#f1f5f9";
          ctx.fillText(lbl.text, bx + padX, by + pillH / 2 + 0.5);
        };

        for (const lbl of ordered) {
          const textW = ctx.measureText(lbl.text).width;
          const bw = textW + padX * 2;
          const { x: px, y: py } = lbl.p;

          // Candidate positions around the block dot: right, above, left, below
          const candidates: Box[] = [
            { x0: px + 8, y0: py - pillH / 2, x1: px + 8 + bw, y1: py + pillH / 2 },
            { x0: px - bw / 2, y0: py - pillH - 7, x1: px + bw / 2, y1: py - 7 },
            { x0: px - 8 - bw, y0: py - pillH / 2, x1: px - 8, y1: py + pillH / 2 },
            { x0: px - bw / 2, y0: py + 7, x1: px + bw / 2, y1: py + 7 + pillH },
          ];

          let chosen: Box | null = null;
          for (const c of candidates) {
            if (c.x0 < 4 || c.x1 > size.width - 4 || c.y0 < 4 || c.y1 > size.height - 4) continue;
            if (!placed.some((b) => overlaps(c, b))) {
              chosen = c;
              break;
            }
          }

          // Always render hovered or selected label on top even if crowded
          if (!chosen && (lbl.hovered || lbl.selected)) {
            chosen = candidates[0];
          }
          if (!chosen) continue;

          placed.push(chosen);
          drawPill(lbl, chosen.x0, chosen.y0, bw);
        }
        ctx.textBaseline = "alphabetic";
      }
    }

    // Active contour line
    if (contourPoints.length > 0) {
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      contourPoints.forEach((pt, i) => {
        const s = w2s(pt.x, pt.y);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      contourPoints.forEach((pt) => {
        const s = w2s(pt.x, pt.y);
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Pinned Field Point Probe marker (Solution mode)
    if (viewMode === "solution" && pinnedProbe) {
      const pp = w2s(pinnedProbe.x, pinnedProbe.y);
      ctx.strokeStyle = "rgba(9, 13, 22, 0.92)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pp.x - 10, pp.y);
      ctx.lineTo(pp.x + 10, pp.y);
      ctx.moveTo(pp.x, pp.y - 10);
      ctx.lineTo(pp.x, pp.y + 10);
      ctx.stroke();

      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pp.x - 10, pp.y);
      ctx.lineTo(pp.x + 10, pp.y);
      ctx.moveTo(pp.x, pp.y - 10);
      ctx.lineTo(pp.x, pp.y + 10);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Live cursor snap reticle for CAD drawing tools (preprocess) and contour/probe (solution)
    const showSnapReticle =
      cursorWorld !== null &&
      ((viewMode === "preprocess" &&
        (tool === "node" || tool === "segment" || tool === "arc" || tool === "label" || tool === "contour")) ||
        (viewMode === "solution" && (tool === "contour" || tool === "probe")));

    if (showSnapReticle && cursorWorld) {
      const snapped = snapWorldPoint(cursorWorld.x, cursorWorld.y);
      const sp = w2s(snapped.x, snapped.y);
      const isNodeSnap = snapped.snappedNode >= 0;

      // Live dashed preview of next contour segment while placing contour points
      if (tool === "contour" && contourPoints.length > 0) {
        const last = contourPoints[contourPoints.length - 1];
        const lp = w2s(last.x, last.y);
        ctx.strokeStyle = "rgba(250, 204, 21, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(lp.x, lp.y);
        ctx.lineTo(sp.x, sp.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (isNodeSnap) {
        // Dark halo keeps the yellow node-snap ring crisp over bright colormaps
        ctx.strokeStyle = "rgba(9, 13, 22, 0.9)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#facc15";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = lightCanvas ? "#0369a1" : "#38bdf8";
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(sp.x - 7, sp.y);
        ctx.lineTo(sp.x + 7, sp.y);
        ctx.moveTo(sp.x, sp.y - 7);
        ctx.lineTo(sp.x, sp.y + 7);
        ctx.stroke();
      }
    }

    // Pending segment/arc preview (shows true curved arc when Draw Arc is active)
    if (pendingStartNode !== null && cursorWorld && doc.nodes[pendingStartNode]) {
      const start = doc.nodes[pendingStartNode];
      const snapped = snapWorldPoint(cursorWorld.x, cursorWorld.y);
      ctx.strokeStyle = lightCanvas ? "#0369a1" : "#38bdf8";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (tool === "arc") {
        const circle = getArcCircle(start, snapped, defaultArcAngle);
        if (circle) {
          const steps = Math.max(16, Math.ceil(Math.abs(defaultArcAngle) / 4));
          for (let s = 0; s <= steps; s++) {
            const ang = circle.startAngle + (circle.sweepRad * s) / steps;
            const pt = w2s(circle.cx + circle.r * Math.cos(ang), circle.cy + circle.r * Math.sin(ang));
            if (s === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
        } else {
          const p0 = w2s(start.x, start.y);
          const p1 = w2s(snapped.x, snapped.y);
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
        }
      } else {
        const p0 = w2s(start.x, start.y);
        const p1 = w2s(snapped.x, snapped.y);
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Rubber-band box select
    if (boxSelectRef.current) {
      const b = boxSelectRef.current;
      ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
      ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
      ctx.lineWidth = 1;
      ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    }
  }, [
    size,
    camera,
    doc,
    viewMode,
    selection,
    contourPoints,
    pendingStartNode,
    showGrid,
    gridSnap,
    nodeSnap,
    gridStep,
    tool,
    defaultArcAngle,
    showGeometryOverlay,
    showLabelsOverlay,
    showRegionFills,
    mesh,
    regionMesh,
    solution,
    fieldData,
    vectorData,
    showDensity,
    showContours,
    showMeshOverlay,
    showVectors,
    autoScale,
    scaleMin,
    scaleMax,
    cursorWorld,
    pinnedProbe,
    selectedPostLabels,
    snapWorldPoint,
    theme,
    textScaleFactor,
  ]);

  // Native listener so preventDefault is honored. React's onWheel is passive,
  // which lets the page scroll and lets Firefox/Edge keep emitting a wheel burst.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const budget = createWheelBudget();
    let pending = 0;
    let raf = 0;
    let pointer = { x: 0, y: 0 };

    const flush = () => {
      raf = 0;
      const pixels = pending;
      pending = 0;
      if (pixels === 0) return;
      const factor = zoomFactorForPixels(pixels);
      const rect = el.getBoundingClientRect();
      const sx = pointer.x - rect.left;
      const sy = pointer.y - rect.top;
      const cam = cameraRef.current;
      const { width, height } = sizeRef.current;
      const beforeX = cam.cx + (sx - width / 2) / cam.zoom;
      const beforeY = cam.cy - (sy - height / 2) / cam.zoom;
      const nextZoom = Math.max(1e-3, Math.min(1e5, cam.zoom * factor));
      setCamera({
        cx: beforeX - (sx - width / 2) / nextZoom,
        cy: beforeY + (sy - height / 2) / nextZoom,
        zoom: nextZoom,
      });
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const applied = budget.take(e.deltaY, e.deltaX, e.deltaMode, el.clientHeight, e.timeStamp);
      if (applied === 0) return;
      pending += applied;
      pointer = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(flush);
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    const rect = overlayCanvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // Middle click, right click, or Alt+left click -> pan
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      isPanningRef.current = true;
      panStartRef.current = { x: sx, y: sy, cx: camera.cx, cy: camera.cy };
      return;
    }

    if (e.button !== 0) return;
    const raw = screenToWorld(sx, sy);
    const snapped = snapWorldPoint(raw.x, raw.y);

    // Solution mode interactions
    if (viewMode === "solution" && solution) {
      if (tool === "contour") {
        const nextPts = [...contourPoints, { x: snapped.x, y: snapped.y }];
        setContourPoints(nextPts);
        if (nextPts.length >= 2) {
          void evaluateContour();
        }
        return;
      }
      if (tool === "probe") {
        void pinProbePoint(snapped.x, snapped.y);
        return;
      }
      // Click nearest block label to toggle for Block Integrals
      const hitTol = 18 / camera.zoom;
      let bestLbl = -1;
      let bestD = hitTol;
      for (const l of solution.labels) {
        const d = Math.hypot(l.x - raw.x, l.y - raw.y);
        if (d < bestD) {
          bestD = d;
          bestLbl = l.index;
        }
      }
      if (bestLbl >= 0) {
        void togglePostLabel(bestLbl);
      } else {
        void probePoint(raw.x, raw.y);
      }
      return;
    }

    // Preprocess CAD tools
    if (tool === "node") {
      updateDoc((d) => ({
        ...d,
        nodes: [
          ...d.nodes,
          { x: snapped.x, y: snapped.y, boundaryMarker: "", inConductor: "", inGroup: 0 },
        ],
      }));
      return;
    }

    if (tool === "segment" || tool === "arc") {
      let nodeIdx = snapped.snappedNode;
      if (nodeIdx < 0) {
        nodeIdx = doc.nodes.length;
        updateDoc((d) => ({
          ...d,
          nodes: [
            ...d.nodes,
            { x: snapped.x, y: snapped.y, boundaryMarker: "", inConductor: "", inGroup: 0 },
          ],
        }));
      }
      if (pendingStartNode === null) {
        setPendingStartNode(nodeIdx);
      } else if (pendingStartNode !== nodeIdx) {
        const n0 = pendingStartNode;
        const n1 = nodeIdx;
        if (tool === "segment") {
          updateDoc((d) => ({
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
        } else {
          updateDoc((d) => ({
            ...d,
            arcs: [
              ...d.arcs,
              {
                n0,
                n1,
                arcLength: defaultArcAngle,
                maxSideLength: 5,
                boundaryMarker: "",
                inConductor: "",
                inGroup: 0,
                hidden: false,
              },
            ],
          }));
        }
        setPendingStartNode(null);
      }
      return;
    }

    if (tool === "label") {
      const defMat = doc.materials[0]?.name || "<None>";
      updateDoc((d) => ({
        ...d,
        blockLabels: [
          ...d.blockLabels,
          {
            x: snapped.x,
            y: snapped.y,
            blockType: defMat,
            maxArea: 0,
            inCircuit: "<None>",
            magDir: 0,
            magDirFctn: "",
            inGroup: 0,
            turns: 1,
            isExternal: false,
            isDefault: false,
          },
        ],
      }));
      return;
    }

    if (tool === "contour") {
      setContourPoints([...contourPoints, { x: snapped.x, y: snapped.y }]);
      return;
    }

    // Select tool: try hit-testing entity first; otherwise start box select
    const tol = 10 / camera.zoom;
    const hitLabel = doc.blockLabels.findIndex((b) => Math.hypot(b.x - raw.x, b.y - raw.y) < tol);
    if (hitLabel >= 0) {
      const next = e.shiftKey
        ? Array.from(new Set([...selection.labels, hitLabel]))
        : [hitLabel];
      setSelection({ nodes: [], segments: [], arcs: [], labels: next });
      return;
    }

    const hitNode = doc.nodes.findIndex((n) => Math.hypot(n.x - raw.x, n.y - raw.y) < tol);
    if (hitNode >= 0) {
      const next = e.shiftKey
        ? Array.from(new Set([...selection.nodes, hitNode]))
        : [hitNode];
      setSelection({ nodes: next, segments: [], arcs: [], labels: [] });
      return;
    }

    let bestSeg = -1;
    let bestSegD = tol;
    for (let i = 0; i < doc.segments.length; i++) {
      const s = doc.segments[i];
      const n0 = doc.nodes[s.n0];
      const n1 = doc.nodes[s.n1];
      if (!n0 || !n1) continue;
      const d = distToSegment(raw.x, raw.y, n0.x, n0.y, n1.x, n1.y);
      if (d < bestSegD) {
        bestSegD = d;
        bestSeg = i;
      }
    }
    if (bestSeg >= 0) {
      const next = e.shiftKey
        ? Array.from(new Set([...selection.segments, bestSeg]))
        : [bestSeg];
      setSelection({ nodes: [], segments: next, arcs: [], labels: [] });
      return;
    }

    let bestArc = -1;
    let bestArcD = tol;
    for (let i = 0; i < doc.arcs.length; i++) {
      const a = doc.arcs[i];
      const n0 = doc.nodes[a.n0];
      const n1 = doc.nodes[a.n1];
      if (!n0 || !n1) continue;
      const d = distToArc(raw.x, raw.y, n0, n1, a);
      if (d < bestArcD) {
        bestArcD = d;
        bestArc = i;
      }
    }
    if (bestArc >= 0) {
      const next = e.shiftKey
        ? Array.from(new Set([...selection.arcs, bestArc]))
        : [bestArc];
      setSelection({ nodes: [], segments: [], arcs: next, labels: [] });
      return;
    }

    // Start box selection
    boxSelectRef.current = { x0: sx, y0: sy, x1: sx, y1: sy };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = overlayCanvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (isPanningRef.current) {
      const dx = sx - panStartRef.current.x;
      const dy = sy - panStartRef.current.y;
      setCamera((c) => ({
        ...c,
        cx: panStartRef.current.cx - dx / c.zoom,
        cy: panStartRef.current.cy + dy / c.zoom,
      }));
      return;
    }

    const raw = screenToWorld(sx, sy);
    setCursorWorld(raw);

    if (boxSelectRef.current) {
      boxSelectRef.current = { ...boxSelectRef.current, x1: sx, y1: sy };
      return;
    }

    // Live throttled point probe in solution mode
    if (viewMode === "solution" && solution && (tool === "probe" || tool === "select")) {
      const now = performance.now();
      if (now - lastProbeTsRef.current > 65) {
        lastProbeTsRef.current = now;
        const target = tool === "probe" ? snapWorldPoint(raw.x, raw.y) : raw;
        void probePoint(target.x, target.y);
      }
    }
  };

  const handleMouseUp = () => {
    isPanningRef.current = false;
    if (boxSelectRef.current) {
      const b = boxSelectRef.current;
      boxSelectRef.current = null;
      if (Math.hypot(b.x1 - b.x0, b.y1 - b.y0) > 6) {
        const pA = screenToWorld(Math.min(b.x0, b.x1), Math.max(b.y0, b.y1));
        const pB = screenToWorld(Math.max(b.x0, b.x1), Math.min(b.y0, b.y1));
        const nodes: number[] = [];
        const labels: number[] = [];
        doc.nodes.forEach((n, i) => {
          if (n.x >= pA.x && n.x <= pB.x && n.y >= pA.y && n.y <= pB.y) nodes.push(i);
        });
        doc.blockLabels.forEach((l, i) => {
          if (l.x >= pA.x && l.x <= pB.x && l.y >= pA.y && l.y <= pB.y) labels.push(i);
        });
        const nodeSet = new Set(nodes);
        const segments = doc.segments
          .map((s, i) => (nodeSet.has(s.n0) && nodeSet.has(s.n1) ? i : -1))
          .filter((i) => i >= 0);
        const arcs = doc.arcs
          .map((a, i) => (nodeSet.has(a.n0) && nodeSet.has(a.n1) ? i : -1))
          .filter((i) => i >= 0);
        setSelection({ nodes, segments, arcs, labels });
      } else {
        setSelection({ nodes: [], segments: [], arcs: [], labels: [] });
      }
    }
  };

  const meta = PHYSICS_META[doc.physics];
  const unitName = LENGTH_UNITS[doc.lengthUnits] ?? "mm";
  const displayMin = autoScale && fieldData ? fieldData.min : scaleMin;
  const displayMax = autoScale && fieldData ? fieldData.max : scaleMax;
  const activeFieldLabel =
    meta.fields.find((f) => f.key === fieldKey)?.label ?? fieldKey;
  const regionLegend = useMemo(() => getRegionLegend(doc), [doc]);
  const hudSnap = useMemo(() => {
    if (!cursorWorld) return null;
    const isSnapTool =
      (viewMode === "preprocess" &&
        (tool === "node" || tool === "segment" || tool === "arc" || tool === "label" || tool === "contour")) ||
      (viewMode === "solution" && (tool === "contour" || tool === "probe"));
    if (!isSnapTool) {
      return { x: cursorWorld.x, y: cursorWorld.y, snappedNode: -1 };
    }
    if (nodeSnap) {
      const tolWorld = 14 / camera.zoom;
      let bestIdx = -1;
      let bestDist = tolWorld;
      for (let i = 0; i < doc.nodes.length; i++) {
        const d = Math.hypot(doc.nodes[i].x - cursorWorld.x, doc.nodes[i].y - cursorWorld.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        return { x: doc.nodes[bestIdx].x, y: doc.nodes[bestIdx].y, snappedNode: bestIdx };
      }
    }
    if (gridSnap && gridStep > 0) {
      return {
        x: Math.round(cursorWorld.x / gridStep) * gridStep,
        y: Math.round(cursorWorld.y / gridStep) * gridStep,
        snappedNode: -1,
      };
    }
    return { x: cursorWorld.x, y: cursorWorld.y, snappedNode: -1 };
  }, [cursorWorld, viewMode, tool, nodeSnap, gridSnap, gridStep, camera.zoom, doc.nodes]);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full touch-none overflow-hidden overscroll-none bg-[#e7edf3] select-none dark:bg-[#0a0f1a]"
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={glCanvasRef}
        className="absolute inset-0 h-full w-full pointer-events-none"
      />
      <canvas
        ref={overlayCanvasRef}
        className="absolute inset-0 h-full w-full cursor-crosshair"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          isPanningRef.current = false;
          setCursorWorld(null);
        }}
      />

      {/* Top Viewport Floating Bar (View Mode Pill + Viewport Controls) */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-2">
        <div className="hidden 2xl:block flex-1" />
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1 shadow-lg backdrop-blur">
          {(
            [
              {
                id: "preprocess",
                label: "Geometry",
                disabled: false,
                disabledReason: "",
              },
              {
                id: "mesh",
                label: mesh ? `Mesh (${mesh.numElements.toLocaleString()})` : "Mesh",
                disabled: !mesh,
                disabledReason:
                  "Mesh not generated yet. Click the Mesh button in the top-right toolbar to build the triangular mesh.",
              },
              {
                id: "solution",
                label: solution ? "Solution" : "Solution (Unsolved)",
                disabled: !solution,
                disabledReason:
                  "No field solution yet. Click the Solve button in the top-right toolbar to run the solver.",
              },
            ] as const
          ).map((tab) => {
            const btn = (
              <button
                onClick={() => {
                  if (!tab.disabled) setViewMode(tab.id);
                }}
                disabled={tab.disabled}
                className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  viewMode === tab.id
                    ? "bg-sky-500 text-black shadow-sm"
                    : "text-slate-300 hover:bg-slate-800 hover:text-slate-50 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-300"
                }`}
              >
                {tab.label}
              </button>
            );

            if (tab.disabled && tab.disabledReason) {
              return (
                <Tooltip key={tab.id}>
                  <TooltipTrigger render={<span className="inline-flex cursor-not-allowed" />}>
                    {btn}
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={8} className="max-w-[240px] text-center">
                    {tab.disabledReason}
                  </TooltipContent>
                </Tooltip>
              );
            }

            return <React.Fragment key={tab.id}>{btn}</React.Fragment>;
          })}
        </div>

        <div className="flex flex-1 justify-end">
          <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 p-1 shadow-lg backdrop-blur">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-slate-300 hover:text-slate-50"
              title="Zoom In"
              onClick={() => setCamera((c) => ({ ...c, zoom: c.zoom * 1.3 }))}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-slate-300 hover:text-slate-50"
              title="Zoom Out"
              onClick={() => setCamera((c) => ({ ...c, zoom: c.zoom / 1.3 }))}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-slate-300 hover:text-slate-50"
              title="Zoom to Fit"
              onClick={zoomToFit}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
            <div className="mx-0.5 h-4 w-px bg-slate-700" />
            <Button
              size="icon"
              variant="ghost"
              className={`h-7 w-7 ${showGrid ? "bg-slate-800 text-sky-400" : "text-slate-400"}`}
              title="Toggle Grid"
              onClick={() => setSnapOptions({ showGrid: !showGrid })}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className={`h-7 w-7 ${showGeometryOverlay ? "bg-slate-800 text-sky-400" : "text-slate-400"}`}
              title="Toggle Geometry Overlay"
              onClick={() => setSnapOptions({ showGeometryOverlay: !showGeometryOverlay })}
            >
              <Layers className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className={`h-7 w-7 ${showRegionFills ? "bg-slate-800 text-sky-400" : "text-slate-400"}`}
              title="Toggle Color-Coded Block Fills"
              onClick={() => setSnapOptions({ showRegionFills: !showRegionFills })}
            >
              <Palette className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className={`h-7 w-7 ${showLabelsOverlay ? "bg-slate-800 text-sky-400" : "text-slate-400"}`}
              title="Toggle Block Labels"
              onClick={() => setSnapOptions({ showLabelsOverlay: !showLabelsOverlay })}
            >
              <Eye className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Region Color Legend (Geometry / Mesh Mode) */}
      {viewMode !== "solution" && showRegionFills && regionLegend.length > 0 && (
        <div className="pointer-events-none absolute bottom-3 right-3 max-w-[210px] rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-2 shadow-lg backdrop-blur">
          <div className="mb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-slate-400">
            Block Regions
          </div>
          <div className="space-y-1">
            {regionLegend.slice(0, 10).map((entry) => (
              <div key={entry.key} className="flex items-center justify-between gap-2 text-[0.6875rem]">
                <span className="flex items-center gap-1.5 truncate text-slate-200">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/25"
                    style={{ backgroundColor: entry.hex }}
                  />
                  <span className="truncate">{entry.key}</span>
                </span>
                <span className="font-mono text-[0.625rem] text-slate-400">{entry.count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Colorbar Legend (Solution Mode) */}
      {viewMode === "solution" && solution && fieldData && showDensity && (
        <div className="absolute right-3 top-14 flex flex-col items-end rounded-lg border border-slate-700/80 bg-slate-900/90 p-2.5 shadow-lg backdrop-blur">
          <div className="mb-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-slate-300">
            {activeFieldLabel}
          </div>
          <div className="flex items-stretch gap-2">
            <div className="flex flex-col justify-between text-right font-mono text-[0.625rem] text-slate-300">
              <span>{fmtNum(displayMax, 3)}</span>
              <span>{fmtNum(displayMin + (displayMax - displayMin) * 0.75, 3)}</span>
              <span>{fmtNum(displayMin + (displayMax - displayMin) * 0.5, 3)}</span>
              <span>{fmtNum(displayMin + (displayMax - displayMin) * 0.25, 3)}</span>
              <span>{fmtNum(displayMin, 3)}</span>
            </div>
            <div
              className="h-40 w-3.5 rounded-sm border border-slate-600/60"
              style={{ background: getColormapCssGradient(colormap) }}
            />
          </div>
          <div className="mt-1 text-[0.625rem] font-mono text-slate-400">{fieldData.unit}</div>
        </div>
      )}

      {/* Bottom-left Coordinate + Live Field Probe HUD */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-md border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 font-mono text-[0.6875rem] text-slate-300 backdrop-blur">
          <Crosshair className="h-3 w-3 text-sky-400" />
          <span>
            {doc.problemType === 1 ? "r" : "x"}:{" "}
            {hudSnap ? hudSnap.x.toFixed(3) : "—"} {unitName}
          </span>
          <span className="text-slate-600">|</span>
          <span>
            {doc.problemType === 1 ? "z" : "y"}:{" "}
            {hudSnap ? hudSnap.y.toFixed(3) : "—"} {unitName}
          </span>
          {hudSnap && hudSnap.snappedNode >= 0 && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-amber-300">Node Snap</span>
            </>
          )}
          {gridSnap && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-amber-300">Grid Snap {gridStep} {unitName}</span>
            </>
          )}
        </div>

        {viewMode === "solution" && probeResult && probeResult.inside && (
          <div className="flex items-center gap-2.5 rounded-md border border-sky-500/40 bg-slate-900/95 px-2.5 py-1 font-mono text-[0.6875rem] text-sky-200 backdrop-blur">
            {doc.physics === 0 && (
              <>
                <span>|B| = {fmtNum(probeResult.Bmag)} T</span>
                <span className="text-slate-600">|</span>
                <span>|H| = {fmtNum(probeResult.Hmag)} A/m</span>
                <span className="text-slate-600">|</span>
                <span>
                  A = {fmtNum((probeResult.A as { re: number })?.re)} Wb/m
                </span>
              </>
            )}
            {doc.physics === 1 && (
              <>
                <span>V = {fmtNum(probeResult.V)} V</span>
                <span className="text-slate-600">|</span>
                <span>|E| = {fmtNum(probeResult.Emag)} V/m</span>
                <span className="text-slate-600">|</span>
                <span>|D| = {fmtNum(probeResult.Dmag)} C/m²</span>
              </>
            )}
            {doc.physics === 2 && (
              <>
                <span>T = {fmtNum(probeResult.T)} K</span>
                <span className="text-slate-600">|</span>
                <span>|F| = {fmtNum(probeResult.Fmag)} W/m²</span>
                <span className="text-slate-600">|</span>
                <span>|G| = {fmtNum(probeResult.Gmag)} K/m</span>
              </>
            )}
            {doc.physics === 3 && (
              <>
                <span>|V| = {fmtNum(probeResult.Vmag)} V</span>
                <span className="text-slate-600">|</span>
                <span>|J| = {fmtNum(probeResult.Jmag)} A/m²</span>
                <span className="text-slate-600">|</span>
                <span>|E| = {fmtNum(probeResult.Emag)} V/m</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Startup loading overlay (prerendered into static HTML so frame 0 shows loading) */}
      {isBooting && doc.nodes.length === 0 && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="flex w-80 max-w-[90%] flex-col items-center gap-3 rounded-xl border border-slate-700/80 bg-slate-900/90 px-6 py-5 text-center shadow-xl backdrop-blur">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-sky-500/40 bg-sky-500/15">
              <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-100">Initializing FEMM Web</p>
              <p className="mt-1 text-xs text-slate-400">{bootMessage}</p>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-sky-500/80" />
            </div>
          </div>
        </div>
      )}

      {/* Helpful empty canvas hint (only after startup finishes) */}
      {!isBooting && doc.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-xl border border-slate-700/80 bg-slate-900/85 px-6 py-4 text-center backdrop-blur">
            <p className="text-sm font-medium text-slate-200">Empty Canvas</p>
            <p className="mt-1 text-xs text-slate-400">
              Draw nodes &amp; segments with the left CAD rail, drag-and-drop a .fem/.fee/.feh/.fec/.dxf file, or open Templates.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
