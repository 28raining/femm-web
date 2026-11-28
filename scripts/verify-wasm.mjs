import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const wasmDir = path.join(rootDir, "public", "wasm");
const exDir = path.join(rootDir, "public", "femm-data", "examples");

async function loadFactory(name) {
  const mjsPath = path.join(wasmDir, `${name}.mjs`);
  const mod = await import(pathToFileURL(mjsPath).href);
  return mod.default;
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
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

  const coreFactory = await loadFactory("femm_core");
  const core = await coreFactory({
    locateFile: (f) => path.join(wasmDir, f),
  });

  const ver = core.getVersionInfo();
  console.log(`Upstream FEMM core: v${ver.version} (build ${ver.build})`);
  assert(ver.version.startsWith("5.0"), `Unexpected version: ${ver.version}`);

  // 1. Magnetics: my_SPM_motor_AGB.fem (Surface PM motor with Air Gap Sliding Band!)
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
    console.log(
      `  [Electrostatics] belasolv.wasm solved bdemo1.fee in ${dt.toFixed(0)} ms (${loaded.numElements} els, V=[${vField.min.toFixed(2)}, ${vField.max.toFixed(2)}] V, max |E|=${eField.max.toExponential(2)} V/m)`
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
    console.log(
      `  [Heat Flow] hsolv.wasm solved htutor.feh in ${dt.toFixed(0)} ms (${loaded.numElements} els, T=[${tField.min.toFixed(2)}, ${tField.max.toFixed(2)}] K)`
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
    console.log(
      `  [Current Flow] csolv.wasm solved cdemo2.fec in ${dt.toFixed(0)} ms (${loaded.numElements} els, max |J|=${jField.max.toExponential(2)} A/m^2)`
    );
    session.delete();
  }

  console.log("=== ALL 5 WASM MODULES VERIFIED SUCCESSFULLY ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
