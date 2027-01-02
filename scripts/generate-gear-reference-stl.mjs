#!/usr/bin/env node
// One-shot generator for the downloadable gear reference model.
//
// Runs the site's own conversion engine (lib/svg-stl.ts) on the same built-in
// gear sample the home page converter renders (identical path data), at the
// reference inputs: 60 mm width, 3 mm extrusion, Standard 128 curve detail.
// It validates the result before writing anything — byte length 84 + 50 ×
// triangle count, closed/manifold edges, exactly one through-hole, a
// 60 × 60 × 3 mm bounding box, and a positive signed volume near 6,503 mm³ —
// then writes public/models/gear-reference.stl as a binary STL in millimetres.
//
//   node --experimental-strip-types scripts/generate-gear-reference-stl.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { DOMParser } from "linkedom";
import { convertSvg } from "../lib/svg-stl.ts";
// The engine reads DOMParser as a global at conversion time (browser first,
// test/script environments supply their own XML parser).
globalThis.DOMParser = DOMParser;

const WIDTH_MM = 60;
const EXTRUSION_MM = 3;
const CURVE_DETAIL = 128;
const OUT_PATH = "public/models/gear-reference.stl";
const TARGET_VOLUME_MM3 = 6503;
const VOLUME_TOLERANCE_MM3 = 65; // 1% of the reference volume

/** The exact gear drawing the home page sample button uses: 12 teeth, a centre hole (evenodd). */
function gearSampleSvg() {
  const teeth = 12;
  const outer = 90;
  const root = 72;
  const hole = 24;
  const cx = 100;
  const cy = 100;
  const pts = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    pts.push(
      polar(cx, cy, root, a),
      polar(cx, cy, root, a + step * 0.18),
      polar(cx, cy, outer, a + step * 0.3),
      polar(cx, cy, outer, a + step * 0.7),
      polar(cx, cy, root, a + step * 0.82),
    );
  }
  const outline = `M ${pts.join(" L ")} Z`;
  const circle = `M ${cx - hole} ${cy} A ${hole} ${hole} 0 1 0 ${cx + hole} ${cy} A ${hole} ${hole} 0 1 0 ${cx - hole} ${cy} Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path fill-rule="evenodd" d="${outline} ${circle}"/></svg>`;
}
function polar(cx, cy, r, a) {
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
}

function fail(message) {
  console.error(`generate-gear-reference-stl: ${message}`);
  process.exit(1);
}

const outcome = convertSvg(gearSampleSvg(), {
  widthMm: WIDTH_MM,
  extrusionMm: EXTRUSION_MM,
  curveDetail: CURVE_DETAIL,
});
if (!outcome.ok) fail(`conversion failed (${outcome.error.code}): ${outcome.error.message}`);
const result = outcome.result;

const expectedBytes = 84 + 50 * result.triangleCount;
if (result.stl.byteLength !== expectedBytes) {
  fail(`binary STL length ${result.stl.byteLength} != 84 + 50 × ${result.triangleCount} = ${expectedBytes}`);
}
if (!result.finite) fail("mesh holds non-finite coordinates");
if (!result.edgesClosed) fail("mesh is not closed/manifold (an edge is not shared by an even triangle count)");
if (result.holes !== 1) fail(`expected exactly 1 through-hole, got ${result.holes}`);
if (!(Math.abs(result.widthMm - WIDTH_MM) < 1e-6) || !(Math.abs(result.depthMm - WIDTH_MM) < 1e-3) || result.extrusionMm !== EXTRUSION_MM) {
  fail(`bounding box is ${result.widthMm} × ${result.depthMm} × ${result.extrusionMm} mm, expected ${WIDTH_MM} × ${WIDTH_MM} × ${EXTRUSION_MM} mm`);
}
if (!(result.volume > 0) || Math.abs(result.volume - TARGET_VOLUME_MM3) > VOLUME_TOLERANCE_MM3) {
  fail(`signed volume ${result.volume.toFixed(2)} mm³ is not positive and within ${VOLUME_TOLERANCE_MM3} mm³ of ${TARGET_VOLUME_MM3} mm³ — adjust the generation inputs, never the recorded numbers`);
}

mkdirSync("public/models", { recursive: true });
writeFileSync(OUT_PATH, result.stl);
console.log(
  `generate-gear-reference-stl: wrote ${OUT_PATH} — ${result.stl.byteLength} bytes, ` +
  `${result.triangleCount} triangles, ${result.widthMm.toFixed(2)} × ${result.depthMm.toFixed(2)} × ${result.extrusionMm} mm, ` +
  `volume ${result.volume.toFixed(2)} mm³, ${result.holes} through-hole, closed: ${result.edgesClosed}`,
);
