import test from "node:test";
import assert from "node:assert/strict";
import {
  addOpenBoundaryBackgroundLabel,
  resolveOpenBoundaryCircle,
} from "../src/lib/femm/geometry.ts";
import { FEMM_DOCS_URLS, getErrorHelp } from "../src/lib/femm/error-help.ts";

function makeBaseDoc(overrides = {}) {
  return {
    physics: 0,
    problemType: 0,
    coords: 0,
    lengthUnits: 1,
    depth: 1,
    precision: 1e-8,
    minAngle: 30,
    smartMesh: true,
    extRo: 0,
    extRi: 0,
    extZo: 0,
    comment: "",
    nodes: [
      { x: -1, y: -1, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 1, y: -1, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 1, y: 1, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: -1, y: 1, boundaryMarker: "", inConductor: "", inGroup: 0 },
    ],
    segments: [],
    arcs: [],
    blockLabels: [
      {
        x: 0,
        y: 0,
        blockType: "Copper",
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
    materials: [{ name: "Copper" }],
    boundaries: [],
    pointProps: [],
    circuits: [],
    ...overrides,
  };
}

test("resolveOpenBoundaryCircle matches FEMM planar and axisymmetric defaults", () => {
  const planarDoc = makeBaseDoc();
  const autoPlanar = resolveOpenBoundaryCircle(planarDoc, {
    radius: 0,
    cx: 0,
    cy: 0,
    useAuto: true,
  });
  assert.equal(autoPlanar.cx, 0);
  assert.equal(autoPlanar.cy, 0);
  assert.ok(Math.abs(autoPlanar.radius - 0.75 * Math.hypot(2, 2)) < 1e-12);

  const manualPlanar = resolveOpenBoundaryCircle(planarDoc, {
    radius: 5,
    cx: 0.5,
    cy: -0.25,
    useAuto: false,
  });
  assert.deepEqual(manualPlanar, { cx: 0.5, cy: -0.25, radius: 5 });

  const axiDoc = makeBaseDoc({
    problemType: 1,
    nodes: [
      { x: 0.5, y: -1, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 1.5, y: 1, boundaryMarker: "", inConductor: "", inGroup: 0 },
    ],
  });
  const autoAxi = resolveOpenBoundaryCircle(axiDoc, {
    radius: 0,
    cx: 99,
    cy: 99,
    useAuto: true,
  });
  assert.equal(autoAxi.cx, 0);
  assert.equal(autoAxi.cy, 0);
  assert.ok(Math.abs(autoAxi.radius - 1.5 * Math.hypot(1.5, 1)) < 1e-12);
});

test("addOpenBoundaryBackgroundLabel places Air label in gap and auto-creates Air if missing", () => {
  for (const physics of [0, 1, 2, 3]) {
    const orig = makeBaseDoc({ physics, materials: [] });
    const abc = makeBaseDoc({ physics, materials: [{ name: "u1" }] });
    const res = addOpenBoundaryBackgroundLabel(orig, abc, {
      radius: 0,
      cx: 0,
      cy: 0,
      useAuto: true,
    });
    assert.equal(res.added, true);
    assert.equal(res.material, "Air");
    assert.equal(res.doc.blockLabels.length, abc.blockLabels.length + 1);
    const placed = res.doc.blockLabels[res.doc.blockLabels.length - 1];
    assert.equal(placed.blockType, "Air");
    // Must lie strictly between corner radius sqrt(2) and auto R = 0.75 * sqrt(8)
    const r = Math.hypot(placed.x, placed.y);
    assert.ok(r > Math.SQRT2 && r < 0.75 * Math.hypot(2, 2), `Unexpected radius ${r}`);
    assert.ok(res.doc.materials.some((m) => m.name === "Air"));
  }
});

test("addOpenBoundaryBackgroundLabel skips duplicate label if gap already has a block label", () => {
  const orig = makeBaseDoc({
    blockLabels: [
      {
        x: 1.8,
        y: 0,
        blockType: "Air",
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
  });
  const abc = makeBaseDoc({ blockLabels: [...orig.blockLabels] });
  const res = addOpenBoundaryBackgroundLabel(orig, abc, {
    radius: 0,
    cx: 0,
    cy: 0,
    useAuto: true,
  });
  assert.equal(res.added, false);
  assert.equal(res.doc.blockLabels.length, abc.blockLabels.length);
});

test("addOpenBoundaryBackgroundLabel places axisymmetric label at r > 0", () => {
  const axiOrig = makeBaseDoc({
    problemType: 1,
    nodes: [
      { x: 0.5, y: -1, boundaryMarker: "", inConductor: "", inGroup: 0 },
      { x: 1.5, y: 1, boundaryMarker: "", inConductor: "", inGroup: 0 },
    ],
  });
  const axiAbc = makeBaseDoc({ problemType: 1, nodes: [...axiOrig.nodes] });
  const res = addOpenBoundaryBackgroundLabel(axiOrig, axiAbc, {
    radius: 0,
    cx: 0,
    cy: 0,
    useAuto: true,
  });
  assert.equal(res.added, true);
  const placed = res.doc.blockLabels[res.doc.blockLabels.length - 1];
  assert.ok(placed.x > Math.hypot(1.5, 1), `Expected r > maxDist, got ${placed.x}`);
  assert.equal(placed.y, 0);
});

test("getErrorHelp routes solver errors to contextual official femm.info pages", () => {
  const missingMatMag = getErrorHelp(
    "Solver fkn failed (exit 10). Meshing... | Material properties have not been defined for all regions.",
    0
  );
  assert.equal(missingMatMag.url, FEMM_DOCS_URLS.magneticsTutorial);
  assert.ok(missingMatMag.hint?.includes("Block Label"));

  const missingMatElec = getErrorHelp(
    "Material properties have not been defined for all regions.",
    1
  );
  assert.equal(missingMatElec.url, FEMM_DOCS_URLS.electrostaticsTutorial);

  const missingMatHeat = getErrorHelp(
    "Material properties have not been defined for all regions.",
    2
  );
  assert.equal(missingMatHeat.url, FEMM_DOCS_URLS.heatFlowTutorial);

  const abcErr = getErrorHelp("Open boundary failed", 0);
  assert.equal(abcErr.url, FEMM_DOCS_URLS.openBoundary);

  const meshErr = getErrorHelp("Triangle mesh generator failed on small angle", 0);
  assert.equal(meshErr.url, FEMM_DOCS_URLS.faq);

  const otherErr = getErrorHelp("Unexpected serialization error", 0);
  assert.equal(otherErr.url, FEMM_DOCS_URLS.documentation);
});
