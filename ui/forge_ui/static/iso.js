/* forge-ui 3D engine: archivision's iso-glow renderer, cut down to what forge's run maps draw.

   Ported from archivision (assets/shell-3d.html and assets/figure.js; MIT, © 2026 Giamme). Its drawing
   style comes from iso-glow, under this licence:

   MIT License
   Copyright (c) 2026 April Zhu (iso-glow: lighting, palettes, gallery shell, examples)
   Copyright (c) 2026 Tolga Cohce (iso-figure, on which iso-glow is based)
   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
   associated documentation files (the "Software"), to deal in the Software without restriction, including
   without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
   following conditions: The above copyright notice and this permission notice shall be included in all
   copies or substantial portions of the Software.
   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
   LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
   EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
   IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
   USE OR OTHER DEALINGS IN THE SOFTWARE.

   three.js 0.160.0 (MIT, © 2010-2023 three.js authors) comes from cdn.jsdelivr.net through index.html's
   import map. Differences from archivision: the canvas lives in a container, not the whole window; nothing
   writes inline styles or <style> elements (forge-ui's CSP forbids both, style.css holds every rule and
   colour); paint() lights an element toward its own colour (a task status), not only the one accent; and
   frames are drawn on demand, not every display refresh. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export { THREE };

const TS = 0.01;                                         // one plan unit is a centimetre; three.js works in metres
const W = (x, y, z) => new THREE.Vector3(x * TS, z * TS, y * TS);   // plan x right, y toward the viewer, z up
const MONO3 = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const NOISE = `float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;
const CW = .61;                                          // monospace advance, in em
// the iso figures' light and dark themes, tinted to forge-ui's enamel panel; style.css's --stage-* tokens win when set
const THEMES = {
  dark: { bg: 0x0e1210, body: 0x161c19, line: 0x4f5b54, major: 0x36413b, edge: 0x242c28, recess: 0x0b0e0c, sky: 0xe4efe6, ground: 0x070908, hemi: .7, amb: 0, sun: .7, fill: .2, fadeMin: .45 },
  light: { bg: 0xc6cec4, body: 0xf3f5f0, line: 0x454f48, major: 0x6f7a72, edge: 0x9aa49b, recess: 0xdce1d9, sky: 0xffffff, ground: 0xdfe5dc, hemi: .9, amb: 1.6, sun: .35, fill: .15, fadeMin: .85 },
};
const PAL = {
  light: { line: '#6f7a72', detail: '#a9b2a8', recess: '#dce1d9', ink: '#2c342f', inkHi: '#111613', glassOff: '#e3e7df', glassOn: '#f6ead0', bg: '#f3f5f0' },
  dark: { line: '#4f5b54', detail: '#28302c', recess: '#0b0e0c', ink: '#86928b', inkHi: '#e4e8e2', glassOff: '#121714', glassOn: '#221d0e', bg: '#0e1210' },
};

/* ---------- text: wrap and fit monospace print into a box (archivision's figure.js) ---------- */
const words = s => String(s).replace(/ ·/g, ' ·').split(' ');
export function wrap(s, n) {
  const o = []; let c = '';
  const add = (w, sep) => { if (!c) c = w; else if ((c + sep + w).length <= n) c += sep + w; else { o.push(c); c = w; } };
  for (const w of words(s)) {
    if (w.length <= n) add(w, ' ');
    else w.split(/(?<=[_(\/.-])|(?<=[a-z0-9])(?=[A-Z])/).forEach((q, i) => {
      if (q.length <= n) add(q, i ? '' : ' ');
      else for (let k = 0; k < q.length; k += n) add(q.slice(k, k + n), k || i ? '' : ' ');   // a token longer than a line is cut
    });
  }
  if (c) o.push(c); return o;
}
export function fit(s, width, hmax, fmax, lines, fmin = 3.5, advance = CW) {
  s = String(s == null ? '' : s); if (!s) return null;
  for (let f = fmax; f >= fmin; f -= .5) {
    const n = Math.floor(width / (advance * f)); if (n < 1) continue;
    const L = wrap(s, n);
    if (L.length <= lines && L.every(l => l.length <= n) && L.length * f * 1.18 <= hmax) return { f, L };
  }
  // still too long at the smallest size: keep the first lines and end with an ellipsis
  const f = fmin, n = Math.max(1, Math.floor(width / (advance * f))), L = wrap(s, n).slice(0, Math.max(1, Math.min(lines, Math.floor(hmax / (f * 1.18)))));
  const last = L.length - 1; if (L[last].length >= n) L[last] = L[last].slice(0, n - 1) + '…'; else L[last] += '…';
  return { f, L };
}
export const ellipsis = (s, n) => { s = String(s == null ? '' : s); return s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…'; };

// Lamps and beads breathe on their own: their next frame comes after `least` ms, or after three times as long as
// this one took when that is more. A large scene, or a machine without a graphics card, gets fewer frames, and the
// page around the stage keeps its time.
export function breather(draw) {
  let waits = false;
  return (began, least) => {
    if (waits) return;
    waits = true;
    // the first timer runs once the frame is on the screen, however long that took
    setTimeout(() => setTimeout(() => { waits = false; draw(); }, Math.max(least, 3 * (performance.now() - began))));
  };
}

// How finely a label is drawn, in canvas pixels per plan unit: its finest, halved as often as it stays half as fine
// again as the screen, where a unit is `px` pixels wide. A map of 300 tasks seen whole needs 6 MB this way, not 300.
export function sharpnessFor(finest, px) {
  let s = finest;
  while (s > .5 && s / 2 >= px * 1.5) s /= 2;
  return s;
}

// alone: nothing lies behind the stage that the wheel would scroll, so it is the stage's from the start
export async function createEngine(host, { reduceMotion = false, alone = false } = {}) {
  const box = () => { const r = host.getBoundingClientRect(); return [Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height))]; };
  let [VW, VH] = box();
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const sharp = () => Math.min(devicePixelRatio || 1, 2);   // as many points as the screen has: more than two cost much and show nothing
  renderer.setPixelRatio(sharp());
  renderer.setSize(VW, VH);
  const canvas = renderer.domElement;
  canvas.className = 'stage-canvas';
  canvas.tabIndex = 0;
  host.append(canvas);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(THEMES.dark.bg);
  const persp = new THREE.PerspectiveCamera(28, VW / VH, 0.05, 900);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 900);
  let orthoH = 10, camera = persp;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * .495; controls.minDistance = .3; controls.maxDistance = 400;
  controls.enableZoom = alone;                            // the page scrolls past the stage until the stage is engaged
  controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
  const hemi = new THREE.HemisphereLight(0xdde4ff, 0x080808, .7); scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0); scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffffff, .7); sun.position.set(6, 14, 10); scene.add(sun);
  const fill = new THREE.DirectionalLight(0x8899bb, .2); fill.position.set(-10, 4, -8); scene.add(fill);
  // screen-space soft gradients and dither, so glows and pools stay smooth instead of banded
  const target = new THREE.WebGLRenderTarget(VW, VH, { samples: 4, type: THREE.HalfFloatType });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera); composer.addPass(renderPass);
  composer.addPass(new OutputPass());
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; ${NOISE}
      void main() { vec4 c = texture2D(tDiffuse, vUv); c.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0; gl_FragColor = c; }`,
  }));
  composer.setSize(VW, VH);

  /* ---------- materials ---------- */
  const accent = new THREE.Color('#ff9d3c');
  const picked = accent.clone();                             // the edge and the name of what is picked: the accent, or a page's own (--stage-picked)
  const devRes = () => renderer.getDrawingBufferSize(new THREE.Vector2());
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: .9, metalness: .05, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const LINE_COL = new THREE.Color(0x4f5357), MAJOR_COL = new THREE.Color(0x393c3f), EDGE_COL = new THREE.Color(0x27292c), BG_COL = new THREE.Color(0x121314);
  const lineOpts = { linewidth: 1, resolution: devRes(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 };
  const lineMat = new LineMaterial({ color: EDGE_COL, ...lineOpts });
  const majorMat = new LineMaterial({ color: MAJOR_COL, ...lineOpts });
  const accentLineMat = new LineMaterial({ color: accent.clone(), linewidth: 1, resolution: devRes(), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 });
  const outlineMat = new THREE.ShaderMaterial({
    uniforms: { color: { value: LINE_COL.clone() }, thickness: { value: 1 }, res: { value: devRes() } },
    vertexShader: `uniform float thickness; uniform vec2 res;
      void main() {
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 n = projectionMatrix * vec4(normalize(normalMatrix * normal), 0.0);
        vec2 d = length(n.xy) > 1e-5 ? normalize(n.xy) : vec2(0.0);
        p.xy += d * thickness * 2.0 / res * p.w;
        gl_Position = p;
      }`,
    fragmentShader: `uniform vec3 color; void main() { gl_FragColor = vec4(color, 1.0); }`,
    side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 24,
  });
  const recessMat = new THREE.MeshStandardMaterial({ color: 0x0f1011, roughness: .95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  let theme = 'dark';
  // lamp halos: one screen-facing point per lamp, shaded per pixel
  const glowMats = new Set();
  function glowPoints(positions, size, color = accent) {
    const g = new THREE.BufferGeometry().setFromPoints(positions);
    const m = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(color) }, intensity: { value: 0 }, size: { value: size }, scale: { value: 1 }, light: { value: theme === 'light' ? 1 : 0 }, ortho: { value: camera === ortho ? 1 : 0 } },
      transparent: true, depthWrite: false, blending: theme === 'light' ? THREE.NormalBlending : THREE.AdditiveBlending, toneMapped: false,
      vertexShader: `uniform float size, scale, ortho;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = ortho > 0.5 ? size * scale : size * scale / -mv.z;
          mv.xyz -= normalize(mv.xyz) * size * 0.5;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 color; uniform float intensity, light; ${NOISE}
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float halo = exp(-d * d * 9.0) * (1.0 - d);
          float core = 1.0 - smoothstep(0.05, 0.12, d);
          float a = (halo * 0.7 + core * 0.9) * intensity + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
          vec3 c = mix(color, vec3(1.0), core * 0.6 * (1.0 - light));
          gl_FragColor = light > 0.5 ? vec4(c, clamp(a, 0.0, 1.0)) : vec4(c * max(a, 0.0), 1.0);
        }`,
    });
    glowMats.add(m);
    const pts = new THREE.Points(g, m);
    pts.raycast = () => {};
    return pts;
  }
  // soft radial pool (light on the plate), computed per pixel and dithered; dark theme only when additive
  const softGlows = new Set();
  function softMat(color, additive) {
    const m = new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 0 } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 color; uniform float opacity; varying vec2 vUv; ${NOISE}
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, d); a *= a;
          a = a * opacity + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
          gl_FragColor = vec4(color, max(a, 0.0));
        }`,
    });
    if (additive) { softGlows.add(m); m.visible = theme !== 'light'; }
    return m;
  }

  /* ---------- lines and solids ---------- */
  const fat = (arr, mat = lineMat) => new LineSegments2(new LineSegmentsGeometry().setPositions(arr), mat);
  const loopL = (pts, mat = majorMat) => { const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; out.push(a.x, a.y, a.z, b.x, b.y, b.z); } return fat(out, mat); };
  const noRay = o => { o.raycast = () => {}; return o; };
  function addOutline(m) { const o = noRay(new THREE.Mesh(m.geometry, outlineMat)); o.userData.outline = true; m.add(o); }
  // Crease lines that stay continuous: a sharp edge starts a line, followed through softer straight-on neighbours.
  function creaseInfo(geo) {
    if (geo.userData.crease) return geo.userData.crease;
    const src = new THREE.BufferGeometry().setAttribute('position', geo.attributes.position);
    if (geo.index) src.setIndex(geo.index);
    const g = mergeVertices(src, 1e-4);
    const p = g.attributes.position, ix = g.index.array, nV = p.count;
    const P = i => new THREE.Vector3().fromBufferAttribute(p, i);
    const faceN = [], edgeFaces = new Map();
    for (let f = 0; f < ix.length / 3; f++) {
      const a = ix[3 * f], b = ix[3 * f + 1], c = ix[3 * f + 2];
      const n = new THREE.Vector3().crossVectors(P(b).sub(P(a)), P(c).sub(P(a)));
      faceN.push(n.lengthSq() > 1e-14 ? n.normalize() : null);
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        if (u === v) continue;
        const k = Math.min(u, v) * nV + Math.max(u, v);
        (edgeFaces.get(k) || edgeFaces.set(k, []).get(k)).push(f);
      }
    }
    const edges = [];
    for (const [k, fs] of edgeFaces) {
      const a = Math.floor(k / nV), b = k % nV;
      const ns = fs.map(f => faceN[f]).filter(Boolean);
      let ang = 180;
      if (ns.length >= 2) { ang = 0; for (let i = 1; i < ns.length; i++) ang = Math.max(ang, THREE.MathUtils.radToDeg(ns[0].angleTo(ns[i]))); }
      else if (ns.length === 0) continue;
      const dir = P(b).sub(P(a)), len = dir.length();
      if (len > 0) edges.push({ a, b, ang, dir: dir.divideScalar(len), len });
    }
    const byVert = new Map();
    edges.forEach((e, i) => { for (const v of [e.a, e.b]) (byVert.get(v) || byVert.set(v, []).get(v)).push(i); });
    g.dispose(); src.dispose();
    return (geo.userData.crease = { p, edges, byVert });
  }
  const GROW = .55, STRAIGHT = .9;
  function creaseLines(geo, thr) {
    const { p, edges, byVert } = creaseInfo(geo), low = thr * GROW;
    const on = new Uint8Array(edges.length), queue = [];
    edges.forEach((e, i) => { if (e.ang >= thr) { on[i] = 1; queue.push(i); } });
    while (queue.length) {
      const i = queue.pop(), e = edges[i];
      for (const [v, out] of [[e.a, -1], [e.b, 1]]) {
        for (const j of byVert.get(v)) {
          if (on[j]) continue; const f = edges[j]; if (f.ang < low) continue;
          const d = f.dir.dot(e.dir) * (f.a === v ? 1 : -1) * out;
          if (d > STRAIGHT) { on[j] = 1; queue.push(j); }
        }
      }
    }
    const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    edges.forEach((e, i) => { if (!on[i]) return; for (const v of [e.a, e.b]) if (!parent.has(v)) parent.set(v, v); parent.set(find(e.a), find(e.b)); });
    const total = new Map(); edges.forEach((e, i) => { if (on[i]) { const r = find(e.a); total.set(r, (total.get(r) || 0) + e.len); } });
    const out = [];
    edges.forEach((e, i) => { if (on[i] && total.get(find(e.a)) >= .06) out.push(p.getX(e.a), p.getY(e.a), p.getZ(e.a), p.getX(e.b), p.getY(e.b), p.getZ(e.b)); });
    return out;
  }
  function roundRect(sh, x, y, w, h, r) {
    sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r);
    sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r);
    sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
  }
  // iso box: rounded in plan, sharp top and bottom rims, with its silhouette and crease hairlines
  function rbox(x, y, z, w, d, h, r, mat, parent) {
    r = Math.max(.01, Math.min(r, w / 2 - .01, d / 2 - .01));
    const sh = new THREE.Shape(); roundRect(sh, x, -(y + d), w, d, r);
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 10 });
    g.rotateX(-Math.PI / 2); g.translate(0, z, 0); g.scale(TS, TS, TS);
    const m = new THREE.Mesh(g, mat || bodyMat);
    addOutline(m);
    m.add(noRay(fat(creaseLines(g, 30), lineMat)));
    const mj = noRay(fat(creaseLines(g, 60), majorMat)); mj.renderOrder = 1; m.add(mj);
    parent.add(m); return m;
  }
  // flat recess panel lying on a top face
  function inset(x, y, z, w, d, r, parent) {
    const sh = new THREE.Shape(); roundRect(sh, x, -(y + d), w, d, Math.min(r, w / 2, d / 2));
    const g = new THREE.ShapeGeometry(sh, 12); g.rotateX(-Math.PI / 2); g.translate(0, z + .05, 0); g.scale(TS, TS, TS);
    const m = noRay(new THREE.Mesh(g, recessMat)); parent.add(m);
    parent.add(noRay(loopL(sh.getPoints(12).map(p => W(p.x, -p.y, z + .06)), lineMat))); return m;
  }
  const seg = (arr, parent, mat = lineMat) => { const l = noRay(fat(arr.flatMap(([a, b]) => [...W(...a).toArray(), ...W(...b).toArray()]), mat)); parent.add(l); return l; };
  const polyLine = (pts, mat, parent) => { const out = []; for (let i = 0; i < pts.length - 1; i++) out.push(...W(...pts[i]).toArray(), ...W(...pts[i + 1]).toArray()); const l = noRay(fat(out, mat)); parent.add(l); return l; };
  const cumLen = pts => pts.reduce((a, p, i) => (a.push(i ? a[i - 1] + Math.hypot(...p.map((v, j) => v - pts[i - 1][j])) : 0), a), []);
  const alongPts = (pts, cum, t) => { const d = t * cum[cum.length - 1]; let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
    const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return pts[i - 1].map((v, j) => v + (pts[i][j] - v) * f); };
  const moveGlow = (gp, p, k) => { gp.geometry.attributes.position.setXYZ(0, ...W(...p).toArray()); gp.geometry.attributes.position.needsUpdate = true; gp.material.uniforms.intensity.value = k; };

  /* ---------- per-element materials, so anything can dim, fade or light up on its own ---------- */
  const OUT_FS = 'uniform vec3 color; uniform float opacity; void main() { gl_FragColor = vec4(color, opacity); }';
  const INKHI = new THREE.Color(), DETAIL = new THREE.Color(), GLASSON = new THREE.Color(), TMPC = new THREE.Color();
  // what the print and its labels are drawn with, which a page may name too
  const PRINT = { ink: '--stage-ink', inkHi: '--stage-ink-high', line: '--stage-rule', bg: '--stage-label' };
  let PALC = null;
  const lineMats = new Set();
  function palette(named = () => null) {
    const C = { ...PAL[theme] }, light = theme === 'light', far = new THREE.Color(light ? 0x000000 : 0xffffff);
    const hex = (c, up = 0) => '#' + TMPC.copy(c).lerp(far, up).getHexString(), up = light ? .3 : .42;
    for (const [k, name] of Object.entries(PRINT)) { const c = named(name); if (c) C[k] = '#' + c.getHexString(); }
    PALC = { ...C, acc: hex(accent), accHi: hex(accent, up), pick: hex(picked), pickHi: hex(picked, up), light };
    INKHI.set(C.inkHi); DETAIL.set(C.detail); GLASSON.set(C.glassOn);
  }
  palette();
  const setOp = (m, o) => { m.opacity = o; const t = o < .999; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } };
  function lmat(o = {}) {
    const m = new LineMaterial({ color: 0x777777, linewidth: 1, resolution: devRes(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, ...o });
    m.uniforms.resolution = lineMat.uniforms.resolution;   // follows the resize
    lineMats.add(m);
    return m;
  }
  function mats() {
    const out = new THREE.ShaderMaterial({ uniforms: { color: { value: new THREE.Color() }, thickness: outlineMat.uniforms.thickness, res: outlineMat.uniforms.res, opacity: { value: 1 } },
      vertexShader: outlineMat.vertexShader, fragmentShader: OUT_FS, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 24 });
    return { body: bodyMat.clone(), out, line: lmat(), major: lmat(), labs: [] };
  }
  // vis: 1 normal → 0 gone into the background; hot: 0..1 toward col (an element's status, or the accent);
  // hov: 0..1 brighter; op: lines and print; opB: the solid; tint: 0..1 of col into the body
  function paint(M, vis, hot, hov, op, opB, col = accent, tint = 0) {
    const mix = (dst, base) => { dst.copy(base); if (hov > .01) dst.lerp(INKHI, hov * .5); if (hot > .01) dst.lerp(col, hot); if (vis < .999) dst.lerp(BG_COL, 1 - vis); };
    mix(M.line.color, lineMat.color); mix(M.major.color, majorMat.color); mix(M.out.uniforms.color.value, outlineMat.uniforms.color.value);
    M.line.linewidth = M.major.linewidth = lineMat.linewidth * (1 + .5 * hot);
    M.body.color.copy(bodyMat.color); if (tint > .001) M.body.color.lerp(col, tint); if (vis < .999) M.body.color.lerp(BG_COL, (1 - vis) * .6);
    setOp(M.body, opB); setOp(M.line, op); setOp(M.major, op);
    M.out.uniforms.opacity.value = op; if (M.out.transparent !== op < .999) M.out.transparent = op < .999;
    const lo = op * (.1 + .9 * vis); for (const m of M.labs) m.opacity = lo;
  }
  const lineCol = (m, base, hot, vis, col = accent) => { m.color.copy(base); if (hot > .01) m.color.lerp(col, hot); if (vis < .999) m.color.lerp(BG_COL, 1 - vis); };
  // Every solid is the same rounded box with its corners farther apart, so its faces, and which of its edges are drawn,
  // are worked out once for each number of steps around a corner. A point of it is kept as five numbers: the side of
  // the box it is on and its place in the corner's arc (in radii), for the width and for the depth; and 1 at the top.
  const BOXES = new Map();
  function boxParts(steps) {
    if (BOXES.has(steps)) return BOXES.get(steps);
    const sh = new THREE.Shape(); roundRect(sh, -200, -200, 400, 400, 100);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 400, bevelEnabled: false, curveSegments: steps });
    g.rotateX(-Math.PI / 2); g.scale(TS, TS, TS);
    const parts = at => { const out = []; for (let i = 0; i < at.length; i += 3) { const X = at[i] / TS / 100, Y = at[i + 1] / TS / 100, Z = at[i + 2] / TS / 100, a = Math.sign(X), b = Math.sign(Z); out.push(a, X - a, b, Z - b, Y > 2 ? 1 : 0); } return out; };
    const box = { body: parts(g.attributes.position.array), normal: g.attributes.normal.array, line: parts(creaseLines(g, 30)), major: parts(creaseLines(g, 60)) };
    g.dispose(); BOXES.set(steps, box); return box;
  }
  function solid(x, y, z, w, d, h, r, M, parent, ud) {
    r = Math.max(.01, Math.min(r, w / 2 - .01, d / 2 - .01));
    const box = boxParts(r > 3 ? 10 : 4), cx = x + w / 2, cy = y + d / 2, hx = w / 2 - r, hy = d / 2 - r;
    const at = parts => { const out = new Float32Array(parts.length / 5 * 3); for (let i = 0, k = 0; i < parts.length; i += 5) { out[k++] = (cx + parts[i] * hx + parts[i + 1] * r) * TS; out[k++] = (z + parts[i + 4] * h) * TS; out[k++] = (cy + parts[i + 2] * hy + parts[i + 3] * r) * TS; } return out; };
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at(box.body), 3)).setAttribute('normal', new THREE.BufferAttribute(box.normal.slice(), 3));
    const m = new THREE.Mesh(g, M.body); m.userData = ud || {};
    const major = noRay(fat(at(box.major), M.major)); major.renderOrder = 1;
    m.add(noRay(new THREE.Mesh(g, M.out)), noRay(fat(at(box.line), M.line)), major);
    parent.add(m); return m;
  }
  const loopAt = (x, y, w, d, r, z, mat, parent, n = 8) => { const sh = new THREE.Shape(); roundRect(sh, x, -(y + d), w, d, Math.max(.01, Math.min(r, w / 2 - .01, d / 2 - .01)));
    const l = noRay(loopL(sh.getPoints(n).map(p => W(p.x, -p.y, z)), mat)); parent.add(l); return l; };
  // a flat rounded plate on a roof (a tint, a status lamp): basic material, drawn over the roof
  function roofPlate(x, y, z, w, d, r, mat, parent) {
    const sh = new THREE.Shape(); roundRect(sh, x, -(y + d), w, d, Math.max(.01, Math.min(r, w / 2 - .01, d / 2 - .01)));
    const g = new THREE.ShapeGeometry(sh, 8); g.rotateX(-Math.PI / 2); g.translate(0, z, 0); g.scale(TS, TS, TS);
    const m = noRay(new THREE.Mesh(g, mat)); m.renderOrder = 2; parent.add(m); return m;
  }
  // an arrowhead at the end of a cable
  function cone(pts, size, mat, parent) {
    const n = pts.length - 1, e = W(...pts[n]), dir = e.clone().sub(W(...pts[Math.max(0, n - 3)])).normalize();
    const c = noRay(new THREE.Mesh(new THREE.ConeGeometry(size * .7 * TS, size * 1.9 * TS, 14), mat));
    c.position.copy(e).addScaledVector(dir, -size * .95 * TS); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); parent.add(c); return c;
  }

  /* ---------- print: canvases lying on faces, drawn in plan units ---------- */
  const TXT = new Set();
  let inkUntil = Infinity;                                  // when this frame stops drawing labels; the next goes on
  // the screen's pixels for one plan unit at a label
  const nearest = new THREE.Vector3();
  function pxAt(mesh, reach) {
    const wide = camera === ortho ? orthoH / ortho.zoom : Math.max(persp.near, nearest.setFromMatrixPosition(mesh.matrixWorld).distanceTo(camera.position) - reach) * fovK();
    return VH / wide * TS * renderer.getPixelRatio();
  }
  // The faces of the print, which a page may name: --stage-mono for names and numbers of programs, --stage-words for
  // what people wrote. Without them both are the system's monospace (setTheme reads them).
  let mono = MONO3, prose = '';
  const font = (x, f, s, wt = 400, face = mono) => { x.font = `${wt} ${(f * s).toFixed(2)}px ${face}`; };
  // how wide a letter of these words is on average, in em: in the monospace face all are alike, a page's face for words
  // is measured, as large as a label shows it (a face may draw its small letters wider)
  const ruler = document.createElement('canvas').getContext('2d');
  function advance(text, wt) {
    if (!prose || !text) return CW;
    const px = 12 * renderer.getPixelRatio(); font(ruler, px, 1, wt, prose);
    return ruler.measureText(text).width / px / text.length || CW;
  }
  // fit and one line of what a person wrote, in the face for words
  const fitWords = (text, width, hmax, fmax, count, fmin, wt) => { const F = fit(text, width, hmax, fmax, count, fmin, advance(text, wt)); return F && Object.assign(F, { words: true }); };
  function line(x, s, f, text, X, Y, color, maxW, wt) {
    font(x, f, s, wt, prose || mono); x.fillStyle = color;
    x.fillText(ellipsis(text, Math.floor(maxW / (f * advance(text, wt)))), X * s, Y * s, maxW * s);
  }
  // heading is a name on the plate or over the blocks: as it is written in a page's face for words, in capitals set wide
  // in the monospace one. em is its width at a size of 1.
  function heading(name, wt = 400, track = .14) {
    const text = prose ? String(name) : String(name).toUpperCase(), wide = prose ? 0 : track;
    return {
      em: text.length * (advance(text, wt) + wide),
      draw(x, s, f, X, Y, color, maxW) {
        font(x, f, s, wt, prose || mono); x.fillStyle = color; x.letterSpacing = `${(f * wide * s).toFixed(2)}px`;
        x.fillText(text, X * s, Y * s, maxW && maxW * s); x.letterSpacing = '0px';
      },
    };
  }
  function tplane(w, h, P, draw, parent, M) {
    const finest = Math.max(.6, Math.min(P, 1024 / w, 1024 / h)), reach = Math.hypot(w, h) / 2 * TS;
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const tex = new THREE.Texture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 });
    const mesh = noRay(new THREE.Mesh(new THREE.PlaneGeometry(w * TS, h * TS), mat)); mesh.renderOrder = 3;
    // drawn when it first comes into view, as finely as it is seen, and again when it comes closer
    const t = { c, x: c.getContext('2d'), tex, s: 0, w, h, mesh, mat, gone: true };
    t.redraw = () => {
      const x = t.x, s = t.s, cw = Math.max(2, Math.ceil(w * s)), ch = Math.max(2, Math.ceil(h * s));
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); draw(x, s, PALC, t); t.gone = false; tex.needsUpdate = true;
    };
    tex.onUpdate = () => { c.width = c.height = 1; };      // once on the GPU the canvas is not needed until the next redraw
    mesh.onBeforeRender = () => {
      const s = sharpnessFor(finest, pxAt(mesh, reach)); if (!t.gone && s <= t.s) return;
      if (performance.now() > inkUntil) { invalidate(); return; }
      if (s !== t.s) tex.dispose();                         // the size of a texture on the GPU is fixed
      t.s = s; t.redraw();
    };
    mesh.userData.tp = t;
    TXT.add(t); parent.add(mesh); if (M) M.labs.push(mat); return t;
  }
  const release = g => g.traverse(o => { const t = o.userData && o.userData.tp; if (t && !t.gone) { t.tex.dispose(); t.c.width = t.c.height = 1; t.gone = true; t.s = 0; } });
  const roofAt = (t, x, y, z) => { t.mesh.rotation.x = -Math.PI / 2; t.mesh.position.copy(W(x + t.w / 2, y + t.h / 2, z + .14)); return t; };
  const frontAt = (t, x, y, ztop) => { t.mesh.position.copy(W(x + t.w / 2, y + .14, ztop - t.h / 2)); return t; };
  function lines(x, s, F, X, Y, color, maxW, wt) {
    font(x, F.f, s, wt, F.words && prose || mono); x.fillStyle = color; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    F.L.forEach((ln, i) => x.fillText(ln, X * s, (Y + F.f * (.82 + i * 1.18)) * s, maxW * s));
  }
  const rr = (x, s, X, Y, w, h, r) => { x.beginPath(); x.roundRect(X * s, Y * s, Math.max(0, w) * s, Math.max(0, h) * s, Math.max(0, Math.min(r, w / 2, h / 2)) * s); };
  // device pixels per plan unit once a box of this size is framed (how sharp its print is drawn)
  const pxIn = (w, d) => Math.max(2, Math.min(16, 2 * Math.min(1700, VW) * .6 / Math.max(w, d * 1.6)));

  /* ---------- cables: arcs from roof edge to roof edge (archivision's ends/curve/arc) ---------- */
  const ends = (a, b, ha, hb) => {
    const g = [b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.d, a.y - b.y - b.d], k = g.indexOf(Math.max(...g));
    const ov = (a0, a1, b0, b1) => { const lo = Math.max(a0, b0), hi = Math.min(a1, b1); return lo < hi ? (lo + hi) / 2 : null; };
    if (k < 2) { const yc = ov(a.y, a.y + a.d, b.y, b.y + b.d), ya = yc ?? a.y + a.d / 2, yb = yc ?? b.y + b.d / 2;
      return k === 0 ? [[a.x + a.w, ya, ha], [b.x, yb, hb]] : [[a.x, ya, ha], [b.x + b.w, yb, hb]]; }
    const xc = ov(a.x, a.x + a.w, b.x, b.x + b.w), xa = xc ?? a.x + a.w / 2, xb = xc ?? b.x + b.w / 2;
    return k === 2 ? [[xa, a.y + a.d, ha], [xb, b.y, hb]] : [[xa, a.y, ha], [xb, b.y + b.d, hb]];
  };
  const curve = (A, B, lift0, k, n = 24) => {
    const dist = Math.hypot(B[0] - A[0], B[1] - A[1]), c = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, Math.max(A[2], B[2]) + lift0 + dist * k], pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; pts.push([0, 1, 2].map(j => u * u * A[j] + 2 * u * t * c[j] + t * t * B[j])); }
    return pts;
  };
  const arc = (a, b, rise = 40, k = .26, cap = 260) => {
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]), t0 = Math.max(a[2], b[2]) + rise + Math.min(cap, dist * k);
    const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, t0], pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40, u = 1 - t; pts.push([0, 1, 2].map(j => u * u * a[j] + 2 * u * t * c[j] + t * t * b[j])); }
    return pts;
  };

  /* ---------- colours from style.css: status colours (--st on .st-<status>) and the stage tokens ---------- */
  const probe = document.createElement('span');
  probe.className = 'stage-probe'; probe.setAttribute('aria-hidden', 'true'); host.append(probe);
  // read at once, so never on its way from the colour before: a page that shortens every transition for less motion
  // (the dashboard's "Less motion") gives one to what had none
  probe.style.setProperty('transition', 'none', 'important');
  const COLORS = new Map();
  let unread = false;   // a colour was asked for while the stage was out of the page, in a tab behind another: it has none there
  // a custom property's colour, resolved by the browser (tokens are light-dark() pairs, so the raw value is not a colour)
  function cssColor(className, prop) {
    const key = className + '|' + prop;
    if (!COLORS.has(key)) {
      probe.className = 'stage-probe ' + className;
      probe.style.setProperty('color', `var(${prop})`);
      const cs = getComputedStyle(probe), v = cs.getPropertyValue(prop).trim() ? cs.color : '';
      let c = null; try { if (v) c = new THREE.Color(v); } catch (_) { c = null; }
      if (!probe.isConnected) { unread = true; return c; }
      COLORS.set(key, c);
    }
    return COLORS.get(key);
  }
  // a state's lamp as lit on the plate (--st-lit), and as ink for print on it (--st)
  const stClass = s => 'st-' + String(s || 'none').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const statusColor = s => cssColor(stClass(s), '--st-lit') || cssColor(stClass(s), '--st') || new THREE.Color('#888888');
  const statusHex = s => '#' + (cssColor(stClass(s), '--st') || statusColor(s)).getHexString();
  // a finding severity's colour (--sev on .sev-P0…P3): a ramp of its own, never a status lamp
  const sevColor = p => cssColor('sev-' + String(p).replace(/[^A-Za-z0-9]/g, ''), '--sev') || statusColor('none');
  const sevHex = p => '#' + sevColor(p).getHexString();
  // A state whose lamp is hollow (--st-fill: transparent) waits for somebody, or was cut short. On a page that sets
  // --stage-hollow its part in 3D is hollow too: an edge in the state's colour, and a body without a tint.
  const HOLLOW = new Map();
  let hollows = false;
  function isHollow(s) {
    const name = stClass(s);
    if (hollows && !HOLLOW.has(name)) {
      if (!probe.isConnected) { unread = true; return false; }
      probe.className = 'stage-probe ' + name; HOLLOW.set(name, getComputedStyle(probe).getPropertyValue('--st-fill').trim() === 'transparent');
    }
    return hollows && HOLLOW.get(name);
  }
  // a state's lamp printed on a label: a disc, or a ring for a hollow one
  function lamp(x, s, X, Y, r, state) {
    x.beginPath();
    if (isHollow(state)) { x.arc(X * s, Y * s, r * .75 * s, 0, 7); x.strokeStyle = statusHex(state); x.lineWidth = r * .5 * s; x.stroke(); }
    else { x.arc(X * s, Y * s, r * s, 0, 7); x.fillStyle = statusHex(state); x.fill(); }
  }

  /* ---------- theme: follows the page (prefers-color-scheme), colours from style.css ---------- */
  const themeHooks = new Set();
  let appliedKey = '';
  function setTheme(t) {
    theme = t; const T = THEMES[t], light = t === 'light';
    COLORS.clear(); HOLLOW.clear(); unread = false;
    const styles = getComputedStyle(host);
    hollows = styles.getPropertyValue('--stage-hollow').trim() !== '';
    mono = styles.getPropertyValue('--stage-mono').trim() || MONO3;
    prose = styles.getPropertyValue('--stage-words').trim();
    const bg = cssColor('', '--stage-bg'), acc = cssColor('', '--stage-accent');
    BG_COL.set(bg || T.bg); scene.background.copy(BG_COL);
    if (acc) accent.copy(acc);
    picked.copy(cssColor('', '--stage-picked') || accent);
    const tok = (name, d) => cssColor('', name) || new THREE.Color(d);
    bodyMat.color.copy(tok('--stage-body', T.body));
    LINE_COL.copy(tok('--stage-line', T.line)); MAJOR_COL.copy(tok('--stage-major', T.major)); EDGE_COL.copy(tok('--stage-edge', T.edge)); appliedKey = '';
    recessMat.color.copy(tok('--stage-recess', T.recess));
    accentLineMat.color.copy(accent);
    hemi.color.set(T.sky); hemi.groundColor.set(T.ground); hemi.intensity = T.hemi; ambient.intensity = T.amb; sun.intensity = T.sun; fill.intensity = T.fill;
    for (const m of glowMats) { m.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending; m.uniforms.light.value = light ? 1 : 0; m.needsUpdate = true; m.visible = !light; }
    for (const m of softGlows) m.visible = !light;
    palette(name => cssColor('', name));
    for (const f of themeHooks) f(t);
    for (const t of TXT) if (!t.gone) t.redraw();
    invalidate();
  }
  // the page's theme: forge-ui's own switch (theme.js) when it is there, else the system setting
  const media = matchMedia('(prefers-color-scheme: light)');
  const resolved = () => window.ForgeTheme ? window.ForgeTheme.resolved() : media.matches ? 'light' : 'dark';
  const onScheme = () => setTheme(resolved());
  media.addEventListener('change', onScheme);
  window.addEventListener('forge-theme', onScheme);

  function applyWeight() {
    const dist = camera.position.distanceTo(controls.target);
    const ppm = camera === ortho ? VH * ortho.zoom / orthoH : VH / (dist * fovK());
    const k = THREE.MathUtils.clamp((ppm / 40 - .35) / .65, 0, 1);
    const fm = THEMES[theme].fadeMin, fade = fm + (1 - fm) * k, dpr = renderer.getPixelRatio();
    // orthographic zoom too: a screen sprite's world size follows it
    const key = fade.toFixed(2) + '|' + dpr + '|' + theme + '|' + (camera === ortho ? ortho.zoom.toFixed(4) : 'p'); if (key === appliedKey) return; appliedKey = key;
    lineMat.linewidth = majorMat.linewidth = dpr; accentLineMat.linewidth = 1.6 * dpr;
    lineMat.color.copy(BG_COL).lerp(EDGE_COL, fade);
    majorMat.color.copy(BG_COL).lerp(MAJOR_COL, fade);
    outlineMat.uniforms.thickness.value = .5 * dpr;
    outlineMat.uniforms.color.value.copy(BG_COL).lerp(LINE_COL, fade);
    for (const f of weightHooks) f();
  }
  const weightHooks = new Set();
  // screen pixels per plan unit at the point the camera looks at
  const pxPerUnit = () => (camera === ortho ? VH * ortho.zoom / orthoH : VH / (camera.position.distanceTo(controls.target) * fovK())) * TS;

  /* ---------- camera: frame a box, keeping the user's angle ---------- */
  const fovK = () => 2 * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
  function orthoFrustum() { const a = VW / VH; ortho.top = orthoH / 2; ortho.bottom = -orthoH / 2; ortho.left = -orthoH * a / 2; ortho.right = orthoH * a / 2; ortho.updateProjectionMatrix(); }
  function setOrtho(on) {
    if (on === (camera === ortho)) return;
    if (on) {
      orthoH = camera.position.distanceTo(controls.target) * fovK();
      ortho.position.copy(camera.position); ortho.quaternion.copy(camera.quaternion); ortho.zoom = 1; orthoFrustum();
      camera = ortho;
    } else {
      const d = orthoH / fovK() / ortho.zoom;
      persp.position.copy(controls.target).add(ortho.position.clone().sub(controls.target).setLength(d));
      persp.quaternion.copy(ortho.quaternion); camera = persp;
    }
    controls.object = camera; renderPass.camera = camera; controls.update(); appliedKey = '';
    for (const m of glowMats) m.uniforms.ortho.value = on ? 1 : 0;
    invalidate();
  }
  const DIR_ISO = new THREE.Vector3(1, 1, 1).normalize(), UP = new THREE.Vector3(0, 1, 0);
  let CAMT = null, NOW = performance.now();
  const ez = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  // bx: a plan box [x0, y0, z0, x1, y1, z1], or {pts: [[x, y, z], …]} to fit the points themselves (tighter for
  // round or scattered things); inset: pixels on each side that overlays cover, kept clear of what is framed
  function fitFor(bx, dir, inset = null) {
    const f = dir.clone().negate(), r = new THREE.Vector3().crossVectors(f, UP).normalize(), u = new THREE.Vector3().crossVectors(r, f);
    const pts = Array.isArray(bx) ? [] : bx.pts.map(p => W(...p));
    if (Array.isArray(bx)) for (const X of [bx[0], bx[3]]) for (const Y of [bx[1], bx[4]]) for (const Z of [bx[2], bx[5]]) pts.push(W(X, Y, Z));
    if (!pts.length) pts.push(new THREE.Vector3());
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) { const q = [p.dot(r), p.dot(u), p.dot(f)]; for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); } }
    const c = r.clone().multiplyScalar((lo[0] + hi[0]) / 2).addScaledVector(u, (lo[1] + hi[1]) / 2).addScaledVector(f, (lo[2] + hi[2]) / 2);
    const I = { l: 0, r: 0, t: 0, b: 0, ...(inset || {}) };
    if (I.l + I.r > VW * .7) I.l = I.r = 0;                 // overlays that cover most of the stage: frame under them
    if (I.t + I.b > VH * .7) I.t = I.b = 0;
    const fw = (VW - I.l - I.r) / VW, fh = (VH - I.t - I.b) / VH;
    const tv = Math.tan(THREE.MathUtils.degToRad(persp.fov / 2)), th = tv * VW / VH;
    let D = .5;
    for (const p0 of pts) {
      const p = p0.clone().sub(c), px = p.dot(r), py = p.dot(u), pz = p.dot(f);
      D = Math.max(D, Math.abs(px) / (th * fw * .97) - pz, Math.abs(py) / (tv * fh * .95) - pz);
    }
    // what is framed sits in the middle of the uncovered part of the stage
    c.addScaledVector(r, -(I.l - I.r) / VW * D * th).addScaledVector(u, (I.t - I.b) / VH * D * tv);
    return { c, D };
  }
  // the stage covered by modules floating over it (marked data-overlay): a tall one covers a side, a wide one a top or bottom
  function overlayInset() {
    const H = host.getBoundingClientRect(), I = { l: 0, r: 0, t: 0, b: 0 };
    if (!H.width || !H.height) return I;
    const full = document.fullscreenElement;
    for (const n of document.querySelectorAll('[data-overlay]')) {
      if (full && !full.contains(n)) continue;              // full screen: the modules are behind the stage
      const R = n.getBoundingClientRect();
      if (!R.width || !R.height || R.right <= H.left || R.left >= H.right || R.bottom <= H.top || R.top >= H.bottom) continue;
      const cl = Math.max(R.left, H.left), cr = Math.min(R.right, H.right), ct = Math.max(R.top, H.top), cb = Math.min(R.bottom, H.bottom);
      // tall for the stage, or by its own shape: a slim column of keys covers a side of the highest stage too
      if (cb - ct > H.height * .5 || cb - ct > 2 * (cr - cl)) { if (cl - H.left < H.right - cr) I.l = Math.max(I.l, cr - H.left); else I.r = Math.max(I.r, H.right - cl); }
      else if (ct - H.top < H.bottom - cb) I.t = Math.max(I.t, cb - H.top); else I.b = Math.max(I.b, H.bottom - ct);
    }
    return I;
  }
  // The last framing, redone when the stage changes size, until the user moves the camera themselves. inset is what
  // the page's overlays cover, or a list of such: what is shown stands where it is largest.
  let autoFrame = null;
  function frameBox(bx, dur = 900, minEl = 26, dirOverride = null, inset = null) {
    resize();                                               // the host may have just been shown or moved: fit its real size
    autoFrame = { bx, minEl, dirOverride, inset };
    if (!inset) inset = overlayInset();
    let dir = dirOverride ? dirOverride.clone().normalize() : camera.position.clone().sub(controls.target);
    dir = dir.lengthSq() > 1e-8 ? dir.normalize() : DIR_ISO.clone();
    const el = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)), lo = THREE.MathUtils.degToRad(minEl);
    if (el < lo) { const hz = Math.hypot(dir.x, dir.z) || 1; dir.set(dir.x / hz * Math.cos(lo), Math.sin(lo), dir.z / hz * Math.cos(lo)); }
    const { c, D } = [].concat(inset).map(one => fitFor(bx, dir, one)).reduce((a, b) => b.D < a.D ? b : a);
    const to = { t: c, off: dir.clone().multiplyScalar(D), zoom: camera === ortho ? orthoH / (D * fovK()) : null };
    if (reduceMotion || dur <= 1) {
      controls.target.copy(to.t); camera.position.copy(to.t).add(to.off);
      if (to.zoom) { ortho.zoom = to.zoom; ortho.updateProjectionMatrix(); }
      CAMT = null; invalidate(); return;
    }
    CAMT = { t0: performance.now(), dur, fromT: controls.target.clone(), fromO: camera.position.clone().sub(controls.target), fromZ: camera === ortho ? ortho.zoom : null, to };
    controls.enableDamping = false; invalidate();
  }
  function camStep(now) {
    if (!CAMT) return false;
    const k = ez(clamp01((now - CAMT.t0) / CAMT.dur));
    controls.target.lerpVectors(CAMT.fromT, CAMT.to.t, k);
    camera.position.copy(controls.target).add(CAMT.fromO.clone().lerp(CAMT.to.off, k));
    if (camera === ortho && CAMT.to.zoom && CAMT.fromZ) { ortho.zoom = THREE.MathUtils.lerp(CAMT.fromZ, CAMT.to.zoom, k); ortho.updateProjectionMatrix(); }
    if (k >= 1) { controls.enableDamping = true; CAMT = null; }
    return true;
  }
  // closer (k > 1) or farther (k < 1) toward what the camera looks at, or toward a point beside it that then stays where it
  // is on the screen, as a short glide; the angle stays
  function zoomBy(k, dur = 260, point = null) {
    settleCam();
    const off = camera.position.clone().sub(controls.target), far = off.length(), t = controls.target.clone();
    let zoom = null;
    if (camera === ortho) zoom = THREE.MathUtils.clamp(ortho.zoom * k, .05, 40);
    else off.setLength(THREE.MathUtils.clamp(far / k, controls.minDistance || .01, controls.maxDistance));
    if (point) t.lerp(point, 1 - (zoom ? ortho.zoom / zoom : off.length() / far));
    autoFrame = null;
    if (reduceMotion || dur <= 1) {
      controls.target.copy(t); camera.position.copy(t).add(off);
      if (zoom) { ortho.zoom = zoom; ortho.updateProjectionMatrix(); }
      invalidate(); return;
    }
    CAMT = { t0: performance.now(), dur, fromT: controls.target.clone(), fromO: camera.position.clone().sub(controls.target), fromZ: zoom ? ortho.zoom : null, to: { t, off, zoom } };
    controls.enableDamping = false; invalidate();
  }
  const cancelCam = () => { if (CAMT) { controls.enableDamping = true; CAMT = null; } };
  const settleCam = () => { if (CAMT) { camStep(CAMT.t0 + CAMT.dur + 1); controls.update(); } };   // jump to where a glide ends (tests)

  /* ---------- the loop: frames only while something moves ---------- */
  const tickers = new Set();
  let raf = 0, last = 0, wakeUntil = 0, visible = true, onScreen = true, disposed = false;
  const tmpV = new THREE.Vector2();
  function invalidate(ms = 0) {
    if (disposed) return;
    if (ms) wakeUntil = Math.max(wakeUntil, performance.now() + ms);
    if (!raf && visible && onScreen) raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0; if (disposed) return;
    // capped, not fixed: on a slow GPU an opening still finishes on time, in fewer frames
    const dt = last ? Math.min(.25, (now - last) / 1000) : 1 / 60; last = now; NOW = now;
    let more = camStep(now);
    for (const f of tickers) if (f(now, dt)) more = true;
    if (controls.update()) more = true;
    applyWeight();
    const bufH = renderer.getDrawingBufferSize(tmpV).y, pxScale = camera === ortho ? bufH * ortho.zoom / orthoH : bufH / fovK();
    for (const m of glowMats) m.uniforms.scale.value = pxScale;
    inkUntil = performance.now() + Math.max(8, dt * 250);  // a quarter of the time where a frame takes long
    composer.render();
    // controls.update() fires 'change', whose invalidate() may already have asked for the next frame:
    // ask once, or the copies double every frame while the camera moves
    if ((more || now < wakeUntil) && visible && onScreen) { if (!raf) raf = requestAnimationFrame(frame); }
    else if (!raf) last = 0;
  }
  const breathe = breather(() => invalidate());
  controls.addEventListener('change', () => invalidate());
  controls.addEventListener('start', () => { autoFrame = null; });
  const onVisibility = () => { visible = document.visibilityState === 'visible'; if (visible) invalidate(); };
  document.addEventListener('visibilitychange', onVisibility);
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => { onScreen = es.some(e => e.isIntersecting); if (onScreen) { if (unread) setTheme(theme); invalidate(); } }) : null;
  if (io) io.observe(host);
  function resize() {
    const [w, h] = box(), ratio = sharp(), other = ratio !== renderer.getPixelRatio();
    if (w === VW && h === VH && !other) return;
    VW = w; VH = h;
    persp.aspect = VW / VH; persp.updateProjectionMatrix(); orthoFrustum();
    if (other) {
      renderer.setPixelRatio(ratio); composer.setPixelRatio(ratio);
      for (const t of SCREEN) { t.measure(); t.tex.dispose(); t.gone = true; }
    }
    renderer.setSize(VW, VH); composer.setSize(VW, VH);
    const res = devRes();
    outlineMat.uniforms.res.value.copy(res); lineMat.resolution.copy(res); majorMat.resolution.copy(res); accentLineMat.resolution.copy(res);
    appliedKey = ''; invalidate();
    if (autoFrame) { const f = autoFrame; frameBox(f.bx, 0, f.minEl, f.dirOverride, f.inset); }
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(host);
  // A window that is carried to a screen with other points keeps its size, and only this tells of it.
  let points = null;
  const onPoints = () => { heedPoints(); resize(); };
  function heedPoints() {
    points?.removeEventListener('change', onPoints);
    points = matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`); points.addEventListener('change', onPoints);
  }
  heedPoints();

  /* ---------- pointer: picking, click (not drag) and hover ---------- */
  const RAY = new THREE.Raycaster(), NDC = new THREE.Vector2();
  function pick(cx, cy, objects, ok) {
    const r = canvas.getBoundingClientRect();
    NDC.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); RAY.setFromCamera(NDC, camera);
    for (const h of RAY.intersectObjects(objects, false)) if (!ok || ok(h.object)) return h.object;
    return null;
  }
  // screen position (px inside the canvas) of a plan point
  const VP = new THREE.Vector3();
  function project(x, y, z) {
    camera.updateMatrixWorld(); VP.copy(W(x, y, z)).project(camera);
    return { x: (VP.x + 1) / 2 * VW, y: (1 - VP.y) / 2 * VH, on: VP.z < 1 && VP.z > -1 && Math.abs(VP.x) < 1.04 && Math.abs(VP.y) < 1.04 };
  }
  function pickHit(cx, cy, objects, ok) {
    rayAt(cx, cy);
    for (const h of RAY.intersectObjects(objects, false)) if (!ok || ok(h.object, h)) return { object: h.object, instanceId: h.instanceId, point: h.point };
    return null;
  }
  function rayAt(cx, cy) {
    const r = canvas.getBoundingClientRect();
    NDC.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); RAY.setFromCamera(NDC, camera);
    return RAY;
  }
  // what lies under a place of the screen, on the plane that the camera looks at
  function inPlane(cx, cy) {
    const facing = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), controls.target);
    return rayAt(cx, cy).ray.intersectPlane(facing, new THREE.Vector3());
  }
  // The same on the ground, where the plates lie, so that the camera stays on them. Near the horizon that is far away, and
  // above it nowhere: there it is the camera's plane again.
  function onGround(cx, cy) {
    const at = rayAt(cx, cy).ray.intersectPlane(new THREE.Plane(UP, -controls.target.y), new THREE.Vector3());
    return at && at.distanceTo(controls.target) < 2 * camera.position.distanceTo(controls.target) ? at : inPlane(cx, cy);
  }
  /* Control profiles: 'plate' is the run and map views (orbit above the plate, zoom only once the stage
     is engaged, so the page still scrolls, unless the stage is alone); 'free' is the full-screen cloud (look
     from anywhere, always zoom). */
  let profile = 'plate', engaged = false;
  function setProfile(name) {
    profile = name === 'free' ? 'free' : 'plate';
    const free = profile === 'free';
    controls.minPolarAngle = free ? .02 : 0;
    controls.maxPolarAngle = free ? Math.PI - .02 : Math.PI * .495;
    controls.enableZoom = free || engaged || alone;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = free;
    controls.maxDistance = free ? 2500 : 400;
    persp.far = ortho.far = free ? 6000 : 900;
    persp.updateProjectionMatrix(); ortho.updateProjectionMatrix();
    invalidate();
  }
  const handlers = { click: null, hover: null, key: null, grab: null, drag: null, drop: null, dbl: null };
  let down = null, hoverAt = null, grab = null;
  const engage = on => { engaged = on; controls.enableZoom = profile === 'free' || on || alone; canvas.classList.toggle('engaged', on); };
  // A grab claims the pointer before OrbitControls sees it: this capture listener on the host runs first,
  // and controls.enabled = false makes OrbitControls ignore the press that follows on the canvas.
  host.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !handlers.grab || e.target !== canvas) return;
    const token = handlers.grab(e.clientX, e.clientY, e); if (!token) return;
    grab = { token, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, damping: controls.enableDamping };
    controls.enabled = false; controls.enableDamping = false;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* no capture: moves still arrive over the canvas */ }
    canvas.classList.add('grabbing');
  }, true);
  function endGrab(e, how) {
    const g = grab; grab = null; if (!g) return;
    controls.enabled = true; controls.enableDamping = g.damping;
    try { canvas.releasePointerCapture(g.id); } catch (_) { /* already released */ }
    canvas.classList.remove('grabbing');
    if (how === 'cancel') { if (handlers.drop) handlers.drop(0, 0, e, g.token, { cancel: true }); }
    else {
      if (!g.moved && handlers.click) handlers.click(e.clientX, e.clientY, e);
      if (handlers.drop) handlers.drop(e.clientX, e.clientY, e, g.token, { moved: g.moved });
    }
    invalidate();
  }
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; cancelCam(); engage(true); canvas.focus({ preventScroll: true }); });
  canvas.addEventListener('pointerup', e => {
    if (grab) { down = null; endGrab(e, 'up'); return; }
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return; }
    down = null; if (handlers.click) handlers.click(e.clientX, e.clientY, e);
  });
  canvas.addEventListener('pointercancel', e => { if (grab) endGrab(e, 'cancel'); });
  canvas.addEventListener('pointermove', e => {
    hoverAt = [e.clientX, e.clientY];
    if (grab) {
      if (!grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) > 5) grab.moved = true;
      if (grab.moved && handlers.drag) { handlers.drag(e.clientX, e.clientY, e, grab.token); invalidate(); }
      return;
    }
    if (!down && handlers.hover) handlers.hover(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', () => { hoverAt = null; if (!grab && handlers.hover) handlers.hover(null, null); });
  canvas.addEventListener('dblclick', e => { if (handlers.dbl) handlers.dbl(e.clientX, e.clientY, e); });
  canvas.addEventListener('blur', () => engage(false));
  // The wheel, before OrbitControls has it: a sharp screen halves the steps of that one, and where a browser shows its page
  // smaller than it is, one of them goes all the way. Two fingers that pinch on a trackpad come as a wheel with Ctrl, in small
  // steps, and no page scrolls by them: they are the stage's whether it is engaged or not, and it goes with them.
  host.addEventListener('wheel', e => {
    if (e.target !== canvas || grab || !(e.ctrlKey || controls.enableZoom)) return;
    e.preventDefault(); e.stopPropagation(); cancelCam();
    const px = e.deltaY * [1, 16, 100][e.deltaMode], pinched = e.ctrlKey && Math.abs(px) < 50;
    const k = Math.exp(-(pinched ? px * .01 : THREE.MathUtils.clamp(px, -240, 240) * .0016));
    if (px) zoomBy(k, 0, (profile === 'free' ? inPlane : onGround)(e.clientX, e.clientY));
  }, { capture: true, passive: false });
  canvas.addEventListener('keydown', e => {
    if (grab && e.key === 'Escape') { e.preventDefault(); endGrab(e, 'cancel'); return; }
    if (handlers.key && handlers.key(e)) { e.preventDefault(); invalidate(); }
  });

  /* ---------- shared solids: one extruded box and its crease lines per size, reused by many elements ---------- */
  const SHARED = new Map();
  function unitSolid(key, w, d, h, r) {
    if (SHARED.has(key)) return SHARED.get(key);
    r = Math.max(.01, Math.min(r, w / 2 - .01, d / 2 - .01));
    const sh = new THREE.Shape(); roundRect(sh, -w / 2, -d / 2, w, d, r);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: r > 3 ? 10 : 4 });
    geo.rotateX(-Math.PI / 2); geo.scale(TS, TS, TS);
    const l30 = new LineSegmentsGeometry().setPositions(creaseLines(geo, 30));
    const l60 = new LineSegmentsGeometry().setPositions(creaseLines(geo, 60));
    for (const g of [geo, l30, l60]) g.userData.shared = key;
    const unit = { key, w, d, h, geo, l30, l60 };
    SHARED.set(key, unit); return unit;
  }
  // an element on a shared solid: its own materials (so paint() lights it alone), the unit's geometry
  function solidFrom(unit, M, parent, ud) {
    const m = new THREE.Mesh(unit.geo, M.body); m.userData = ud || {};
    m.add(noRay(new THREE.Mesh(unit.geo, M.out)));
    const a = noRay(new LineSegments2(unit.l30, M.line)), b = noRay(new LineSegments2(unit.l60, M.major)); b.renderOrder = 1;
    a.userData.crease = true; m.add(a, b);
    parent.add(m); return m;
  }
  function disposeShared(prefix = '') {
    for (const [k, u] of [...SHARED]) if (k.startsWith(prefix)) { u.geo.dispose(); u.l30.dispose(); u.l60.dispose(); SHARED.delete(k); }
  }

  /* ---------- sprites: labels that always face the camera ---------- */
  // screen: true keeps a constant size in pixels (px tall), else the sprite is w × h plan units in the world
  const SCREEN = new Set(), AT = new THREE.Vector3();
  function sprite(w, h, P, draw, { screen = false, px = 14 } = {}) {
    const c = document.createElement('canvas'); let cw = 2, ch = 2;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    if (screen) { tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; }
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, sizeAttenuation: !screen });
    const sp = new THREE.Sprite(mat); sp.renderOrder = 4;
    const t = { c, x: c.getContext('2d'), tex, s: 0, w, h, mesh: sp, mat, gone: false, px: null, at: null };
    // one of a constant size has one point for each of the screen's: made finer, it would come out soft
    t.measure = () => {
      const ratio = renderer.getPixelRatio(), finest = screen ? px / h * ratio : P, s = t.s = Math.max(.6, Math.min(finest, 1024 / w, 1024 / h));
      cw = Math.max(2, Math.ceil(w * s)); ch = Math.max(2, Math.ceil(h * s));
      t.px = s === finest ? [cw / ratio, ch / ratio] : [px * w / h, px];
    };
    t.redraw = () => { if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; } const x = t.x; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); draw(x, t.s, PALC, t); t.gone = false; tex.needsUpdate = true; };
    tex.onUpdate = () => { c.width = c.height = 1; };
    sp.onBeforeRender = () => { if (t.gone) t.redraw(); if (screen) onPixels(t); };
    sp.userData.tp = t; t.measure();
    if (screen) { SCREEN.add(t); screenScale(t); } else sp.scale.set(w * TS, h * TS, 1);
    t.redraw(); TXT.add(t); return t;
  }
  // a screen sprite's world scale for its pixel height: perspective sprites without size attenuation are
  // sized in view units at distance 1; orthographic ones in world units
  function screenScale(t) {
    const unit = camera === ortho ? (ortho.top - ortho.bottom) / ortho.zoom / VH : 2 * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2)) / VH;
    t.mesh.scale.set(t.px[0] * unit, t.px[1] * unit, 1);
  }
  // A label is seen whole as long as what it names is in the view: hold keeps its edge inside, and hung is where a label
  // of w × h pixels with the middle of its foot at (x, y) comes to stand.
  const hold = (edge, room, size) => Math.max(6, Math.min(edge, room - size - 6));
  const hung = (x, y, w, h) => ({ x: hold(x - w / 2, VW, w) + w / 2, y: hold(y - h, VH, h) + h });
  // It stands on whole pixels, or its letters come out soft. t.at is where it was hung (mesh.center); this moves it a little.
  function onPixels(t) {
    const to = t.mesh.center, ratio = renderer.getPixelRatio();
    t.at ??= to.clone();
    AT.setFromMatrixPosition(t.mesh.matrixWorld).project(camera);
    const seen = Math.abs(AT.x) < 1 && Math.abs(AT.y) < 1;
    for (const [k, room, size] of [['x', VW, t.px[0]], ['y', VH, t.px[1]]]) {
      const p = (AT[k] + 1) / 2 * room;
      let edge = p - t.at[k] * size;
      if (seen) edge = hold(edge, room, size);
      to[k] = (p - Math.round(edge * ratio) / ratio) / size;
    }
  }
  weightHooks.add(() => { for (const t of SCREEN) screenScale(t); });

  /* ---------- instanced outlines: the silhouette shader, per instance ---------- */
  function outlineInstanced() {
    return new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color() }, thickness: outlineMat.uniforms.thickness, res: outlineMat.uniforms.res, opacity: { value: 1 } },
      vertexShader: `uniform float thickness; uniform vec2 res;
        void main() {
          mat4 m = modelViewMatrix;
          #ifdef USE_INSTANCING
            m = m * instanceMatrix;
          #endif
          vec4 p = projectionMatrix * m * vec4(position, 1.0);
          vec4 n = projectionMatrix * vec4(normalize(mat3(m) * normal), 0.0);
          vec2 d = length(n.xy) > 1e-5 ? normalize(n.xy) : vec2(0.0);
          p.xy += d * thickness * 2.0 / res * p.w;
          gl_Position = p;
        }`,
      fragmentShader: OUT_FS, side: THREE.BackSide, transparent: true, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 24,
    });
  }
  // paint()'s colour mix for one colour (instance colours of orbs)
  function mixColor(out, base, vis, hot, hov, col = accent) {
    out.copy(base); if (hov > .01) out.lerp(INKHI, hov * .5); if (hot > .01) out.lerp(col, hot); if (vis < .999) out.lerp(BG_COL, 1 - vis);
    return out;
  }

  function disposeGroup(g) {
    g.traverse(o => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      const t = o.userData && o.userData.tp; if (t) { t.tex.dispose(); TXT.delete(t); SCREEN.delete(t); }
      for (const m of [].concat(o.material || [])) {
        if (m === bodyMat || m === lineMat || m === majorMat || m === outlineMat || m === recessMat || m === accentLineMat) continue;
        glowMats.delete(m); softGlows.delete(m); lineMats.delete(m);
        if (m.map) m.map.dispose(); m.dispose();
      }
    });
    if (g.parent) g.parent.remove(g);
  }
  function dispose() {
    disposed = true; if (raf) cancelAnimationFrame(raf); raf = 0;
    media.removeEventListener('change', onScheme); window.removeEventListener('forge-theme', onScheme); document.removeEventListener('visibilitychange', onVisibility);
    if (io) io.disconnect(); if (ro) ro.disconnect(); points.removeEventListener('change', onPoints);
    controls.dispose(); disposeGroup(scene); target.dispose(); composer.dispose && composer.dispose(); renderer.dispose();
    canvas.remove(); probe.remove();
  }

  onScheme();
  controls.target.set(0, 0, 0); camera.position.copy(DIR_ISO).multiplyScalar(20);

  return {
    THREE, W, TS, CW, scene, renderer, canvas, controls, host,
    get camera() { return camera; }, get theme() { return theme; }, get PALC() { return PALC; }, get size() { return [VW, VH]; }, get hover() { return hoverAt; },
    accent, picked, BG_COL, INKHI, DETAIL, GLASSON, bodyMat, lineMat, majorMat, outlineMat, recessMat, accentLineMat,
    glowPoints, softMat, fat, loopL, noRay, rbox, inset, seg, polyLine, cumLen, alongPts, moveGlow, roundRect,
    mats, lmat, paint, lineCol, setOp, solid, loopAt, roofPlate, cone,
    tplane, release, roofAt, frontAt, lines, rr, font, advance, fitWords, line, heading, hung, fit, wrap, ellipsis, pxIn,
    ends, curve, arc, statusColor, statusHex, isHollow, lamp, sevColor, sevHex, cssColor,
    frameBox, fitFor, zoomBy, cancelCam, settleCam, setOrtho, overlayInset, isOrtho: () => camera === ortho, invalidate, breathe, tickers, themeHooks, weightHooks,
    pick, pickHit, rayAt, project, pxPerUnit, handlers, disposeGroup, dispose, reduceMotion, now: () => NOW,
    setProfile, get profile() { return profile; }, unitSolid, solidFrom, disposeShared, sprite, outlineInstanced, mixColor,
    LineSegments2, LineSegmentsGeometry, creaseLines,
  };
}
