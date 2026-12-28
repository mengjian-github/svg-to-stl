"use client";

// The converter tool. File text is parsed as inert data by lib/svg-stl.ts —
// nothing leaves the browser and nothing in the file is ever executed.

import { useCallback, useEffect, useRef, useState } from "react";
import { convertSvg, type ConversionError, type StlResult } from "@/lib/svg-stl";
import type { UiStrings } from "@/lib/ui-strings";
import { formatNumber } from "@/lib/ui-strings";

type Phase = "empty" | "ready" | "processing" | "success" | "validation_error" | "runtime_error";

const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** A real gear drawing as SVG text: 12 teeth, a centre hole (evenodd). */
function gearSampleSvg(): string {
  const teeth = 12;
  const outer = 90;
  const root = 72;
  const hole = 24;
  const cx = 100;
  const cy = 100;
  const pts: string[] = [];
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
  const outline = `M ${pts.map((p) => p).join(" L ")} Z`;
  const circle = `M ${cx - hole} ${cy} A ${hole} ${hole} 0 1 0 ${cx + hole} ${cy} A ${hole} ${hole} 0 1 0 ${cx - hole} ${cy} Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path fill-rule="evenodd" d="${outline} ${circle}"/></svg>`;
}
function polar(cx: number, cy: number, r: number, a: number): string {
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
}

export default function Converter({ t, language }: { t: UiStrings; language: string }) {
  const [phase, setPhase] = useState<Phase>("empty");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileText, setFileText] = useState<string | null>(null);
  const [widthMm, setWidthMm] = useState("20");
  const [extrusionMm, setExtrusionMm] = useState("2");
  const [curveDetail, setCurveDetail] = useState("128");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [result, setResult] = useState<StlResult | null>(null);
  const [downloadName, setDownloadName] = useState("model.stl");
  const [isDrag, setIsDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef({ yaw: 0.7, pitch: -0.45, zoom: 1 });

  const errorFor = useCallback(
    (e: ConversionError): string => {
      switch (e.code) {
        case "script":
          return t.errorScript;
        case "external_ref":
          return t.errorExternal;
        case "malformed":
          return t.errorMalformed;
        case "no_outline":
          return t.errorNoOutline;
        case "too_complex":
          return t.errorTooComplex;
        default:
          return t.errorUnknown;
      }
    },
    [t],
  );

  const acceptFile = useCallback(
    async (file: File) => {
      setErrorText(null);
      setResult(null);
      setPhase("ready");
      if (file.size > MAX_FILE_BYTES) {
        setErrorText(t.fileTooLarge);
        setFileName(file.name);
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        setErrorText(t.errorUnknown);
        return;
      }
      setFileName(file.name);
      setFileText(text);
      setDownloadName(`${file.name.replace(/\.[^.]*$/, "")}.stl`);
    },
    [t],
  );

  const loadSample = useCallback(() => {
    setErrorText(null);
    setResult(null);
    setPhase("ready");
    setFileName("sample-gear.svg");
    setFileText(gearSampleSvg());
    setDownloadName("sample-gear.stl");
  }, []);

  const convert = useCallback(() => {
    if (!fileText) return;
    setErrorText(null);
    setPhase("processing");
    const run = () => {
      try {
        const width = Number(widthMm);
        const extrusion = Number(extrusionMm);
        if (!(width > 0) || !(extrusion > 0)) {
          setErrorText(t.errorMalformed);
          setPhase("validation_error");
          return;
        }
        const outcome = convertSvg(fileText, { widthMm: width, extrusionMm: extrusion, curveDetail: Number(curveDetail) });
        if (outcome.ok) {
          setResult(outcome.result);
          setPhase("success");
        } else {
          setErrorText(errorFor(outcome.error));
          setPhase("validation_error");
        }
      } catch {
        setErrorText(t.errorUnknown);
        setPhase("runtime_error");
      }
    };
    // One frame so the processing state paints before the (fast, local) work.
    requestAnimationFrame(() => setTimeout(run, 0));
  }, [curveDetail, errorFor, extrusionMm, fileText, t, widthMm]);

  const reset = useCallback(() => {
    setPhase("empty");
    setFileName(null);
    setFileText(null);
    setResult(null);
    setErrorText(null);
    setWidthMm("20");
    setExtrusionMm("2");
    setCurveDetail("128");
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  // The result lands where the visitor is already looking.
  useEffect(() => {
    if (phase === "success" && resultRef.current) {
      resultRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [phase]);

  // 3D preview: painter's-algorithm canvas, drag to rotate, wheel to zoom.
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !result) return;
    let raf = 0;
    const draw = () => {
      const view = viewRef.current;
      renderFaces(canvas, result, view.yaw, view.pitch, view.zoom);
      raf = 0;
    };
    draw();
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (ev: PointerEvent) => {
      dragging = true;
      lastX = ev.clientX;
      lastY = ev.clientY;
      canvas.setPointerCapture(ev.pointerId);
    };
    const onMove = (ev: PointerEvent) => {
      if (!dragging) return;
      viewRef.current.yaw += (ev.clientX - lastX) * 0.01;
      viewRef.current.pitch = Math.max(-1.4, Math.min(1.4, viewRef.current.pitch + (ev.clientY - lastY) * 0.01));
      lastX = ev.clientX;
      lastY = ev.clientY;
      schedule();
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      viewRef.current.zoom = Math.max(0.4, Math.min(3, viewRef.current.zoom * (ev.deltaY < 0 ? 1.08 : 0.93)));
      schedule();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [result]);

  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!result) {
      setDownloadUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([result.stl as unknown as BlobPart], { type: "model/stl" }));
    setDownloadUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const notReady = phase === "empty" || !fileText;
  const label = notReady ? t.startNotReady : phase === "processing" ? t.startWorking : t.startReady;
  const hasError = phase === "validation_error" || phase === "runtime_error";

  const silhouettePath = fileText && !hasError ? silhouetteSvgPath(fileText) : null;

  return (
    <section
      id="converter"
      className="sv-tool"
      data-capability="svg-stl-converter"
      data-operation="file-transform"
      data-state={hasError ? "error" : phase}
      aria-label="SVG to STL converter"
    >
      <div className="sv-tool-col">
        {fileName && fileText ? (
          <div className="sv-file-chip">
            <span className="sv-file-name">{fileName}</span>
            <button type="button" className="sv-button-secondary" onClick={reset}>
              {t.reset}
            </button>
          </div>
        ) : (
          <div
            className={`sv-drop${isDrag ? " is-drag" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={t.chooseFile}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" || ev.key === " ") inputRef.current?.click();
            }}
            onDragOver={(ev) => {
              ev.preventDefault();
              setIsDrag(true);
            }}
            onDragLeave={() => setIsDrag(false)}
            onDrop={(ev) => {
              ev.preventDefault();
              setIsDrag(false);
              const file = ev.dataTransfer.files?.[0];
              if (file) void acceptFile(file);
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M12 16V4m0 0 4 4m-4-4L8 8" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" />
            </svg>
            <span className="sv-drop-hint">{t.dropHint}</span>
            <span className="sv-button" aria-hidden="true">
              {t.chooseFile}
            </span>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".svg,image/svg+xml"
          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}
          data-tool-input="source"
          aria-label={t.chooseFile}
          onChange={(ev) => {
            const file = ev.target.files?.[0];
            if (file) void acceptFile(file);
          }}
        />

        {silhouettePath ? (
          <svg className="sv-silhouette" viewBox="0 0 200 200" role="img" aria-label={t.silhouette}>
            <path d={silhouettePath} fill="#1d3560" stroke="#9fbbe8" strokeWidth="1.5" fillRule="evenodd" />
          </svg>
        ) : null}

        <button type="button" className="sv-button-secondary" onClick={loadSample} data-shipsite-sample="gear">
          {t.tryGear}
        </button>

        <div className="sv-fields">
          <div className="sv-field">
            <label htmlFor="width-mm">{t.widthMm}</label>
            <input
              id="width-mm"
              data-tool-input="width-mm"
              type="number"
              inputMode="decimal"
              min="1"
              max="500"
              step="0.5"
              value={widthMm}
              onChange={(ev) => setWidthMm(ev.target.value)}
            />
          </div>
          <div className="sv-field">
            <label htmlFor="extrusion-mm">{t.extrusionMm}</label>
            <input
              id="extrusion-mm"
              data-tool-input="extrusion-mm"
              type="number"
              inputMode="decimal"
              min="0.5"
              max="200"
              step="0.5"
              value={extrusionMm}
              onChange={(ev) => setExtrusionMm(ev.target.value)}
            />
          </div>
          <div className="sv-field">
            <label htmlFor="curve-detail">{t.curveDetail}</label>
            <select
              id="curve-detail"
              data-tool-input="curve-detail"
              value={curveDetail}
              onChange={(ev) => setCurveDetail(ev.target.value)}
            >
              <option value="64">{t.curveCoarse}</option>
              <option value="128">{t.curveStandard}</option>
              <option value="256">{t.curveFine}</option>
            </select>
          </div>
        </div>

        <div className="sv-actions capability-actions">
          <button
            type="button"
            className="sv-start primary"
            data-jtbd-action="convert"
            aria-disabled={notReady || phase === "processing" ? "true" : undefined}
            onClick={() => {
              if (notReady) {
                inputRef.current?.click();
                return;
              }
              convert();
            }}
          >
            {label}
          </button>
        </div>

        {hasError && errorText ? <p className="sv-error" role="alert">{errorText}</p> : null}
      </div>

      {phase === "success" && result ? (
        <div className="sv-result" ref={resultRef} data-tool-output="stl">
          <h2>{t.resultHeading}</h2>
          <div className="sv-canvas-wrap">
            <canvas ref={canvasRef} className="sv-canvas" width={560} height={360} aria-label={t.modelView} role="img" />
            <span className="sv-canvas-hint">{t.viewHint}</span>
          </div>
          <dl className="sv-readout">
            <div>
              <dt>{t.dimensions}</dt>
              <dd>
                {formatNumber(result.widthMm, language, { maximumFractionDigits: 2 })} ×{" "}
                {formatNumber(result.depthMm, language, { maximumFractionDigits: 2 })} ×{" "}
                {formatNumber(result.extrusionMm, language, { maximumFractionDigits: 2 })} mm
              </dd>
            </div>
            <div>
              <dt>{t.volume}</dt>
              <dd>{formatNumber(Math.round(result.volume), language)} mm³</dd>
            </div>
            <div>
              <dt>{t.triangles}</dt>
              <dd>{formatNumber(result.triangleCount, language)}</dd>
            </div>
            <div>
              <dt>{t.holeOpen}</dt>
              <dd>{result.holes > 0 ? formatNumber(result.holes, language) : "—"}</dd>
            </div>
            <div>
              <dt>{t.edgesClosed}</dt>
              <dd>{result.edgesClosed ? "✓" : "—"}</dd>
            </div>
          </dl>
          <a className="sv-button sv-download" href={downloadUrl ?? undefined} download={downloadName}>
            {t.downloadStl}
          </a>
        </div>
      ) : null}
    </section>
  );
}

/** Draw the triangle soup as a shaded orthographic projection. */
function renderFaces(canvas: HTMLCanvasElement, result: StlResult, yaw: number, pitch: number, zoom: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const f = result.faces;
  const n = f.length / 9;
  if (!n) return;
  // Bounding radius for a stable fit.
  let maxR = 0;
  for (let i = 0; i < f.length; i += 3) {
    const r = f[i] * f[i] + f[i + 1] * f[i + 1];
    if (r > maxR) maxR = r;
  }
  maxR = Math.sqrt(maxR) || 1;
  const scale = ((Math.min(w, h) / 2) * 0.82 * zoom) / maxR;
  const cx = w / 2;
  const cy = h / 2;
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const sinP = Math.sin(pitch);
  const cosP = Math.cos(pitch);
  const light = [0.35, -0.5, 0.8];
  const ll = Math.hypot(...light);
  const order: { i: number; z: number }[] = [];
  const px = new Float32Array(n * 3);
  const py = new Float32Array(n * 3);
  const pz = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    let zSum = 0;
    for (let v = 0; v < 3; v++) {
      const o = (t * 3 + v) * 3;
      let x = f[o];
      let y = f[o + 1];
      let z = f[o + 2];
      // Yaw around the extrusion axis (z), then pitch.
      const x1 = x * cosY - y * sinY;
      const y1 = x * sinY + y * cosY;
      const y2 = y1 * cosP - z * sinP;
      const z2 = y1 * sinP + z * cosP;
      px[t * 3 + v] = cx + x1 * scale;
      py[t * 3 + v] = cy - y2 * scale;
      pz[t * 3 + v] = z2;
      zSum += z2;
    }
    order.push({ i: t, z: zSum });
  }
  order.sort((a, b) => a.z - b.z);
  for (const { i } of order) {
    const o = i * 9;
    // World-space normal for shading.
    const ax = f[o + 3] - f[o];
    const ay = f[o + 4] - f[o + 1];
    const az = f[o + 5] - f[o + 2];
    const bx = f[o + 6] - f[o];
    const by = f[o + 7] - f[o + 1];
    const bz = f[o + 8] - f[o + 2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const lam = Math.max(0, (nx * light[0] + ny * light[1] + nz * light[2]) / ll);
    const base = 40 + lam * 150;
    ctx.beginPath();
    ctx.moveTo(px[i * 3], py[i * 3]);
    ctx.lineTo(px[i * 3 + 1], py[i * 3 + 1]);
    ctx.lineTo(px[i * 3 + 2], py[i * 3 + 2]);
    ctx.closePath();
    ctx.fillStyle = `rgb(${Math.round(base * 0.72)}, ${Math.round(base * 0.85)}, ${Math.round(base * 1.15)})`;
    ctx.fill();
    ctx.strokeStyle = "rgba(12,29,58,0.35)";
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
}

/** A tiny inert silhouette preview: first closed subpaths of the source SVG,
 *  drawn in a 200×200 box. Geometry only — no DOM, no execution. */
function silhouetteSvgPath(svgText: string): string | null {
  try {
    const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
    const svg = doc.documentElement;
    if (!svg || doc.querySelector("parsererror")) return null;
    const vb = (svg.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
    if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v))) return null;
    const shapes = svg.querySelectorAll("path,rect,circle,ellipse,polygon");
    if (!shapes.length) return null;
    const sx = 200 / vb[2];
    const sy = 200 / vb[3];
    const s = Math.min(sx, sy);
    const ox = (200 - vb[2] * s) / 2 - vb[0] * s;
    const oy = (200 - vb[3] * s) / 2 - vb[1] * s;
    const parts: string[] = [];
    shapes.forEach((el) => {
      const tag = el.tagName.toLowerCase();
      if (tag === "rect") {
        const x = Number(el.getAttribute("x") ?? 0) * s + ox;
        const y = Number(el.getAttribute("y") ?? 0) * s + oy;
        const rw = Number(el.getAttribute("width") ?? 0) * s;
        const rh = Number(el.getAttribute("height") ?? 0) * s;
        if (rw > 0 && rh > 0) parts.push(`M ${x} ${y} h ${rw} v ${rh} h ${-rw} Z`);
      } else if (tag === "circle" || tag === "ellipse") {
        const cxE = Number(el.getAttribute("cx") ?? 0) * s + ox;
        const cyE = Number(el.getAttribute("cy") ?? 0) * s + oy;
        const rx = (tag === "circle" ? Number(el.getAttribute("r") ?? 0) : Number(el.getAttribute("rx") ?? 0)) * s;
        const ry = (tag === "circle" ? rx : Number(el.getAttribute("ry") ?? 0)) * s;
        if (rx > 0 && ry > 0)
          parts.push(`M ${cxE - rx} ${cyE} A ${rx} ${ry} 0 1 0 ${cxE + rx} ${cyE} A ${rx} ${ry} 0 1 0 ${cxE - rx} ${cyE} Z`);
      } else if (tag === "polygon") {
        const nums = (el.getAttribute("points") ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
        if (nums.length >= 6) {
          const pts: string[] = [];
          for (let i = 0; i + 1 < nums.length; i += 2) pts.push(`${nums[i] * s + ox} ${nums[i + 1] * s + oy}`);
          parts.push(`M ${pts.join(" L ")} Z`);
        }
      } else if (tag === "path") {
        const d = el.getAttribute("d");
        if (d) parts.push(`M ${d.replace(/^\s*m/i, "m")}`);
      }
    });
    return parts.join(" ") || null;
  } catch {
    return null;
  }
}
