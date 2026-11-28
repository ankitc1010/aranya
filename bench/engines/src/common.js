// Scene description and measurement harness shared by every engine page, so only engine calls differ.

export const CFG = {
  canvasCssW: 506,
  canvasCssH: 390,
  dprCap: 2,
  groundSize: 60,
  groundSegments: 128,
  grassCount: 4000,
  robotCols: 6,
  robotRows: 4,
  robotSpacing: 2.2,
  robotHeight: 1.8,
  modelHeight: 4.7914,
  clipA: 'Idle',
  clipB: 'Running',
  swapEvery: 2,
  fade: 1,
  shadowMap: 1024,
  fogColor: 0x9bb7c9,
  fogNear: 22,
  fogFar: 60,
  lightDir: [-8, -14, -6],
  warmupMs: 3000,
  measureMs: 10000,
  modelUrl: '../assets/RobotExpressive.glb',
};

export const heightAt = (x, z) => 0.35 * Math.sin(x * 0.17) * Math.cos(z * 0.13) + 0.15 * Math.sin(x * 0.41 + z * 0.29);

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function groundGeometry() {
  const n = CFG.groundSegments;
  const size = CFG.groundSize;
  const stride = n + 1;
  const positions = new Float32Array(stride * stride * 3);
  const normals = new Float32Array(stride * stride * 3);
  const uvs = new Float32Array(stride * stride * 2);
  const e = 0.05;
  for (let j = 0; j <= n; j += 1) {
    for (let i = 0; i <= n; i += 1) {
      const x = (i / n - 0.5) * size;
      const z = (j / n - 0.5) * size;
      const k = j * stride + i;
      positions.set([x, heightAt(x, z), z], k * 3);
      const dx = heightAt(x + e, z) - heightAt(x - e, z);
      const dz = heightAt(x, z + e) - heightAt(x, z - e);
      const l = Math.hypot(dx, 2 * e, dz);
      normals.set([-dx / l, (2 * e) / l, -dz / l], k * 3);
      uvs.set([i / n, j / n], k * 2);
    }
  }
  const indices = new Uint16Array(n * n * 6);
  let o = 0;
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.set([a, c, b, b, c, d], o);
      o += 6;
    }
  }
  return { positions, normals, uvs, indices };
}

export function grassGeometry() {
  const w = 0.07;
  const h = 0.55;
  const positions = new Float32Array([-w, 0, 0, w, 0, 0, -w * 0.6, h * 0.5, 0, w * 0.6, h * 0.5, 0, 0, h, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint16Array([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  return { positions, normals, indices };
}

/** Column-major 4x4 matrices, 16 floats per blade. */
export function grassMatrices() {
  const rnd = mulberry32(7);
  const m = new Float32Array(CFG.grassCount * 16);
  for (let i = 0; i < CFG.grassCount; i += 1) {
    const x = (rnd() - 0.5) * 30;
    const z = -11 + rnd() * 20;
    const y = heightAt(x, z);
    const yaw = rnd() * Math.PI * 2;
    const s = 0.7 + rnd() * 0.9;
    const c = Math.cos(yaw) * s;
    const sn = Math.sin(yaw) * s;
    m.set([c, 0, -sn, 0, 0, s, 0, 0, sn, 0, c, 0, x, y, z, 1], i * 16);
  }
  return m;
}

export function robotPlacements() {
  const out = [];
  const { robotCols: cols, robotRows: rows, robotSpacing: sp } = CFG;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = (c - (cols - 1) / 2) * sp;
      const z = (r - (rows - 1) / 2) * sp;
      out.push({ x, y: heightAt(x, z), z, yaw: ((c * 37 + r * 91) % 360) * (Math.PI / 180), offset: (r * cols + c) * 0.083 });
    }
  }
  return out;
}

export function setupCanvas() {
  const canvas = document.getElementById('c');
  const dpr = Math.min(window.devicePixelRatio || 1, CFG.dprCap);
  return { canvas, dpr, pxW: Math.round(CFG.canvasCssW * dpr), pxH: Math.round(CFG.canvasCssH * dpr) };
}

const mode = new URLSearchParams(location.search).get('mode') ?? 'free';
/** With ?noanim=1 no clip is sampled or blended, to separate animation cost from skinning, culling and draw submission. */
/** With ?tuned=1 the engine's documented static-scene and skinned-mesh savings are switched on. */
export const TUNED = new URLSearchParams(location.search).get('tuned') === '1';
export const NOANIM = new URLSearchParams(location.search).get('noanim') === '1';

if (mode === 'count') {
  const c = { calls: 0, tris: 0 };
  window.__glCount = c;
  const P = WebGL2RenderingContext.prototype;
  const wrap = (name, countIdx, instIdx) => {
    const orig = P[name];
    P[name] = function (...a) {
      c.calls += 1;
      if (a[0] === 4) c.tris += (a[countIdx] / 3) * (instIdx < 0 ? 1 : a[instIdx]);
      return orig.apply(this, a);
    };
  };
  wrap('drawElements', 1, -1);
  wrap('drawArrays', 2, -1);
  wrap('drawElementsInstanced', 1, 4);
  wrap('drawArraysInstanced', 2, 4);
  wrap('drawRangeElements', 3, -1);
}

function rendererString(canvas) {
  const gl = canvas.getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    version: gl.getParameter(gl.VERSION),
    drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
  };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
const summarize = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return { n: s.length, median: pct(s, 0.5), p95: pct(s, 0.95), p99: pct(s, 0.99), max: s[s.length - 1], mean: s.reduce((a, b) => a + b, 0) / s.length };
};

/**
 * Drives the engine from one requestAnimationFrame loop. `frame(dt, t)` updates animation and renders.
 * Intervals are rAF timestamp deltas over `measureMs` after `warmupMs`. In mode=sync a 1-pixel readPixels
 * after each frame makes the CPU wait for the GPU, so the per-frame cost includes GPU time.
 */
export function run({ engine, canvas, frame, engineStats, tLoaded }) {
  const sync = mode === 'sync';
  const gl = canvas.getContext('webgl2');
  const px = new Uint8Array(4);
  const problems = [];
  window.addEventListener('error', (e) => problems.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => problems.push(String(e.reason)));
  const intervals = [];
  const cost = [];
  let firstFrame = null;
  let t0 = null;
  let last = null;
  let frames = 0;
  let countAtStart = null;
  const loop = (ts) => {
    const a = performance.now();
    const dt = last === null ? 1 / 60 : Math.min((ts - last) / 1000, 0.1);
    frame(dt, ts / 1000);
    if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const b = performance.now();
    frames += 1;
    if (firstFrame === null) firstFrame = b;
    if (t0 === null) t0 = ts;
    const since = ts - t0;
    if (last !== null && since > CFG.warmupMs && since <= CFG.warmupMs + CFG.measureMs) {
      intervals.push(ts - last);
      cost.push(b - a);
      if (window.__glCount && countAtStart === null) countAtStart = { ...window.__glCount, frames };
    }
    last = ts;
    if (since > CFG.warmupMs + CFG.measureMs || (mode === 'count' && since > 1500)) {
      const result = {
        engine,
        mode,
        dpr: window.devicePixelRatio,
        canvasPx: [canvas.width, canvas.height],
        gl: rendererString(canvas),
        timeToFirstFrameMs: firstFrame,
        loadedAtMs: tLoaded,
        framesTotal: frames,
        interval: intervals.length ? summarize(intervals) : null,
        cost: cost.length ? summarize(cost) : null,
        over20ms: intervals.filter((d) => d > 20).length,
        over33ms: intervals.filter((d) => d > 33.4).length,
        intervals,
        engineStats: engineStats?.(),
        problems,
      };
      if (window.__glCount) {
        const c = window.__glCount;
        c.calls = 0;
        c.tris = 0;
        frame(1 / 60, ts / 1000);
        result.glCount = { calls: c.calls, triangles: c.tris };
      }
      window.__result = result;
      return;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

export const showError = (e) => {
  window.__result = { error: String(e?.stack ?? e) };
  throw e;
};
