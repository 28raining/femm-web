import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const wasmDir = path.join(rootDir, "public", "wasm");
const coreDir = process.env.FEMM_CORE_DIR ? path.resolve(process.env.FEMM_CORE_DIR) : wasmDir;
const exDir = path.join(rootDir, "public", "femm-data", "examples");

async function loadFactory(name, dir = wasmDir) {
  const mjsPath = path.join(dir, `${name}.mjs`);
  const mod = await import(pathToFileURL(mjsPath).href);
  return mod.default;
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

function assertApprox(actual, expected, relTol, label) {
  const scale = Math.max(1e-12, Math.abs(expected));
  assert(
    Number.isFinite(actual) && Math.abs(actual - expected) <= relTol * scale,
    `${label}: expected ${expected}, got ${actual}`
  );
}

async function runSolver(solverName, inputFile, extIn, extOut) {
  const factory = await loadFactory(solverName);
  const logs = [];
  const mod = await factory({
    locateFile: (f) => path.join(wasmDir, f),
    print: (s) => logs.push(s),
    printErr: (s) => logs.push(s),
  });
  try {
    mod.FS.mkdir("/work");
  } catch {
    // exists
  }
  const inputText = fs.readFileSync(inputFile, "utf8");
  mod.FS.writeFile(`/work/model${extIn}`, inputText);
  const t0 = performance.now();
  const rc = mod.callMain(["/work/model"]);
  const dt = performance.now() - t0;
  assert(rc === 0, `${solverName} returned exit code ${rc}:\n${logs.join("\n")}`);
  const outText = mod.FS.readFile(`/work/model${extOut}`, { encoding: "utf8" });
  assert(outText.length > 100, `${solverName} produced empty solution`);
  return { outText, dt, logs };
}

async function main() {
  console.log("=== Verifying FEMM 5.0 WebAssembly Modules ===");

  const coreFactory = await loadFactory("femm_core", coreDir);
  const core = await coreFactory({
    locateFile: (f) => path.join(coreDir, f),
  });

  const ver = core.getVersionInfo();
  console.log(`Upstream FEMM core: v${ver.version} (build ${ver.build})`);
  assert(ver.version.startsWith("5.0"), `Unexpected version: ${ver.version}`);

  // 1a. Magnetics (Planar): my_SPM_motor_AGB.fem (Surface PM motor with Air Gap Sliding Band!)
  {
    const femFile = path.join(exDir, "my_SPM_motor_AGB.fem");
    const femText = fs.readFileSync(femFile, "utf8");
    const parsed = core.parseDocument(0, femText);
    assert(parsed.ok, `parseDocument(0) failed: ${parsed.error}`);
    assert(parsed.doc.nodes.length > 20, "Expected motor nodes > 20");
    assert(parsed.doc.materials.length > 2, "Expected motor materials > 2");

    // Round-trip serialize -> re-parse
    const ser = core.serializeDocument(0, parsed.doc);
    assert(ser.ok && ser.text.includes("[Format]"), "serializeDocument(0) failed");

    // Tangle mesh preview
    const mesh = core.meshPreview(0, femText);
    assert(mesh.ok && mesh.numElements > 1000, `meshPreview(0) failed: ${mesh.error}`);
    console.log(`  [Magnetics] meshPreview: ${mesh.numNodes} nodes, ${mesh.numElements} elements`);

    // Solve with fkn.wasm
    const { outText, dt } = await runSolver("fkn", femFile, ".fem", ".ans");
    console.log(`  [Magnetics] fkn.wasm solved my_SPM_motor_AGB.fem in ${dt.toFixed(0)} ms`);

    // Post-process in femm_core.wasm
    const session = new core.SolutionSession();
    const loaded = session.load(0, outText);
    assert(loaded.ok, `SolutionSession.load(0) failed: ${loaded.error}`);
    assert(loaded.numElements > 1000, "Expected > 1000 solved elements");
    const bField = session.getFieldValues("Bmag", 0);
    assert(bField.values.length === loaded.numElements * 3, "Bmag vertex array mismatch");
    assert(bField.max > 0.5 && bField.max < 5.0, `Unexpected max |B|: ${bField.max}`);
    assert(loaded.airGaps.length >= 1, "Expected sliding-band air gap element in SPM motor");
    const gapPlot = session.computeGapPlot(0, 0, 120);
    assert(gapPlot.ok && gapPlot.angles.length === 120 && gapPlot.values.length === 120, "computeGapPlot failed");
    const vecs = session.getVectorField(200, 0);
    assert(vecs.xs.length > 0 && vecs.maxMag > 0, "getVectorField(0) failed");
    const bi = session.computeBlockIntegrals([2]);
    assert(bi.area > 0 && Number.isFinite(bi.energy), "computeBlockIntegrals(0) failed");
    const planarLine = session.computeLinePlot(
      [
        { x: 0.6, y: 0.2 },
        { x: 0.85, y: 0.2 },
      ],
      2,
      200
    );
    assert(
      planarLine.ok && planarLine.dists.length === 200 && planarLine.values.length === 200,
      "Planar magnetics computeLinePlot returned empty/invalid samples"
    );
    assert(
      Math.abs(planarLine.integrals.fluxNormal) > 0 && Math.abs(planarLine.integrals.avgBnormal) > 0,
      "Planar magnetics B.n line integral was zero"
    );
    console.log(
      `  [Magnetics] max |B| = ${bField.max.toFixed(3)} T, air-gap torque = ${loaded.airGaps[0].torque.toFixed(4)} N·m, circuits = ${loaded.circuits.length}`
    );

    // Determinism check: solve twice and compare
    const run2 = await runSolver("fkn", femFile, ".fem", ".ans");
    assert(run2.outText === outText, "fkn.wasm output was not bit-for-bit deterministic!");
    console.log("  [Magnetics] Bit-for-bit determinism verified.");

    // DXF export round-trip
    const dxf = core.exportDXF(0, femText);
    assert(dxf.ok && dxf.dxf.includes("ENTITIES"), "exportDXF failed");
    session.delete();
  }

  // 1b. Magnetics (Axisymmetric): coil.fem — verify B.n line integral & contour CSV samples
  {
    const femFile = path.join(exDir, "coil.fem");
    const { outText, dt } = await runSolver("fkn", femFile, ".fem", ".ans");
    const session = new core.SolutionSession();
    const loaded = session.load(0, outText);
    assert(loaded.ok && loaded.problemType === 1, "Expected axisymmetric coil.fem solution");
    const p0 = session.getPointValues(0.1, 0);
    const p1 = session.getPointValues(10.0, 0);
    assert(p0.inside && p1.inside, "Expected coil.fem contour endpoints inside mesh");
    const lp = session.computeLinePlot(
      [
        { x: 0.1, y: 0 },
        { x: 10.0, y: 0 },
      ],
      2, // B.n Normal
      200
    );
    assert(
      lp.ok && lp.dists.length === 200 && lp.values.length === 200,
      `Axisymmetric magnetics computeLinePlot returned ${lp.dists?.length} samples (expected 200)`
    );
    assert(lp.dists[199] > 9.8, `Unexpected contour length: ${lp.dists[199]}`);
    assert(Math.abs(lp.values[100]) > 0.1, `Expected non-zero B.n along coil.fem contour, got ${lp.values[100]}`);
    assertApprox(lp.integrals.fluxNormal, p1.A.re - p0.A.re, 1e-6, "Axisymmetric fluxNormal");
    assert(Math.abs(lp.integrals.avgBnormal) > 0.1, `Expected non-zero avgBnormal, got ${lp.integrals.avgBnormal}`);
    console.log(
      `  [Magnetics Axi] fkn.wasm solved coil.fem in ${dt.toFixed(0)} ms (fluxNormal=${lp.integrals.fluxNormal.toExponential(3)} Wb, avgBnormal=${lp.integrals.avgBnormal.toFixed(3)} T, samples=${lp.dists.length})`
    );
    session.delete();
  }

  // 2. Electrostatics: bdemo1.fee
  {
    const feeFile = path.join(exDir, "bdemo1.fee");
    const { outText, dt } = await runSolver("belasolv", feeFile, ".fee", ".res");
    const session = new core.SolutionSession();
    const loaded = session.load(1, outText);
    assert(loaded.ok, `SolutionSession.load(1) failed: ${loaded.error}`);
    const vField = session.getFieldValues("V", 0);
    const eField = session.getFieldValues("Emag", 0);
    assert(vField.max > vField.min, "Expected non-trivial electrostatic potential");
    const p0 = session.getPointValues(0.3, 1.5);
    const p1 = session.getPointValues(1.5, 1.5);
    assert(p0.inside && p1.inside, "Expected bdemo1.fee contour endpoints inside mesh");
    const lp = session.computeLinePlot(
      [
        { x: 0.3, y: 1.5 },
        { x: 1.5, y: 1.5 },
      ],
      2,
      200
    );
    assert(lp.ok && lp.dists.length === 200 && lp.values.length === 200, "Elec computeLinePlot failed");
    assertApprox(lp.integrals.etIntegral, p0.V - p1.V, 1e-6, "Elec etIntegral");
    console.log(
      `  [Electrostatics] belasolv.wasm solved bdemo1.fee in ${dt.toFixed(0)} ms (${loaded.numElements} els, V=[${vField.min.toFixed(2)}, ${vField.max.toFixed(2)}] V, max |E|=${eField.max.toExponential(2)} V/m, E.t=${lp.integrals.etIntegral.toFixed(3)} V)`
    );
    session.delete();
  }

  // 3. Heat Flow: htutor.feh
  {
    const fehFile = path.join(exDir, "htutor.feh");
    const { outText, dt } = await runSolver("hsolv", fehFile, ".feh", ".anh");
    const session = new core.SolutionSession();
    const loaded = session.load(2, outText);
    assert(loaded.ok, `SolutionSession.load(2) failed: ${loaded.error}`);
    const tField = session.getFieldValues("T", 0);
    assert(tField.max > tField.min, "Expected temperature gradient");
    const p0 = session.getPointValues(0.5, 1.5);
    const p1 = session.getPointValues(1.5, 1.5);
    assert(p0.inside && p1.inside, "Expected htutor.feh contour endpoints inside mesh");
    const lp = session.computeLinePlot(
      [
        { x: 0.5, y: 1.5 },
        { x: 1.5, y: 1.5 },
      ],
      0,
      200
    );
    assert(lp.ok && lp.dists.length === 200 && lp.values.length === 200, "Heat computeLinePlot failed");
    assertApprox(lp.integrals.gtIntegral, p0.T - p1.T, 1e-6, "Heat gtIntegral");
    assert(
      lp.integrals.avgTemp >= tField.min && lp.integrals.avgTemp <= tField.max,
      `Heat avgTemp out of bounds: ${lp.integrals.avgTemp}`
    );
    console.log(
      `  [Heat Flow] hsolv.wasm solved htutor.feh in ${dt.toFixed(0)} ms (${loaded.numElements} els, T=[${tField.min.toFixed(2)}, ${tField.max.toFixed(2)}] K, avgTemp=${lp.integrals.avgTemp.toFixed(2)} K)`
    );
    session.delete();
  }

  // 4. Current Flow: cdemo2.fec
  {
    const fecFile = path.join(exDir, "cdemo2.fec");
    const { outText, dt } = await runSolver("csolv", fecFile, ".fec", ".anc");
    const session = new core.SolutionSession();
    const loaded = session.load(3, outText);
    assert(loaded.ok, `SolutionSession.load(3) failed: ${loaded.error}`);
    const jField = session.getFieldValues("Jmag", 0);
    assert(jField.max > 0, "Expected non-zero current density");
    const p0 = session.getPointValues(20, 90);
    const p1 = session.getPointValues(100, 90);
    assert(p0.inside && p1.inside, "Expected cdemo2.fec contour endpoints inside mesh");
    const lp = session.computeLinePlot(
      [
        { x: 20, y: 90 },
        { x: 100, y: 90 },
      ],
      2,
      200
    );
    assert(lp.ok && lp.dists.length === 200 && lp.values.length === 200, "Curr computeLinePlot failed");
    assertApprox(lp.integrals.etIntegral, p0.V.re - p1.V.re, 1e-6, "Curr etIntegral");
    assert(Math.abs(lp.integrals.jnIntegral) > 0, "Curr jnIntegral was zero");
    console.log(
      `  [Current Flow] csolv.wasm solved cdemo2.fec in ${dt.toFixed(0)} ms (${loaded.numElements} els, max |J|=${jField.max.toExponential(2)} A/m^2, E.t=${lp.integrals.etIntegral.toFixed(3)} V)`
    );
    session.delete();
  }

  console.log("=== ALL 5 WASM MODULES VERIFIED SUCCESSFULLY ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
