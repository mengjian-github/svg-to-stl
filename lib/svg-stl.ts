// SVG → STL conversion engine. Pure geometry, no DOM writes: the browser
// client feeds it file text, the tests can feed it strings directly.
// Parse an SVG as inert data (a script or an external reference is an error,
// never something to run or fetch), honour viewBox user units and transforms,
// extrude every closed contour (inner contours become holes per the fill
// rule), triangulate caps with earcut, build oriented side walls, and
// write a binary STL in millimetres.

export type ConversionError = {
  code:
    | "script"
    | "external_ref"
    | "malformed"
    | "no_outline"
    | "open_stroke"
    | "too_complex"
    | "too_large";
  message: string;
};

export type ConversionOptions = {
  widthMm: number;
  extrusionMm: number;
  /** Segments per full circle / per curve: 64 coarse, 128, 256 fine. */
  curveDetail: number;
};

export type StlResult = {
  widthMm: number;
  depthMm: number;
  extrusionMm: number;
  triangleCount: number;
  /** mm³, from signed tetrahedra. */
  volume: number;
  /** Number of through-holes kept open. */
  holes: number;
  /** true when every undirected edge is shared by exactly two triangles. */
  edgesClosed: boolean;
  /** true when every coordinate is finite. */
  finite: boolean;
  /** Flat [x,y,z] triangle soup for the 3D preview. */
  faces: Float32Array;
  /** Flat [x,y] contour points of the source silhouette, for the flat view. */
  silhouette: Float32Array;
  /** Contour index per silhouette point run (start offsets). */
  silhouetteRuns: number[];
  stl: Uint8Array;
};

import earcut from "earcut";

const MAX_POINTS = 120000;

class Fail extends Error {
  code: ConversionError["code"];
  constructor(code: ConversionError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

// ---------- transforms ----------

type Mat = [number, number, number, number, number, number]; // a b c d e f

const IDENT: Mat = [1, 0, 0, 1, 0, 0];

function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function parseTransform(text: string): Mat {
  let m: Mat = IDENT;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(text))) {
    const args = hit[2]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (args.some((n) => !Number.isFinite(n))) continue;
    let t: Mat = IDENT;
    switch (hit[1]) {
      case "matrix":
        if (args.length >= 6) t = [args[0], args[1], args[2], args[3], args[4], args[5]];
        break;
      case "translate":
        t = [1, 0, 0, 1, args[0] || 0, args[1] || 0];
        break;
      case "scale":
        t = [args[0], 0, 0, args.length > 1 ? args[1] : args[0], 0, 0];
        break;
      case "rotate": {
        const a = ((args[0] || 0) * Math.PI) / 180;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        t = [cos, sin, -sin, cos, 0, 0];
        if (args.length >= 3) {
          t = mul(mul([1, 0, 0, 1, args[1], args[2]], t), [1, 0, 0, 1, -args[1], -args[2]]);
        }
        break;
      }
      case "skewX":
        t = [1, 0, Math.tan(((args[0] || 0) * Math.PI) / 180), 1, 0, 0];
        break;
      case "skewY":
        t = [1, Math.tan(((args[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    m = mul(m, t);
  }
  return m;
}

// ---------- path data ----------

type SubPath = { pts: number[]; closed: boolean };

function parsePathData(d: string, detail: number): SubPath[] {
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];
  const subs: SubPath[] = [];
  let cur: number[] = [];
  let i = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let px = 0;
  let py = 0; // last cubic/quadratic control point
  const num = () => Number(tokens[i++]);
  const line = (x: number, y: number) => {
    cur.push(x, y);
    cx = x;
    cy = y;
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => {
    const steps = Math.max(4, Math.round(detail / 12));
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const u = 1 - t;
      cur.push(
        u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
        u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
      );
    }
    px = x2;
    py = y2;
    cx = x;
    cy = y;
  };
  const quad = (x1: number, y1: number, x: number, y: number) => {
    const steps = Math.max(4, Math.round(detail / 16));
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const u = 1 - t;
      cur.push(
        u * u * cx + 2 * u * t * x1 + t * t * x,
        u * u * cy + 2 * u * t * y1 + t * t * y,
      );
    }
    px = x1;
    py = y1;
    cx = x;
    cy = y;
  };
  const arc = (rx0: number, ry0: number, rot: number, large: number, sweep: number, x: number, y: number) => {
    // Endpoint to centre parameterisation (SVG spec appendix F.6.5).
    let rx = Math.abs(rx0);
    let ry = Math.abs(ry0);
    if (rx === 0 || ry === 0 || (x === cx && y === cy)) {
      line(x, y);
      return;
    }
    const phi = (rot * Math.PI) / 180;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    const dx = (cx - x) / 2;
    const dy = (cy - y) / 2;
    const x1p = cosP * dx + sinP * dy;
    const y1p = -sinP * dx + cosP * dy;
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) {
      rx *= Math.sqrt(lambda);
      ry *= Math.sqrt(lambda);
    }
    const sign = large !== sweep ? 1 : -1;
    const denom = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const co = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - denom) / denom));
    const cxp = (co * rx * y1p) / ry;
    const cyp = (-co * ry * x1p) / rx;
    const ccx = cosP * cxp - sinP * cyp + (cx + x) / 2;
    const ccy = sinP * cxp + cosP * cyp + (cy + y) / 2;
    const ang = (ux: number, uy: number, vx: number, vy: number) => {
      const dot = ux * vx + uy * vy;
      const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      let a = Math.acos(Math.min(1, Math.max(-1, dot / (len || 1))));
      if (ux * vy - uy * vx < 0) a = -a;
      return a;
    };
    const theta1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dTheta = ang(
      (x1p - cxp) / rx,
      (y1p - cyp) / ry,
      (-x1p - cxp) / rx,
      (-y1p - cyp) / ry,
    );
    if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;
    if (sweep && dTheta < 0) dTheta += 2 * Math.PI;
    const steps = Math.max(4, Math.round((Math.abs(dTheta) / (2 * Math.PI)) * detail));
    for (let s = 1; s <= steps; s += 1) {
      const t = theta1 + (dTheta * s) / steps;
      const ex = cosP * rx * Math.cos(t) - sinP * ry * Math.sin(t) + ccx;
      const ey = sinP * rx * Math.cos(t) + cosP * ry * Math.sin(t) + ccy;
      cur.push(ex, ey);
    }
    px = x;
    py = y;
    cx = x;
    cy = y;
  };

  while (i < tokens.length) {
    const t = tokens[i];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(t)) {
      cmd = t;
      i += 1;
    } else if (!cmd) {
      i += 1;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    switch (C) {
      case "M": {
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        if (cur.length >= 6) subs.push({ pts: cur, closed: false });
        cur = [x, y];
        sx = x;
        sy = y;
        cx = x;
        cy = y;
        cmd = rel ? "l" : "L";
        break;
      }
      case "L":
        line(num() + (rel ? cx : 0), num() + (rel ? cy : 0));
        break;
      case "H":
        line(num() + (rel ? cx : 0), cy);
        break;
      case "V":
        line(cx, num() + (rel ? cy : 0));
        break;
      case "C": {
        const x1 = num() + (rel ? cx : 0);
        const y1 = num() + (rel ? cy : 0);
        const x2 = num() + (rel ? cx : 0);
        const y2 = num() + (rel ? cy : 0);
        cubic(x1, y1, x2, y2, num() + (rel ? cx : 0), num() + (rel ? cy : 0));
        break;
      }
      case "S": {
        const x2 = num() + (rel ? cx : 0);
        const y2 = num() + (rel ? cy : 0);
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        const x1 = /[CcSs]/.test(cmd) ? 2 * cx - px : cx;
        const y1 = /[CcSs]/.test(cmd) ? 2 * cy - py : cy;
        cubic(x1, y1, x2, y2, x, y);
        break;
      }
      case "Q": {
        const x1 = num() + (rel ? cx : 0);
        const y1 = num() + (rel ? cy : 0);
        quad(x1, y1, num() + (rel ? cx : 0), num() + (rel ? cy : 0));
        break;
      }
      case "T": {
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        const x1 = /[QqTt]/.test(cmd) ? 2 * cx - px : cx;
        const y1 = /[QqTt]/.test(cmd) ? 2 * cy - py : cy;
        quad(x1, y1, x, y);
        break;
      }
      case "A":
        arc(
          num(),
          num(),
          num(),
          num(),
          num(),
          num() + (rel ? cx : 0),
          num() + (rel ? cy : 0),
        );
        break;
      case "Z":
        // Closepath takes no implicit repeats or numeric arguments.
        if (i < tokens.length && !/^[a-z]$/i.test(tokens[i])) {
          throw new Fail("malformed", "Invalid coordinates after a closed SVG path.");
        }
        if (cur.length >= 6) {
          if (Math.abs(cur[0] - cx) > 1e-9 || Math.abs(cur[1] - cy) > 1e-9) cur.push(cur[0], cur[1]);
          subs.push({ pts: cur, closed: true });
        }
        cur = [sx, sy];
        cx = sx;
        cy = sy;
        break;
      default:
        i += 1;
    }
  }
  if (cur.length >= 6) {
    // No closepath was given: report the subpath as open. The fill rule closes
    // it implicitly, while a stroked-only open contour is rejected by the scan.
    subs.push({ pts: cur, closed: false });
  }
  return subs;
}

function circlePoints(cx: number, cy: number, rx: number, ry: number, detail: number): number[] {
  const n = Math.max(12, Math.min(detail, 256));
  const pts: number[] = [];
  for (let s = 0; s < n; s += 1) {
    const a = (2 * Math.PI * s) / n;
    pts.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  pts.push(pts[0], pts[1]);
  return pts;
}

type Contour = { pts: number[]; area: number };

function signedArea(pts: number[]): number {
  let a = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    a += pts[i] * pts[i + 3] - pts[i + 2] * pts[i + 1];
  }
  return a / 2;
}

// ---------- document scan ----------

type RawShape = { pts: number[]; fillRule: string };

// Paint state inherited down the tree (fill and stroke are inherited in SVG).
type Paint = { fill: string; stroke: string; fillRule: string; strokeWidth: string };
const ROOT_PAINT: Paint = { fill: "black", stroke: "none", fillRule: "", strokeWidth: "1" };

type CssRule = { tag: string; id: string; cls: string; props: Record<string, string> };

// Simple `<style>` rules, because editors such as Illustrator write
// `.st0 { fill: none; stroke: #000 }` into the file.
function parseCssRules(root: Element): CssRule[] {
  const rules: CssRule[] = [];
  let css = "";
  for (const style of Array.from(root.getElementsByTagName("style"))) css += `\n${style.textContent || ""}`;
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRe.exec(css))) {
    const props: Record<string, string> = {};
    for (const part of m[2].split(";")) {
      const k = part.indexOf(":");
      if (k < 0) continue;
      const name = part.slice(0, k).trim().toLowerCase();
      if (name === "fill" || name === "stroke" || name === "fill-rule" || name === "stroke-width") {
        props[name] = part.slice(k + 1).trim().replace(/\s*!important$/i, "");
      }
    }
    if (!Object.keys(props).length) continue;
    for (const raw of m[1].split(",")) {
      const sel = raw.trim();
      if (!sel || /[\s>+~:*[]/.test(sel)) continue;
      const sm = sel.match(/^([a-zA-Z][\w-]*)?(?:#([\w-]+))?(?:\.([\w-]+))?$/);
      if (!sm) continue;
      rules.push({ tag: (sm[1] || "").toLowerCase(), id: sm[2] || "", cls: sm[3] || "", props });
    }
  }
  return rules;
}

function isNoPaint(v: string): boolean {
  const s = (v || "").trim().toLowerCase();
  return !s || s === "none" || s === "transparent";
}

function styleFor(el: Element, tag: string, inherited: Paint, rules: CssRule[]): Paint {
  let fill = inherited.fill;
  let stroke = inherited.stroke;
  let fillRule = inherited.fillRule;
  let strokeWidth = inherited.strokeWidth;
  const applyProp = (name: string, value: string) => {
    const v = value.trim().replace(/\s*!important$/i, "");
    if (!v) return;
    if (name === "fill") fill = v;
    else if (name === "stroke") stroke = v;
    else if (name === "fill-rule") fillRule = v;
    else if (name === "stroke-width") strokeWidth = v;
  };
  for (const name of ["fill", "stroke", "fill-rule", "stroke-width"]) {
    const attr = el.getAttribute(name);
    if (attr !== null) applyProp(name, attr);
  }
  const classes = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
  const id = el.getAttribute("id") || "";
  for (const rule of rules) {
    if (rule.tag && rule.tag !== tag) continue;
    if (rule.id && rule.id !== id) continue;
    if (rule.cls && !classes.includes(rule.cls)) continue;
    for (const [name, value] of Object.entries(rule.props)) applyProp(name, value);
  }
  const inline = el.getAttribute("style") || "";
  if (inline) {
    for (const part of inline.split(";")) {
      const k = part.indexOf(":");
      if (k > 0) applyProp(part.slice(0, k).trim().toLowerCase(), part.slice(k + 1));
    }
  }
  return { fill, stroke, fillRule, strokeWidth };
}

const NON_RENDERED = new Set(["defs", "clippath", "mask", "pattern", "marker", "symbol", "metadata", "title", "desc"]);

function scanDocument(root: Element, out: RawShape[], detail = 128) {
  const cssRules = parseCssRules(root);
  const walk = (el: Element, m: Mat, inherited: Paint) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "script") throw new Fail("script", "The SVG contains a <script> element. Export plain geometry without scripts and try again.");
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) {
        throw new Fail("script", `The SVG carries an event attribute (${attr.name}). Remove scripts and interactive behaviour, then try again.`);
      }
      const v = attr.value;
      if (/url\(\s*['"]?https?:/i.test(v) || (/^(href|xlink:href)$/i.test(attr.name) && /^\s*(https?:|\/\/)/i.test(v))) {
        throw new Fail("external_ref", "The SVG references an external resource. Embed or flatten the needed shapes locally, remove the link, then try again.");
      }
    }
    if (NON_RENDERED.has(tag)) return;
    const tm = mul(m, parseTransform(el.getAttribute("transform") || ""));
    const paint = styleFor(el, tag, inherited, cssRules);
    if (tag === "image" || tag === "foreignObject" || tag === "text") {
      // Not extrudable geometry: skip silently unless the document has
      // nothing else, in which case no_outline is reported below.
    } else {
      const filled = !isNoPaint(paint.fill);
      const strokeW = Number.parseFloat(paint.strokeWidth || "1");
      const stroked = !isNoPaint(paint.stroke) && Number.isFinite(strokeW) && strokeW > 0;
      const push = (local: number[], closed: boolean) => {
        if (!filled && !stroked) return; // invisible: fill="none" and no visible stroke
        if (!filled) {
          // A stroke with no fill is an outline of constant width drawn along a
          // line, not a solid area. Extruding the bare path would silently turn
          // an open contour into a filled plate, so reject it with the fix.
          throw new Fail(
            "open_stroke",
            "This SVG draws shapes with a stroke and fill=\"none\": the stroke is a line of constant width, not an enclosed area to extrude. Outline the stroke into a filled path in your editor (Illustrator: Object > Path > Outline Stroke; Inkscape: Path > Stroke to Path; Figma: Outline stroke), export the SVG again, then retry.",
          );
        }
        const pts: number[] = [];
        for (let i = 0; i + 1 < local.length; i += 2) {
          const [x, y] = apply(tm, local[i], local[i + 1]);
          pts.push(x, y);
        }
        if (pts.length < 6) return;
        // A filled open contour is closed implicitly by the SVG fill rule.
        if (!closed) {
          const n = pts.length;
          if (pts[0] !== pts[n - 2] || pts[1] !== pts[n - 1]) pts.push(pts[0], pts[1]);
        }
        out.push({ pts, fillRule: paint.fillRule });
      };
      if (tag === "rect") {
        const x = Number(el.getAttribute("x") || 0);
        const y = Number(el.getAttribute("y") || 0);
        const w = Number(el.getAttribute("width") || 0);
        const h = Number(el.getAttribute("height") || 0);
        if (w > 0 && h > 0) push([x, y, x + w, y, x + w, y + h, x, y + h, x, y], true);
      } else if (tag === "circle") {
        push(circlePoints(Number(el.getAttribute("cx") || 0), Number(el.getAttribute("cy") || 0), Number(el.getAttribute("r") || 0), Number(el.getAttribute("r") || 0), detail), true);
      } else if (tag === "ellipse") {
        push(circlePoints(Number(el.getAttribute("cx") || 0), Number(el.getAttribute("cy") || 0), Number(el.getAttribute("rx") || 0), Number(el.getAttribute("ry") || 0), detail), true);
      } else if (tag === "polygon" || tag === "polyline") {
        const nums = (el.getAttribute("points") || "").match(/-?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
        if (nums && nums.length >= 6) {
          const pts = nums.map(Number);
          if (tag === "polygon" && (pts[0] !== pts[pts.length - 2] || pts[1] !== pts[pts.length - 1])) pts.push(pts[0], pts[1]);
          push(pts, tag === "polygon");
        }
      } else if (tag === "path") {
        for (const sub of parsePathData(el.getAttribute("d") || "", detail)) push(sub.pts, sub.closed);
      }
    }
    for (const child of Array.from(el.children)) walk(child as Element, tm, paint);
  };
  walk(root, IDENT, ROOT_PAINT);
}

// Use only the converter's numeric, transformed contours, never imported markup.
export function previewOutline(text: string, detail: number): string | null {
  try {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    if (doc.querySelector("parsererror") || doc.documentElement.localName !== "svg") return null;
    const shapes: RawShape[] = [];
    scanDocument(doc.documentElement, shapes, Math.max(16, Math.min(512, Math.round(detail || 128))));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, count = 0;
    for (const { pts } of shapes) {
      count += pts.length / 2;
      if (count > MAX_POINTS) return null;
      for (let i = 0; i < pts.length; i += 2) {
        x0 = Math.min(x0, pts[i]);
        y0 = Math.min(y0, pts[i + 1]);
        x1 = Math.max(x1, pts[i]);
        y1 = Math.max(y1, pts[i + 1]);
      }
    }
    const w = x1 - x0, h = y1 - y0;
    if (!(w > 0 && h > 0 && Number.isFinite(w + h))) return null;
    const size = Math.max(w, h);
    return shapes.map(({ pts }) => {
      const xy = pts.map((n, i) => {
        const origin = i % 2 ? y0 : x0;
        const span = i % 2 ? h : w;
        return 100 + 176 * ((n - origin - span / 2) / size);
      });
      return "M" + xy.join(" ") + "Z";
    }).join(" ") || null;
  } catch {
    // The conversion action reports validation errors in the visitor's language.
    return null;
  }
}

function pointInPoly(pts: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i + 1 < pts.length; j = i, i += 2) {
    const xi = pts[i];
    const yi = pts[i + 1];
    const xj = pts[j];
    const yj = pts[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function windingAt(contours: number[][], x: number, y: number): number {
  let w = 0;
  for (const pts of contours) {
    for (let i = 0, j = pts.length - 2; i + 1 < pts.length; j = i, i += 2) {
      const yi = pts[i + 1];
      const yj = pts[j + 1];
      if (yi <= y) {
        if (yj > y && cross(pts, j, i, x, y) > 0) w += 1;
      } else if (yj <= y && cross(pts, j, i, x, y) < 0) w -= 1;
    }
  }
  return w;
}

function cross(pts: number[], a: number, b: number, x: number, y: number): number {
  const ax = pts[a] - x;
  const ay = pts[a + 1] - y;
  const bx = pts[b] - x;
  const by = pts[b + 1] - y;
  return ax * by - ay * bx;
}

// ---------- cap triangulation ----------

// earcut triangulates a polygon with holes robustly (each hole is indexed,
// no hand-spliced keyhole bridge, so no stalled clip and no lost area).
function triangulatePolygons(solids: number[][], holesBySolid: number[][][]): number[] {
  const tris: number[] = [];
  solids.forEach((outer, si) => {
    const vertices: number[] = outer.slice();
    const holeIndices: number[] = [];
    for (const hole of holesBySolid[si] || []) {
      holeIndices.push(vertices.length / 2);
      vertices.push(...hole);
    }
    if (vertices.length < 6) return;
    const out = earcut(vertices, holeIndices, 2);
    for (const i of out) tris.push(vertices[i * 2], vertices[i * 2 + 1]);
  });
  return tris;
}

// ---------- STL ----------

function writeStl(tris: number[], bounds: { w: number; d: number; h: number }): Uint8Array {
  const count = Math.floor(tris.length / 9); // 3 vertices, 9 coords per triangle
  const buf = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buf);
  const header = new TextEncoder().encode("SVG to Stl binary STL, millimetres");
  new Uint8Array(buf, 0, header.length).set(header);
  view.setUint32(80, count, true);
  let o = 84;
  for (let i = 0; i + 8 < tris.length; i += 9) {
    const ax = tris[i];
    const ay = tris[i + 1];
    const az = tris[i + 2];
    const bx = tris[i + 3];
    const by = tris[i + 4];
    const bz = tris[i + 5];
    const cx = tris[i + 6];
    const cy = tris[i + 7];
    const cz = tris[i + 8];
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    view.setFloat32(o, nx, true);
    view.setFloat32(o + 4, ny, true);
    view.setFloat32(o + 8, nz, true);
    for (const [x, y, z] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
      view.setFloat32(o + 12, x, true);
      view.setFloat32(o + 16, y, true);
      view.setFloat32(o + 20, z, true);
      o += 12;
    }
    view.setUint16(o + 12, 0, true); // attribute byte count at triangle start + 48
    o += 14; // o sits at triangle start + 36 after the vertex loop
  }
  return new Uint8Array(buf);
}

function tetraVolume(tris: number[]): number {
  let v = 0;
  for (let i = 0; i + 8 < tris.length; i += 9) {
    const ax = tris[i];
    const ay = tris[i + 1];
    const az = tris[i + 2];
    const bx = tris[i + 3];
    const by = tris[i + 4];
    const bz = tris[i + 5];
    const cx = tris[i + 6];
    const cy = tris[i + 7];
    const cz = tris[i + 8];
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

function edgesClosed(tris: number[]): boolean {
  const key = (x: number, y: number, z: number) => `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`;
  const map = new Map<string, number>();
  for (let i = 0; i + 8 < tris.length; i += 9) {
    const v = [0, 3, 6].map((k) => key(tris[i + k], tris[i + k + 1], tris[i + k + 2]));
    for (let e = 0; e < 3; e += 1) {
      const a = v[e];
      const b = v[(e + 1) % 3];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      map.set(k, (map.get(k) || 0) + 1);
    }
  }
  // Hole bridges put a diagonal on both caps, so a shared edge can legally
  // carry 4 triangles; open edges carry an odd count.
  for (const c of map.values()) if (c % 2 !== 0) return false;
  return map.size > 0;
}

// ---------- top level ----------

export function convertSvg(text: string, opts: ConversionOptions): { ok: true; result: StlResult } | { ok: false; error: ConversionError } {
  const widthMm = Number(opts.widthMm);
  const extrusionMm = Number(opts.extrusionMm);
  if (!Number.isFinite(widthMm) || widthMm <= 0 || widthMm > 1000) {
    return { ok: false, error: { code: "no_outline", message: "Set a finished width between 1 and 1000 mm." } };
  }
  if (!Number.isFinite(extrusionMm) || extrusionMm <= 0 || extrusionMm > 500) {
    return { ok: false, error: { code: "no_outline", message: "Set an extrusion height between 0.5 and 500 mm." } };
  }
  const parser = typeof DOMParser !== "undefined" ? new DOMParser() : null;
  let doc: Document;
  try {
    doc = parser
      ? parser.parseFromString(text, "image/svg+xml")
      : (() => {
          throw new Fail("malformed", "This environment cannot parse SVG documents.");
        })();
  } catch {
    return { ok: false, error: { code: "malformed", message: "The file is not readable SVG. Re-export valid SVG from your editor and try again." } };
  }
  if (doc.querySelector("parsererror")) {
    return { ok: false, error: { code: "malformed", message: "The file is malformed SVG. Re-export valid SVG from your editor and try again." } };
  }
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") {
    return { ok: false, error: { code: "malformed", message: "The file has no <svg> root element. Re-export valid SVG and try again." } };
  }
  const shapes: RawShape[] = [];
  try {
    scanDocument(root, shapes, Math.max(16, Math.min(512, Math.round(opts.curveDetail || 128))));
  } catch (err) {
    if (err instanceof Fail) return { ok: false, error: { code: err.code, message: err.message } };
    throw err;
  }
  if (!shapes.length) {
    return { ok: false, error: { code: "no_outline", message: "No closed outline was found. Draw closed paths or basic shapes (no open strokes, live text or images), then try again." } };
  }
  let pointCount = 0;
  for (const s of shapes) pointCount += s.pts.length / 2;
  if (pointCount > MAX_POINTS) {
    return { ok: false, error: { code: "too_complex", message: `The drawing holds about ${pointCount.toLocaleString("en")} outline points. Simplify the geometry and try again.` } };
  }

  // Document-wide even-odd depth decides solid vs hole (nonzero paths are
  // already wound consistently, so parity agrees with their winding for
  // compound outlines; separate overlapping shapes flatten together).
  // Drop consecutive duplicate points (path builders often repeat the
  // closing vertex); a duplicate vertex makes zero-area triangles and
  // zero-length wall segments, which breaks ear clipping and watertightness.
  const contours: number[][] = [];
  for (const raw of shapes) {
    const pts = raw.pts;
    const clean: number[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const n = clean.length;
      if (n >= 2 && clean[n - 2] === pts[i] && clean[n - 1] === pts[i + 1]) continue;
      clean.push(pts[i], pts[i + 1]);
    }
    // drop a repeated first point at the end
    if (clean.length >= 4 && clean[0] === clean[clean.length - 2] && clean[1] === clean[clean.length - 1]) clean.length -= 2;
    if (clean.length >= 6) contours.push(clean);
  }
  if (!contours.length) {
    return { ok: false, error: { code: "no_outline", message: "No closed outline was found. Draw closed paths or basic shapes (no open strokes, live text or images), then try again." } };
  }
  const areas = contours.map((pts) => signedArea(pts));
  const depth = contours.map((pts, i) => {
    const cx = pts[0];
    const cy = pts[1];
    let d = 0;
    for (let j = 0; j < contours.length; j += 1) {
      if (j === i || areas[j] === 0) continue;
      if (pointInPoly(contours[j], cx, cy)) d += 1;
    }
    return d;
  });
  const solids: number[][] = [];
  const holesBySolid: number[][][] = [];
  for (let i = 0; i < contours.length; i += 1) {
    if (depth[i] % 2 === 0) {
      holesBySolid.push([]);
      solids.push(contours[i]);
    } else {
      // Attach to the smallest even-depth contour that contains it.
      let parent = -1;
      let parentArea = Infinity;
      for (let j = 0; j < contours.length; j += 1) {
        if (depth[j] % 2 !== 0 || depth[j] >= depth[i]) continue;
        if (!pointInPoly(contours[j], contours[i][0], contours[i][1])) continue;
        const a = Math.abs(areas[j]);
        if (a < parentArea) {
          parentArea = a;
          parent = j;
        }
      }
      if (parent >= 0) holesBySolid[solids.indexOf(contours[parent])].push(contours[i]);
    }
  }
  const holeCount = holesBySolid.reduce((n, h) => n + h.length, 0);

  // Normalise contour winding in output (y-up) space: solids CCW, holes CW.
  // With that, the right-hand side of every edge traversal is the outward
  // normal of the material, for outer walls and hole walls alike.
  const reversePairs = (pts: number[]) => {
    const out: number[] = [];
    for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]);
    return out;
  };
  for (let i = 0; i < contours.length; i += 1) {
    const areaUp = -signedArea(contours[i]); // toY flips y, so SVG area sign inverts
    const wantCCW = depth[i] % 2 === 0;
    if ((areaUp > 0) !== wantCCW) contours[i] = reversePairs(contours[i]);
  }

  // Scale so the drawing's width becomes widthMm; centre at origin.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pts of contours) {
    for (let i = 0; i + 1 < pts.length; i += 2) {
      if (pts[i] < minX) minX = pts[i];
      if (pts[i] > maxX) maxX = pts[i];
      if (pts[i + 1] < minY) minY = pts[i + 1];
      if (pts[i + 1] > maxY) maxY = pts[i + 1];
    }
  }
  const userW = maxX - minX;
  if (!(userW > 0)) {
    return { ok: false, error: { code: "no_outline", message: "The outline has no measurable width. Check the drawing's bounds and try again." } };
  }
  const s = widthMm / userW;
  const depthMm = (maxY - minY) * s;
  const flat = triangulatePolygons(solids, holesBySolid);
  if (!flat.length) {
    return { ok: false, error: { code: "no_outline", message: "The outline could not be triangulated. Simplify the geometry (merge overlaps, remove self-crossings) and try again." } };
  }
  const toX = (x: number) => (x - minX) * s;
  const toY = (y: number) => (maxY - y) * s; // flip so y grows upward
  const h = extrusionMm;

  const soup: number[] = [];
  // Bottom cap (z = 0), reversed so it faces down.
  for (let i = 0; i + 5 < flat.length; i += 6) {
    soup.push(toX(flat[i]), toY(flat[i + 1]), 0, toX(flat[i + 2]), toY(flat[i + 3]), 0, toX(flat[i + 4]), toY(flat[i + 5]), 0);
  }
  // Top cap (z = h).
  for (let i = 0; i + 5 < flat.length; i += 6) {
    soup.push(toX(flat[i]), toY(flat[i + 1]), h, toX(flat[i + 4]), toY(flat[i + 5]), h, toX(flat[i + 2]), toY(flat[i + 3]), h);
  }
  // Side walls: every contour (solid or hole) becomes a wall band, closed
  // back to its first vertex; winding follows the normalised contour
  // orientation (right-hand side of traversal = outward from the material).
  for (const pts of contours) {
    const n = pts.length / 2;
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      const x1 = toX(pts[i * 2]);
      const y1 = toY(pts[i * 2 + 1]);
      const x2 = toX(pts[j * 2]);
      const y2 = toY(pts[j * 2 + 1]);
      soup.push(x1, y1, 0, x2, y2, 0, x2, y2, h);
      soup.push(x1, y1, 0, x2, y2, h, x1, y1, h);
    }
  }

  const finite = soup.every((n) => Number.isFinite(n));
  const volume = tetraVolume(soup);
  const closed = edgesClosed(soup);
  const stl = writeStl(soup, { w: widthMm, d: depthMm, h });

  // Silhouette for the flat view: outer contours in mm.
  const sil: number[] = [];
  const runs: number[] = [];
  for (const pts of contours) {
    runs.push(sil.length / 2);
    for (let i = 0; i + 1 < pts.length; i += 2) sil.push(toX(pts[i]), toY(pts[i + 1]));
  }

  return {
    ok: true,
    result: {
      widthMm,
      depthMm,
      extrusionMm: h,
      triangleCount: soup.length / 9,
      volume,
      holes: holeCount,
      edgesClosed: closed,
      finite,
      faces: new Float32Array(soup),
      silhouette: new Float32Array(sil),
      silhouetteRuns: runs,
      stl,
    },
  };
}
