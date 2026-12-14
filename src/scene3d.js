// ============================================================
//  WORLD: three.js arcade hall rendered HD-2D style
//  low-res render target -> depth of field -> bloom -> grade -> pixel upscale
// ============================================================
import * as THREE from 'three';

const W = {};
window.World = W;
const SPR = () => window.SPR;
const GS = () => window.GS;

let renderer, canvas, camera, hall, street, cur, px = 3, iw = 640, ih = 360;
let rtScene, rtDof, rtB = [], rtT = [], quad, quadScene, quadCam, M = {};
const clock = { t: 0 };

// ---------- small helpers ----------
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = k => k * k * (3 - 2 * k);
function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function cv(w, h) { return SPR().mk(w, h); }
function tex(c, o = {}) {
  const t = new THREE.CanvasTexture(c.c || c);
  t.colorSpace = o.data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = o.nomip ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = !o.nomip;
  t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function normalFromHeight(h, strength) {
  const w = h.w, hh = h.h, src = h.x.getImageData(0, 0, w, hh).data, out = cv(w, hh), img = out.x.createImageData(w, hh), d = img.data;
  const H = (x, y) => src[(((y + hh) % hh) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    let nx = (H(x - 1, y) - H(x + 1, y)) * strength, ny = (H(x, y + 1) - H(x, y - 1)) * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const p = (y * w + x) * 4; d[p] = (nx * 0.5 + 0.5) * 255; d[p + 1] = (ny * 0.5 + 0.5) * 255; d[p + 2] = (nz * 0.5 + 0.5) * 255; d[p + 3] = 255;
  }
  out.x.putImageData(img, 0, 0); return out;
}
function rgb(r, g, b) { return `rgb(${r | 0},${g | 0},${b | 0})`; }
function planeUV(w, h, tile) { const g = new THREE.PlaneGeometry(w, h); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * h / tile); return g; }
function std(o) { return new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0 }, o)); }
function add(parent, mesh, x, y, z, ry) { mesh.position.set(x, y, z); if (ry) mesh.rotation.y = ry; parent.add(mesh); mesh.castShadow = mesh.receiveShadow = true; return mesh; }
function box(w, h, d, mat) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); }
function glowMat(map, k, col) { const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }); m.color.set(col || 0xffffff).multiplyScalar(k); return m; }

// ============================================================
//  PROCEDURAL PIXEL TEXTURES
// ============================================================
const T = {};
function makeTextures() {
  const px = SPR().pxText;
  // ---- bricks (128px = 2 m)
  const brick = (base, seed) => {
    const c = cv(128, 128), h = cv(128, 128), r = rng(seed);
    for (let row = 0; row < 16; row++) {
      const off = row & 1 ? 8 : 0;
      for (let b = -1; b < 9; b++) {
        const x0 = b * 16 + off, y0 = row * 8, v = r(), blue = r() < 0.12, dark = r() < 0.15;
        let [R, G, B] = base; R += (v - 0.5) * 22; G += (v - 0.5) * 14; B += (v - 0.5) * 18;
        if (blue) { R *= 0.75; B *= 1.25; } if (dark) { R *= 0.7; G *= 0.7; B *= 0.7; }
        for (let y = 0; y < 7; y++) for (let x = 0; x < 15; x++) {
          const n = r() * 0.16 - 0.08, edge = (x === 0 || y === 0) ? 1.12 : (x === 14 || y === 6) ? 0.82 : 1;
          const k = (1 + n) * edge * (1 - (y0 + y) / 128 * 0.25);
          c.x.fillStyle = rgb(R * k, G * k, B * k); c.x.fillRect(((x0 + x) % 128 + 128) % 128, y0 + y, 1, 1);
          const hv = (x === 0 || y === 0 || x === 14 || y === 6) ? 150 : 205 + r() * 40;
          h.x.fillStyle = rgb(hv, hv, hv); h.x.fillRect(((x0 + x) % 128 + 128) % 128, y0 + y, 1, 1);
        }
        if (r() < 0.25) { const cx = x0 + 2 + (r() * 10 | 0), cy = y0 + 1 + (r() * 4 | 0); c.x.fillStyle = 'rgba(0,0,0,.35)'; c.x.fillRect(((cx % 128) + 128) % 128, cy, 2, 1); h.x.fillStyle = '#555'; h.x.fillRect(((cx % 128) + 128) % 128, cy, 2, 1); }
      }
      c.x.fillStyle = rgb(base[0] * 0.33, base[1] * 0.3, base[2] * 0.36); c.x.fillRect(0, row * 8 + 7, 128, 1);
      h.x.fillStyle = '#2a2a2a'; h.x.fillRect(0, row * 8 + 7, 128, 1);
      for (let b = 0; b < 8; b++) { const xx = b * 16 + off + 15; c.x.fillRect(xx % 128, row * 8, 1, 7); h.x.fillRect(xx % 128, row * 8, 1, 7); c.x.fillStyle = rgb(base[0] * 0.33, base[1] * 0.3, base[2] * 0.36); }
    }
    return { map: tex(c), normal: tex(normalFromHeight(h, 2.2), { data: true }) };
  };
  T.brick = brick([88, 52, 70], 3);
  T.brickRed = brick([120, 58, 46], 9);
  // ---- wood wainscot (64px = 1 m)
  {
    const c = cv(64, 64), h = cv(64, 64), r = rng(5);
    for (let x = 0; x < 64; x++) {
      const plank = x >> 3, pv = rng(plank + 11)();
      for (let y = 0; y < 64; y++) {
        const grain = Math.sin(y * 0.35 + plank * 3 + Math.sin(x * 1.3) * 0.8) * 0.08 + r() * 0.06;
        const k = 0.8 + pv * 0.35 + grain, edge = (x & 7) === 0 ? 0.55 : (x & 7) === 7 ? 0.8 : 1;
        c.x.fillStyle = rgb(78 * k * edge, 44 * k * edge, 34 * k * edge); c.x.fillRect(x, y, 1, 1);
        const hv = (x & 7) === 0 ? 60 : 200 + grain * 200; h.x.fillStyle = rgb(hv, hv, hv); h.x.fillRect(x, y, 1, 1);
      }
    }
    T.wood = { map: tex(c), normal: tex(normalFromHeight(h, 1.5), { data: true }) };
  }
  // ---- arcade carpet (128px = 2 m)
  {
    const c = cv(128, 128), h = cv(128, 128), r = rng(21);
    c.x.fillStyle = '#160d2c'; c.x.fillRect(0, 0, 128, 128);
    const cols = ['#c42a86', '#25b6c4', '#d8a61a', '#6a3ad8', '#2ad86a'];
    for (let i = 0; i < 46; i++) {
      const x = r() * 128 | 0, y = r() * 128 | 0, col = cols[i % cols.length], kind = r() * 5 | 0;
      for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) {
        c.x.fillStyle = col; const X = x + ox, Y = y + oy;
        if (kind === 0) { for (let k = 0; k < 6; k++) c.x.fillRect(X + k, Y + (k & 1 ? 1 : 0), 1, 2); }
        else if (kind === 1) { c.x.fillRect(X, Y, 4, 1); c.x.fillRect(X + 1, Y + 1, 2, 1); c.x.fillRect(X + 1, Y - 1, 2, 1); }
        else if (kind === 2) { for (let k = 0; k < 5; k++) c.x.fillRect(X + k, Y + 4 - k, 1, 1); for (let k = 0; k < 5; k++) c.x.fillRect(X + k, Y + 4, 1, 1); c.x.fillRect(X, Y, 1, 5); }
        else if (kind === 3) { c.x.fillRect(X, Y, 2, 2); }
        else { c.x.fillRect(X, Y + 1, 5, 1); c.x.fillRect(X + 2, Y - 1, 1, 5); }
      }
    }
    const id = c.x.getImageData(0, 0, 128, 128), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = 0.85 + r() * 0.3; d[i] *= n; d[i + 1] *= n; d[i + 2] *= n; }
    c.x.putImageData(id, 0, 0);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const v = 150 + r() * 80; h.x.fillStyle = rgb(v, v, v); h.x.fillRect(x, y, 1, 1); }
    T.carpet = { map: tex(c), normal: tex(normalFromHeight(h, 0.9), { data: true }) };
  }
  // ---- glossy floor tiles (64px = 1 m)
  {
    const c = cv(64, 64), h = cv(64, 64), r = rng(8);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const g = (x & 31) === 0 || (y & 31) === 0, chk = ((x >> 5) + (y >> 5)) & 1, n = r() * 10;
      c.x.fillStyle = g ? '#0c0a12' : chk ? rgb(30 + n, 26 + n, 40 + n) : rgb(22 + n, 20 + n, 32 + n); c.x.fillRect(x, y, 1, 1);
      h.x.fillStyle = g ? '#404040' : '#d0d0d0'; h.x.fillRect(x, y, 1, 1);
    }
    T.tile = { map: tex(c), normal: tex(normalFromHeight(h, 1.6), { data: true }) };
  }
  // ---- ceiling tiles (64px = 1 m)
  {
    const c = cv(64, 64), r = rng(4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const g = (x & 31) === 0 || (y & 31) === 0; const n = r() * 6;
      c.x.fillStyle = g ? '#2a2236' : (r() < 0.06 ? '#120e1a' : rgb(24 + n, 20 + n, 32 + n)); c.x.fillRect(x, y, 1, 1);
    }
    T.ceil = tex(c);
  }
  // ---- asphalt (64 = 2 m) and pavement (64 = 2 m)
  {
    const c = cv(64, 64), r = rng(77);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const n = r() * 16; c.x.fillStyle = rgb(26 + n, 26 + n, 34 + n); c.x.fillRect(x, y, 1, 1); }
    T.asphalt = tex(c);
    const p = cv(64, 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const g = (x & 31) === 0 || (y & 15) === 0; const n = r() * 12; p.x.fillStyle = g ? '#2a2a33' : rgb(70 + n, 70 + n, 82 + n); p.x.fillRect(x, y, 1, 1); }
    T.pave = tex(p);
  }
  // ---- metal + plastic
  {
    const c = cv(16, 16), r = rng(2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const n = r() * 14; c.x.fillStyle = rgb(70 + n, 72 + n, 84 + n); c.x.fillRect(x, y, 1, 1); }
    T.metal = tex(c);
  }
  // ---- speaker grill
  {
    const c = cv(32, 32); c.x.fillStyle = '#121016'; c.x.fillRect(0, 0, 32, 32);
    for (let y = 1; y < 32; y += 3) for (let x = 1 + (y % 2); x < 32; x += 3) { c.x.fillStyle = '#2a2633'; c.x.fillRect(x, y, 1, 1); }
    c.x.fillStyle = '#3a3546'; c.x.fillRect(0, 0, 32, 1); c.x.fillRect(0, 31, 32, 1);
    T.grill = tex(c, { clamp: true });
    const k = cv(32, 32); k.x.fillStyle = '#0d0b10'; k.x.fillRect(0, 0, 32, 32);
    for (let r0 = 15; r0 > 0; r0--) { k.x.fillStyle = r0 > 13 ? '#3a3440' : r0 > 5 ? (r0 & 1 ? '#1d1a22' : '#24202a') : r0 > 3 ? '#4a4452' : '#15121a'; k.x.beginPath(); k.x.arc(16, 16, r0, 0, 7); k.x.fill(); }
    T.cone = tex(k, { clamp: true });
  }
  // ---- leaf for plants
  {
    const c = cv(32, 48);
    const leaf = (x, y, dx, dy, n, col) => { for (let i = 0; i < n; i++) { c.x.fillStyle = col; c.x.fillRect(Math.round(x + dx * i), Math.round(y + dy * i), 3, 2); } };
    for (let i = 0; i < 9; i++) { const a = -1.2 + i * 0.3; leaf(15, 46, Math.sin(a) * 1.4, -1.6 + Math.abs(a) * 0.5, 18 + (i % 3) * 4, i % 2 ? '#2f8a4a' : '#3fae5c'); }
    T.leaf = tex(c, { clamp: true, nomip: true });
  }
  // ---- door
  {
    const c = cv(48, 64); c.x.fillStyle = '#26303f'; c.x.fillRect(0, 0, 48, 64);
    c.x.fillStyle = '#1a212c'; c.x.fillRect(23, 0, 2, 64); c.x.fillRect(4, 6, 15, 20); c.x.fillRect(29, 6, 15, 20);
    c.x.fillStyle = '#3c4a5f'; c.x.fillRect(0, 0, 48, 1);
    c.x.fillStyle = '#b9b9c6'; c.x.fillRect(5, 34, 14, 2); c.x.fillRect(29, 34, 14, 2);
    c.x.fillStyle = '#c33'; c.x.fillRect(8, 40, 8, 3); c.x.fillRect(32, 40, 8, 3);
    T.door = tex(c, { clamp: true });
  }
}

// ---------- cabinet art ----------
function sideArt(hue, seed, kind) {
  const c = cv(64, 128), r = rng(seed), x = c.x;
  x.fillStyle = `hsl(${hue},45%,14%)`; x.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 6; i++) { x.fillStyle = `hsl(${hue + i * 18},85%,${45 + i * 4}%)`; for (let y = 0; y < 128; y++) x.fillRect(Math.floor(y * 0.45) - 30 + i * 5, y, 3, 1); }
  x.fillStyle = `hsl(${hue + 180},90%,60%)`;
  const icon = [['00110', '01100', '11111', '00110', '01100'], ['00100', '01110', '11111', '01110', '01010'], ['01110', '11111', '10101', '11111', '01010']][kind % 3];
  for (let yy = 0; yy < 5; yy++) for (let xx = 0; xx < 5; xx++) if (icon[yy][xx] === '1') x.fillRect(22 + xx * 5, 30 + yy * 5, 5, 5);
  for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(255,255,255,' + (0.03 + r() * 0.05) + ')'; x.fillRect(r() * 64 | 0, r() * 128 | 0, 1, 1); }
  x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, 96, 64, 32);
  const t = tex(c, { clamp: true }); t.repeat.set(1, 1 / 1.95); t.offset.set(0.5, 0); return t;
}
function marqueeCanvas(title, hue) {
  const c = cv(128, 32), x = c.x, P = SPR();
  const g = x.createLinearGradient(0, 0, 0, 32); g.addColorStop(0, `hsl(${hue},80%,22%)`); g.addColorStop(1, `hsl(${hue + 30},80%,10%)`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 8; i++) { x.fillStyle = `hsla(${hue + 40},90%,60%,.12)`; x.fillRect(i * 18, 0, 6, 32); }
  const s = P.pxW(title, 2) > 120 ? 1 : 2, w = P.pxW(title, s), x0 = (128 - w) >> 1, y0 = s === 2 ? 11 : 13;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 2]]) P.pxText(x, title, x0 + dx, y0 + dy, '#0a0612', s);
  P.pxText(x, title, x0, y0, `hsl(${hue + 180},100%,75%)`, s);
  P.pxText(x, title, x0, y0, '#fff8e0', s === 2 ? 1 : 1);
  P.pxText(x, title, x0, y0, `hsl(${hue + 180},100%,72%)`, s);
  return c;
}
function bezelCanvas(hue) {
  const c = cv(160, 128), x = c.x, P = SPR();
  x.fillStyle = '#0b0912'; x.fillRect(0, 0, 160, 128);
  x.fillStyle = `hsl(${hue},70%,40%)`; x.fillRect(0, 0, 160, 2); x.fillRect(0, 126, 160, 2);
  for (let i = 0; i < 4; i++) { x.fillStyle = `hsla(${hue + i * 30},80%,55%,.5)`; x.fillRect(2, 4 + i * 3, 10 - i * 2, 1); x.fillRect(148 + i * 2, 4 + i * 3, 10 - i * 2, 1); }
  P.pxText(x, 'INSERT COIN', 58, 120, `hsl(${hue + 40},80%,60%)`); P.pxText(x, '1 PLAYER', 4, 120, '#6a5a8a');
  return c;
}
function panelCanvas(hue) {
  const c = cv(128, 32), x = c.x;
  x.fillStyle = '#1a1030'; x.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 5; i++) { x.fillStyle = `hsla(${hue + i * 25},90%,55%,.55)`; x.fillRect(0, 4 + i * 5, 34 - i * 4, 2); }
  x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(0, 0, 128, 1);
  return c;
}
function coinDoor(hue) {
  const c = cv(64, 128), e = cv(64, 128), x = c.x, P = SPR();
  x.fillStyle = `hsl(${hue},40%,10%)`; x.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 3; i++) { x.fillStyle = `hsl(${hue + 20 * i},85%,45%)`; x.fillRect(4 + i * 4, 0, 2, 128); x.fillRect(54 - i * 4, 0, 2, 128); }
  x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(4, 0, 12, 128); x.fillRect(48, 0, 12, 128);
  x.fillStyle = '#05040b'; x.fillRect(18, 14, 28, 34); x.fillStyle = '#231743'; x.fillRect(19, 15, 26, 32);
  x.fillStyle = '#3a2a66'; x.fillRect(19, 15, 26, 1);
  for (const sx of [22, 34]) { x.fillStyle = '#07040e'; x.fillRect(sx, 19, 8, 14); e.x.fillStyle = '#ffb347'; e.x.fillRect(sx + 3, 21, 2, 10); x.fillStyle = '#7a4a08'; x.fillRect(sx + 3, 21, 2, 10); }
  P.pxText(x, '5 KR', 24, 38, '#8d7fc0');
  e.x.fillStyle = '#000'; const em = e.x.getImageData(0, 0, 64, 128); for (let i = 3; i < em.data.length; i += 4) if (!em.data[i]) { em.data[i - 3] = em.data[i - 2] = em.data[i - 1] = 0; em.data[i] = 255; } e.x.putImageData(em, 0, 0);
  x.fillStyle = '#05040b'; x.fillRect(22, 70, 20, 4);
  return { map: tex(c, { clamp: true }), emissive: tex(e, { clamp: true }) };
}

// ---------- krypto cabinet art (green terminal neon, hex/binary decals, locks and keys) ----------
const HEX = '0123456789ABCDEF';
function sideArtK(seed, H) {
  const c = cv(64, 128), r = rng(seed), x = c.x, P = SPR();
  x.fillStyle = '#0a2624'; x.fillRect(0, 0, 64, 128);
  // columns of hex/binary, brighter near the top of each run
  for (let col = 0; col < 16; col++) {
    const run = 4 + (r() * 10 | 0), y0 = r() * 128 | 0;
    for (let k = 0; k < 22; k++) {
      const y = (y0 + k * 6) % 128, a = Math.max(0.08, 0.55 - ((k + run) % 12) * 0.05);
      P.pxText(x, col % 3 === 0 ? (r() < 0.5 ? '0' : '1') : HEX[r() * 16 | 0], col * 4, y, `rgba(150,205,195,${a * 0.35})`);
    }
  }
  // diagonal neon stripes (like the other cabinets, in green/gold)
  for (let i = 0; i < 4; i++) { x.fillStyle = ['#2f6e66', '#245a54', '#8a7340', '#6b5830'][i]; for (let y = 0; y < 128; y++) x.fillRect(Math.floor(y * 0.45) - 30 + i * 5, y, 3, 1); }
  // big key + padlock decal
  const key = ['0111000000000', '1000100000000', '1000111111111', '1000100001010', '0111000001010'];
  key.forEach((row, yy) => { for (let xx = 0; xx < 13; xx++) if (row[xx] === '1') { x.fillStyle = '#c9a45a'; x.fillRect(6 + xx * 4, 26 + yy * 4, 4, 4); } });
  const lock = ['0011100', '0100010', '0100010', '1111111', '1110111', '1110111', '1111111'];
  lock.forEach((row, yy) => { for (let xx = 0; xx < 7; xx++) if (row[xx] === '1') { x.fillStyle = yy < 3 ? '#a9cfc6' : '#6f9e95'; x.fillRect(18 + xx * 4, 56 + yy * 4, 4, 4); } });
  P.pxText(x, '0xC0DE', 20, 92, '#c9a45a');
  x.fillStyle = 'rgba(0,0,0,.4)'; x.fillRect(0, 100, 64, 28);
  const t = tex(c, { clamp: true }); t.repeat.set(1, 1 / H); t.offset.set(0.5, 0); return t;
}
function bezelCanvasK() {
  const c = cv(160, 128), x = c.x, P = SPR();
  x.fillStyle = '#081c1b'; x.fillRect(0, 0, 160, 128);
  x.fillStyle = '#2f6e66'; x.fillRect(0, 0, 160, 2); x.fillRect(0, 126, 160, 2);
  for (let i = 0; i < 4; i++) { x.fillStyle = `rgba(143,191,180,${0.35 - i * 0.07})`; x.fillRect(2, 4 + i * 3, 10 - i * 2, 1); x.fillRect(148 + i * 2, 4 + i * 3, 10 - i * 2, 1); }
  P.pxText(x, 'INSERT KEY', 62, 120, '#c9a45a'); P.pxText(x, 'AES-256', 4, 120, '#5f8f86');
  return c;
}
function panelCanvasK() {
  const c = cv(128, 32), x = c.x, P = SPR();
  x.fillStyle = '#0c2a28'; x.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 18; i++) P.pxText(x, HEX[(i * 7 + 3) & 15] + HEX[(i * 11) & 15], 2 + (i % 6) * 21, 3 + Math.floor(i / 6) * 9, 'rgba(143,191,180,.12)');
  x.fillStyle = '#8a7340'; x.fillRect(0, 0, 128, 1); x.fillRect(0, 31, 128, 1);
  return c;
}
function coinDoorK() {
  const c = cv(64, 128), e = cv(64, 128), x = c.x, P = SPR();
  x.fillStyle = '#0a2624'; x.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 128; y += 6) { P.pxText(x, (y * 37 >> 3).toString(2).slice(-3), 2, y, 'rgba(143,191,180,.12)'); P.pxText(x, (y * 13 >> 2).toString(2).slice(-3), 51, y, 'rgba(143,191,180,.12)'); }
  x.fillStyle = '#061614'; x.fillRect(18, 14, 28, 34); x.fillStyle = '#0f3d3a'; x.fillRect(19, 15, 26, 32);
  // a single key slot that glows
  x.fillStyle = '#061614'; x.fillRect(29, 19, 6, 14); e.x.fillStyle = '#7fb8ac'; e.x.fillRect(31, 21, 2, 10); x.fillStyle = '#1d5c55'; x.fillRect(31, 21, 2, 10);
  P.pxText(x, 'KEY', 26, 38, '#8fbfb4');
  e.x.fillStyle = '#000'; const em = e.x.getImageData(0, 0, 64, 128); for (let i = 3; i < em.data.length; i += 4) if (!em.data[i]) { em.data[i - 3] = em.data[i - 2] = em.data[i - 1] = 0; em.data[i] = 255; } e.x.putImageData(em, 0, 0);
  x.fillStyle = '#061614'; x.fillRect(22, 70, 20, 4);
  return { map: tex(c, { clamp: true }), emissive: tex(e, { clamp: true }) };
}
// a cipher wheel (Caesar disc): outer ring A-Z, inner ring shifted, drawn once; the inner disc turns in the hall
function cipherWheelCanvas(inner) {
  const c = cv(96, 96), x = c.x, P = SPR(), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  x.fillStyle = inner ? '#1d5c55' : '#8a7340'; x.beginPath(); x.arc(48, 48, inner ? 34 : 47, 0, Math.PI * 2); x.fill();
  x.fillStyle = inner ? '#0a2624' : '#2a1f0c'; x.beginPath(); x.arc(48, 48, inner ? 31 : 44, 0, Math.PI * 2); x.fill();
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2 - Math.PI / 2, rr = inner ? 25 : 39;
    P.pxText(x, A[(i + (inner ? 3 : 0)) % 26], Math.round(48 + Math.cos(a) * rr - 1), Math.round(48 + Math.sin(a) * rr - 2), inner ? '#a9cfc6' : '#d9c48f');
  }
  if (inner) { x.fillStyle = '#c9a45a'; x.fillRect(46, 40, 4, 16); x.fillRect(40, 46, 16, 4); x.fillStyle = '#0a2624'; x.fillRect(47, 47, 2, 2); }
  return c;
}

// ---------- animated mini-game screens (64x48) ----------
const SCREENS = [];
function makeScreens() {
  for (let k = 0; k < 5; k++) { const c = cv(64, 48); SCREENS.push({ c, t: tex(c, { clamp: true, nomip: true }), kind: k, seed: k * 17 }); }
}
function drawScreens(t) {
  const P = SPR();
  for (const s of SCREENS) {
    if (N.on && N.k > 0.8) { nightScreen(s, t); continue; }
    const x = s.c.x, f = Math.floor(t * 10);
    x.fillStyle = '#04060f'; x.fillRect(0, 0, 64, 48);
    if (s.kind === 0) {  // space shooter
      for (let i = 0; i < 24; i++) { const sx = (i * 37) % 64, sy = (i * 13 + f * (1 + i % 3)) % 48; x.fillStyle = i % 4 ? '#556' : '#fff'; x.fillRect(sx, sy, 1, 1); }
      for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) { const ix = 6 + i * 9 + Math.round(Math.sin(t * 1.5) * 5), iy = 6 + r * 7; x.fillStyle = ['#ff4d7a', '#ffd23f', '#3dff8b'][r]; x.fillRect(ix, iy, 5, 3); x.fillRect(ix + (f & 1), iy + 3, 1, 1); x.fillRect(ix + 4 - (f & 1), iy + 3, 1, 1); }
      const sx = 32 + Math.round(Math.sin(t * 2.3) * 20); x.fillStyle = '#2de2e6'; x.fillRect(sx - 3, 41, 7, 3); x.fillRect(sx, 39, 1, 2);
      x.fillStyle = '#fff'; x.fillRect(sx, 38 - (f * 3) % 30, 1, 3);
    } else if (s.kind === 1) {  // racer
      for (let y = 20; y < 48; y++) { const k = (y - 20) / 28, w = 8 + k * 50, cx = 32 + Math.sin(t * 0.8 + k * 1.5) * 6 * (1 - k); x.fillStyle = ((y + f) >> 2) & 1 ? '#2a8a3a' : '#33a346'; x.fillRect(0, y, 64, 1); x.fillStyle = '#3a3a48'; x.fillRect(cx - w / 2, y, w, 1); if (((y + f * 2) >> 2) & 1) { x.fillStyle = '#eee'; x.fillRect(cx - 1, y, 2, 1); } }
      const g = x.createLinearGradient(0, 0, 0, 20); g.addColorStop(0, '#2a1a6a'); g.addColorStop(1, '#ff7a5a'); x.fillStyle = g; x.fillRect(0, 0, 64, 20);
      x.fillStyle = '#ffd23f'; x.fillRect(26, 12, 12, 8);
      x.fillStyle = '#e33'; x.fillRect(27, 39, 10, 5); x.fillStyle = '#111'; x.fillRect(27, 43, 3, 2); x.fillRect(34, 43, 3, 2);
    } else if (s.kind === 2) {  // blocks
      x.fillStyle = '#16163a'; x.fillRect(18, 0, 28, 48);
      const cols = ['#ff4d5e', '#3fa7ff', '#ffd23f', '#3dff8b', '#c86bff'], r = rng(7);
      for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) if (r() < 0.7) { x.fillStyle = cols[(row + col) % 5]; x.fillRect(18 + col * 4, 44 - row * 4, 3, 3); }
      const by = (f % 40); x.fillStyle = '#c86bff'; for (const [a, b] of [[0, 0], [1, 0], [2, 0], [1, 1]]) x.fillRect(26 + a * 4, by + b * 4, 3, 3);
      P.pxText(x, String(1200 + f * 10 % 9000), 2, 2, '#fff');
    } else if (s.kind === 3) {  // maze
      x.fillStyle = '#1a2ad8'; for (let i = 0; i < 6; i++) { x.fillRect(4, 4 + i * 8, 56, 1); } for (let i = 0; i < 8; i++) x.fillRect(4 + i * 8, 4, 1, 40);
      x.fillStyle = '#ffd8a0'; for (let i = 0; i < 7; i++) for (let j = 0; j < 5; j++) if ((i + j + Math.floor(f / 8)) % 3) x.fillRect(8 + i * 8, 8 + j * 8, 1, 1);
      const px2 = 8 + ((f >> 1) % 49); x.fillStyle = '#ffe24d'; x.fillRect(px2 - 2, 22, 5, 5); x.fillStyle = '#04060f'; if (f & 2) x.fillRect(px2 + 1, 24, 2, 1);
      x.fillStyle = '#ff5ad0'; x.fillRect(px2 - 14, 22, 5, 5); x.fillRect(px2 - 14, 27, 1, 1); x.fillRect(px2 - 10, 27, 1, 1);
    } else {  // attract mode
      for (let y = 0; y < 48; y++) { x.fillStyle = `hsl(${(y * 6 + f * 8) % 360},80%,${20 + (y % 4 === 0 ? 10 : 0)}%)`; x.fillRect(0, y, 64, 1); }
      if (f % 10 < 6) { P.pxText(x, 'INSERT', 20, 14, '#fff'); P.pxText(x, 'COIN', 24, 24, '#ffd23f'); }
      P.pxText(x, 'HI 99999', 16, 38, '#2de2e6');
    }
    s.t.needsUpdate = true;
  }
}

// ============================================================
//  CABINET BUILDER
// ============================================================
const PROFILE = [[-0.50, 0], [-0.50, 1.95], [0.18, 1.95], [0.22, 1.92], [0.22, 1.70], [0.12, 1.66], [0.26, 1.14], [0.30, 1.12], [0.50, 1.02], [0.50, 0.94], [0.34, 0.88], [0.34, 0.06], [0.36, 0]];
// The krypto machine: taller, with a slanted hood over a leaning marquee and a deeper control panel.
// Points 5-6 (the screen) must stay the same as PROFILE so the game screen and camera line up on both machines.
const PROFILE_K = [[-0.50, 0], [-0.50, 2.08], [0.02, 2.08], [0.30, 1.93], [0.26, 1.70], [0.12, 1.66], [0.26, 1.14], [0.30, 1.12], [0.53, 1.01], [0.53, 0.93], [0.34, 0.87], [0.34, 0.06], [0.38, 0]];
function quadBetween(a, b, x0, x1, mat) {   // a,b = [z,y]
  const g = new THREE.BufferGeometry();
  const p = new Float32Array([x0, a[1], a[0], x1, a[1], a[0], x0, b[1], b[0], x1, b[1], b[0]]);
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
  g.setIndex([0, 2, 1, 1, 2, 3]); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
function makeCabinet(o) {
  const grp = new THREE.Group(), w = o.w || 0.72, hw = w / 2, hue = o.hue || 300, PR = o.profile || PROFILE, K = o.kind === 'krypto';
  const SCR_TOP = PR[5], SCR_BOT = PR[6];
  const shape = new THREE.Shape(PR.map(([z, y]) => new THREE.Vector2(-z, y)));
  const sg = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false });
  sg.rotateY(Math.PI / 2);
  const side = std({ map: K ? sideArtK(o.seed || 1, PR[1][1]) : sideArt(hue, o.seed || 1, o.seed || 0), roughness: 0.6 });
  const tmold = std({ color: K ? new THREE.Color(0x24564f) : new THREE.Color().setHSL(hue / 360, 0.9, 0.45), emissive: K ? new THREE.Color(0x1d5c55) : new THREE.Color().setHSL(hue / 360, 0.9, 0.3), emissiveIntensity: K ? 0.25 : 0.55, roughness: 0.4 });
  for (const sx of [-hw - 0.03, hw]) { const m = new THREE.Mesh(sg, [side, tmold]); m.position.x = sx; m.castShadow = m.receiveShadow = true; grp.add(m); }
  const dark = std({ color: K ? 0x0b1c1c : 0x120c1e, roughness: 0.7 }), x0 = -hw, x1 = hw;
  // marquee
  const mc = o.marquee || marqueeCanvas(o.title || 'ARCADE', hue), mt = o.marqueeTex || tex(mc, { clamp: true, nomip: true });
  const marq = std({ map: mt, emissiveMap: mt, emissive: 0xffffff, emissiveIntensity: o.player ? (K ? 1.6 : 2.6) : 1.8, roughness: 0.4 });
  marq.userData.nightMul = o.player ? 0.2 : 0.3;
  const segs = [];
  for (let i = 2; i < PR.length - 1; i++) {
    let mat = dark;
    if (i === 3) mat = marq;
    else if (i === 2 && K) mat = tmold;   // the glowing hood
    else if (i === 5) mat = std({ map: tex(K ? bezelCanvasK() : bezelCanvas(hue), { clamp: true }), roughness: 0.35 });
    else if (i === 7) mat = std({ map: tex(K ? panelCanvasK() : panelCanvas(hue), { clamp: true }), roughness: 0.5 });
    else if (i === 8) mat = tmold;
    else if (i === 10) { const cd = K ? coinDoorK() : coinDoor(hue); mat = std({ map: cd.map, emissiveMap: cd.emissive, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.6 }); }
    segs.push(grp.add(quadBetween(PR[i], PR[i + 1], x0, x1, mat)));
  }
  grp.add(quadBetween(PR[1], PR[2], x0, x1, dark));
  grp.add(quadBetween(PR[0], PR[1], x1, x0, dark));
  // screen (slightly recessed into the bezel)
  const [za, ya] = SCR_TOP, [zb, yb] = SCR_BOT, len = Math.hypot(zb - za, yb - ya);
  const n = V3(0, (zb - za) / len, -(yb - ya) / len);   // outward normal (+z,+y)
  const mid = V3(0, (ya + yb) / 2, (za + zb) / 2);
  const sw = w - 0.1, sh = o.player ? 0.62 / 1.45 : len - 0.1;
  const scrMat = o.player ? std({ color: 0x05070d, roughness: 0.75, metalness: 0, emissive: 0x0a1630, emissiveIntensity: 1, envMapIntensity: 0.2 }) : std({ map: o.screen.t, emissiveMap: o.screen.t, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.2 });
  scrMat.userData.nightMul = o.player ? 1 : 0.85;   // night: the other machines' screens keep glowing (noise, sigils)
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(o.player ? 0.62 : sw, sh), scrMat);
  scr.position.copy(mid).addScaledVector(n, 0.004);
  scr.lookAt(scr.position.clone().add(n));
  grp.add(scr);
  // control panel hardware
  const pa = PR[7], pb = PR[8], pl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  const pdir = V3(0, (pb[1] - pa[1]) / pl, (pb[0] - pa[0]) / pl), pn = V3(0, (pb[0] - pa[0]) / pl, -(pb[1] - pa[1]) / pl);
  const pAt = (s, x) => V3(x, pa[1], pa[0]).addScaledVector(pdir, s);
  const buttons = [];
  const BC = [0xff4d5e, 0x3fa7ff, 0xffd23f, 0x3dff8b];   // same colours as the A-D answer keys on both machines
  const bx = o.player ? [-0.03, 0.07, 0.17, 0.27] : [0.0, 0.08, 0.16];
  bx.forEach((x, i) => {
    const col = o.player ? BC[i] : BC[(i + (o.seed || 0)) % 4];
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.022, 12), std({ color: col, roughness: 0.35, emissive: col, emissiveIntensity: 0.25 }));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.006, 12), std({ color: 0x0a0812, roughness: 0.6 }));
    const p = pAt(pl * 0.5, x * w / 0.72);
    b.position.copy(p).addScaledVector(pn, 0.01); ring.position.copy(p);
    b.quaternion.setFromUnitVectors(V3(0, 1, 0), pn); ring.quaternion.copy(b.quaternion);
    b.castShadow = true; grp.add(b); grp.add(ring);
    buttons.push({ mesh: b, base: b.position.clone(), n: pn.clone() });
  });
  const jx = (o.player ? -0.2 : -0.16) * w / 0.72, jp = pAt(pl * 0.5, jx);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.09, 6), std({ color: 0xb0b0c0, metalness: 0.6, roughness: 0.3 }));
  const ball = K ? new THREE.Mesh(new THREE.OctahedronGeometry(0.033, 0), std({ color: 0x6f9e95, roughness: 0.3, emissive: 0x1d5c55, emissiveIntensity: 0.25 }))   // a "gem" knob on the krypto stick
    : new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), std({ color: 0xd0202f, roughness: 0.3 }));
  const joy = new THREE.Group(); joy.position.copy(jp); joy.quaternion.setFromUnitVectors(V3(0, 1, 0), pn);
  stick.position.y = 0.045; ball.position.y = 0.095; joy.add(stick); joy.add(ball); stick.castShadow = ball.castShadow = true; grp.add(joy);
  const extra = { wheels: [] };
  if (K) {
    // padlock on the roof
    const gold = std({ color: 0xc9a45a, metalness: 0.75, roughness: 0.35, emissive: 0x3a2a08, emissiveIntensity: 0.3 });
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 8, 18, Math.PI), std({ color: 0xc8d8d0, metalness: 0.85, roughness: 0.25 }));
    const lockY = PR[1][1], lockZ = -0.12;
    shackle.position.set(0, lockY + 0.21, lockZ); grp.add(shackle);
    const legs = [-0.085, 0.085].map(lx => { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 8), shackle.material); l.position.set(lx, lockY + 0.19, lockZ); grp.add(l); return l; });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.17, 0.1), gold); body.position.set(0, lockY + 0.03 + 0.055, lockZ); body.castShadow = true; grp.add(body);
    const kh = cv(16, 16); kh.x.fillStyle = '#c9a45a'; kh.x.fillRect(0, 0, 16, 16); kh.x.fillStyle = '#0a1a10'; kh.x.fillRect(6, 3, 4, 4); kh.x.fillRect(7, 6, 2, 7);
    const khT = tex(kh, { clamp: true, nomip: true });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.17), std({ map: khT, metalness: 0.7, roughness: 0.35, emissive: 0x3a2a08, emissiveIntensity: 0.3 }));
    face.position.set(0, body.position.y, lockZ + 0.051); grp.add(face);
    extra.lock = { body, shackle, legs };
    // cipher wheels on both sides of the marquee
    const ringT = tex(cipherWheelCanvas(false), { clamp: true, nomip: true }), innerT = tex(cipherWheelCanvas(true), { clamp: true, nomip: true });
    const wy = (PR[3][1] + PR[4][1]) / 2, wz = (PR[3][0] + PR[4][0]) / 2 - 0.16;
    for (const sx of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(sx * (hw + 0.034), wy, wz); g.rotation.y = sx * Math.PI / 2; grp.add(g);
      const ring = new THREE.Mesh(new THREE.CircleGeometry(0.15, 28), std({ map: ringT, emissiveMap: ringT, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.5, transparent: true, alphaTest: 0.5 }));
      const inner = new THREE.Mesh(new THREE.CircleGeometry(0.108, 28), std({ map: innerT, emissiveMap: innerT, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.5, transparent: true, alphaTest: 0.5 }));
      inner.position.z = 0.004; g.add(ring); g.add(inner);
      extra.wheels.push(inner);
    }
    // green glow from the marquee onto the floor and the player
    const glow = new THREE.PointLight(0x5f9f95, 0.25, 2.2, 2); glow.position.set(0, wy, PR[3][0] + 0.35); grp.add(glow); extra.glow = glow;
  }
  grp.userData = Object.assign({ buttons, joy, scr, n, mid, marq, sh, len, marqC: mc, marqT: mt, title: o.title, hue }, extra);
  return grp;
}

// ============================================================
//  HALL
// ============================================================
const L = {};          // named lights / objects
const SPOTS = { play: [], hang: [], gather: [] };
const AUD = { srcs: [], speakers: [] };   // where sounds come from in the hall (read by audio.js via W.audioScene)
const OBST = [];
const ANIM = [];       // per-frame callbacks

function buildHall() {
  const s = new THREE.Scene();
  s.fog = new THREE.FogExp2(0x140b26, 0.045);
  s.background = new THREE.Color(0x07040e);
  // ---- floor
  const floor = new THREE.Mesh(planeUV(12, 12.5, 1), std({ map: T.tile.map, normalMap: T.tile.normal, roughness: 0.22, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -3.75); floor.receiveShadow = true; s.add(floor);
  const carpet = new THREE.Mesh(planeUV(10, 11.3, 2), std({ map: T.carpet.map, normalMap: T.carpet.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95 }));
  carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, 0.003, -3.45); carpet.receiveShadow = true; s.add(carpet);
  // ---- walls: wood wainscot below, brick above, neon strips
  const wall = (w, x, z, ry) => {
    const up = new THREE.Mesh(planeUV(w, 2.6, 2), std({ map: T.brick.map, normalMap: T.brick.normal, roughness: 0.9 }));
    up.position.set(x, 2.3, z); up.rotation.y = ry; up.receiveShadow = true; s.add(up);
    const lo = new THREE.Mesh(planeUV(w, 1.0, 1), std({ map: T.wood.map, normalMap: T.wood.normal, roughness: 0.6 }));
    lo.position.set(x, 0.5, z); lo.rotation.y = ry; lo.receiveShadow = true; s.add(lo);
    const nx = Math.sin(ry) * 0.03, nz = Math.cos(ry) * 0.03;
    const rail = box(w, 0.06, 0.05, std({ color: 0x2a1a14, roughness: 0.5 })); rail.position.set(x + nx, 1.0, z + nz); rail.rotation.y = ry; s.add(rail);
    const n1 = box(w, 0.025, 0.02, glowMat(null, 3.2, 0x2de2e6)); n1.material.transparent = false; n1.position.set(x + nx * 1.8, 1.05, z + nz * 1.8); n1.rotation.y = ry; s.add(n1);
    const n2 = box(w, 0.035, 0.02, glowMat(null, 3.5, 0xff3caa)); n2.material.transparent = false; n2.position.set(x + nx * 1.5, 3.32, z + nz * 1.5); n2.rotation.y = ry; s.add(n2);
    return { n1, n2 };
  };
  const wb = wall(12, 0, -10, 0), wl = wall(12.5, -6, -3.75, Math.PI / 2), wr = wall(12.5, 6, -3.75, -Math.PI / 2); wall(12, 0, 2.5, Math.PI);
  L.neonStrips = [wb, wl, wr];
  // ---- ceiling, beams, fixtures
  const ceil = new THREE.Mesh(planeUV(12, 12.5, 1), std({ map: T.ceil, roughness: 1 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3.6, -3.75); s.add(ceil);
  for (let i = -2; i <= 2; i++) { const b = box(0.25, 0.3, 12.5, std({ color: 0x1a1424, roughness: 0.8 })); b.position.set(i * 2.6, 3.45, -3.75); s.add(b); }
  // hanging neon tubes
  const tube = (x, z, len, col) => {
    const t = box(0.05, 0.05, len, glowMat(null, 4, col)); t.material.transparent = false; t.position.set(x, 3.0, z); s.add(t);
    for (const dz of [-len / 2 + 0.3, len / 2 - 0.3]) { const w2 = box(0.008, 0.45, 0.008, std({ color: 0x333 })); w2.position.set(x, 3.25, z + dz); s.add(w2); }
    return t;
  };
  L.tubeM = tube(-2.6, -4.5, 5, 0xff3caa); L.tubeC = tube(2.6, -4.5, 5, 0x2de2e6);
  // ceiling fan
  {
    const f = new THREE.Group(); f.position.set(-1.2, 3.25, -5.5);
    const rod = box(0.03, 0.35, 0.03, std({ color: 0x2a2a33 })); rod.position.y = 0.17; f.add(rod);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.1, 10), std({ color: 0x3a2a22, roughness: 0.5 })); f.add(hub);
    const blades = new THREE.Group(); for (let i = 0; i < 4; i++) { const bl = box(0.6, 0.012, 0.12, std({ color: 0x4a3426, roughness: 0.6 })); bl.position.x = 0.36; const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2; p.add(bl); blades.add(p); bl.castShadow = true; }
    f.add(blades); s.add(f); ANIM.push((t) => { blades.rotation.y = t * 3.2; });
  }
  // ---- exit door + sign (back wall, left)
  {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.1), std({ map: T.door, roughness: 0.5, metalness: 0.3 }));
    d.position.set(-4.4, 1.05, -9.97); s.add(d); d.receiveShadow = true;
    const fr = box(1.7, 0.1, 0.08, std({ color: 0x15151c })); fr.position.set(-4.4, 2.15, -9.95); s.add(fr);
    const c = cv(48, 16); c.x.fillStyle = '#0b3a1f'; c.x.fillRect(0, 0, 48, 16); c.x.fillStyle = '#1fbf62'; c.x.fillRect(1, 1, 46, 14); SPR().pxText(c.x, 'UTGÅNG', 12, 6, '#eafff2');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.2), glowMat(tex(c, { clamp: true, nomip: true }), 2.6)); sign.material.transparent = false;
    sign.position.set(-4.4, 2.45, -9.94); s.add(sign);
    L.exit = new THREE.PointLight(0x3dff8b, 1.6, 4, 2); L.exit.position.set(-4.4, 2.3, -9.6); s.add(L.exit);
  }
  // ---- neon signs
  const neonSign = (text, sc, col, glow, x, y, z, ry, heart) => {
    const P = SPR(), w = P.pxW(text, sc) + 8, c = cv(w + (heart ? 12 : 0), 5 * sc + 8);
    P.pxText(c.x, text, 4, 4, col, sc);
    if (heart) { const H = ['01010', '11111', '11111', '01110', '00100']; c.x.fillStyle = glow; for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (H[r][q] === '1') c.x.fillRect(w + 1 + q * 2, 4 + r * 2, 2, 2); }
    const t = tex(c, { clamp: true, nomip: true }), m = glowMat(t, 3.2);
    const k = 0.012, mesh = new THREE.Mesh(new THREE.PlaneGeometry(c.w * k * sc / 3, c.h * k * sc / 3), m);
    mesh.position.set(x, y, z); mesh.rotation.y = ry; s.add(mesh);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(c.w * k * sc / 3 + 0.1, c.h * k * sc / 3 + 0.1), std({ color: 0x0a0612, roughness: 0.4 }));
    back.position.set(x - Math.sin(ry) * 0.01, y, z - Math.cos(ry) * 0.01); back.rotation.y = ry; s.add(back);
    return mesh;
  };
  L.signArcade = neonSign('ARCADE', 6, '#ffd0ee', '#ff3caa', 2.6, 2.75, -9.95, 0);
  L.signHi = neonSign('HI-SCORE', 4, '#d6ffff', '#ff6bbf', -5.95, 2.6, -6.4, Math.PI / 2, true);
  L.signPrize = neonSign('PRISER', 4, '#fff3b0', '#ffb347', -5.95, 2.55, -3.1, Math.PI / 2);
  L.signOpen = neonSign('ÖPPET 24H', 3, '#c6ffdd', '#3dff8b', 5.95, 2.6, -2.2, -Math.PI / 2);
  // ---- posters
  const poster = (title, sub, hue, x, y, z, ry) => {
    const P = SPR(), c = cv(48, 68), xx = c.x;
    const g = xx.createLinearGradient(0, 0, 0, 68); g.addColorStop(0, `hsl(${hue},70%,30%)`); g.addColorStop(1, `hsl(${hue + 50},70%,10%)`); xx.fillStyle = g; xx.fillRect(0, 0, 48, 68);
    for (let i = 0; i < 12; i++) { xx.fillStyle = `hsla(${hue + 180},90%,60%,.5)`; xx.fillRect((i * 13) % 44 + 2, 20 + (i * 7) % 30, 2, 2); }
    xx.fillStyle = `hsl(${hue + 180},90%,60%)`; xx.beginPath(); xx.arc(24, 38, 11, 0, 7); xx.fill(); xx.fillStyle = `hsl(${hue},70%,15%)`; xx.fillRect(14, 40, 20, 9);
    title.split(' ').forEach((wd, i) => P.pxText(xx, wd, (48 - P.pxW(wd)) >> 1, 4 + i * 7, '#fff8e0'));
    P.pxText(xx, sub, (48 - P.pxW(sub)) >> 1, 58, `hsl(${hue + 180},90%,70%)`);
    xx.strokeStyle = '#0a0612'; xx.strokeRect(0.5, 0.5, 47, 67);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.88), std({ map: tex(c, { clamp: true }), roughness: 0.55 }));
    m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; s.add(m);
  };
  poster('PAKET STORM', 'NU!', 280, -5.97, 1.75, -8.3, Math.PI / 2);
  poster('ZERO TRUST', 'ARENA', 190, -5.97, 1.75, -0.9, Math.PI / 2);
  poster('SYN FLOOD', '2 SPELARE', 20, 5.97, 1.7, -0.6, -Math.PI / 2);
  poster('ROOT QUEST', 'NYHET', 120, -1.6, 1.8, -9.97, 0);
  // ---- background cabinets
  const titles = ['PAKET STORM', 'FIREWALL II', 'BIT RACER', 'ZERO TRUST', 'PHISH TANK', 'ROOT QUEST', 'SYN FLOOD', 'PORT RUSH', 'LAN PARTY', 'STACK BLOX', 'DMZ RUN', 'PING PONG'];
  let k = 0;
  const cab = (x, z, ry, view) => {
    const c = makeCabinet({ title: titles[k % titles.length], hue: (k * 47 + 200) % 360, seed: k + 2, screen: SCREENS[k % SCREENS.length], w: 0.7 });
    c.position.set(x, 0, z); c.rotation.y = ry; c.scale.setScalar(0.98); s.add(c); (L.bgCabs = L.bgCabs || []).push(c);
    const fwd = V3(Math.sin(ry), 0, Math.cos(ry));
    SPOTS.play.push({ x: x + fwd.x * 0.85, z: z + fwd.z * 0.85, view, flip: false, cab: c, busy: null });
    AUD.srcs.push({ kind: 'cab', seed: k, x: x + fwd.x * 0.3, y: 1.15, z: z + fwd.z * 0.3, dx: fwd.x, dz: fwd.z, spot: SPOTS.play[SPOTS.play.length - 1] });
    const h = 0.45, hx = Math.abs(fwd.x) > 0.5 ? 0.55 : 0.4, hz = Math.abs(fwd.x) > 0.5 ? 0.4 : 0.55;
    OBST.push([x - hx, z - hz, x + hx, z + hz]);
    k++; return c;
  };
  for (const x of [-2.7, -1.8, -0.9, 0.3, 1.2, 3.6, 4.5]) cab(x, -9.45, 0, 'back');
  for (const z of [-8.0, -7.1, -5.0, -4.1]) cab(5.45, z, -Math.PI / 2, 'side');
  // ---- pinball island
  const pinball = (x, z, hue) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); s.add(g);
    const legM = std({ color: 0x9a9aa8, metalness: 0.7, roughness: 0.3 });
    for (const [lx, lz] of [[-0.28, -0.55], [0.28, -0.55], [-0.28, 0.55], [0.28, 0.55]]) { const l = box(0.05, lz < 0 ? 0.95 : 0.8, 0.05, legM); l.position.set(lx, (lz < 0 ? 0.95 : 0.8) / 2, lz); g.add(l); l.castShadow = true; }
    const pf = cv(32, 64), x2 = pf.x; x2.fillStyle = `hsl(${hue},60%,18%)`; x2.fillRect(0, 0, 32, 64);
    for (let i = 0; i < 6; i++) { x2.fillStyle = `hsl(${hue + i * 50},90%,60%)`; x2.beginPath(); x2.arc(6 + (i * 11) % 22, 10 + i * 8, 2.5, 0, 7); x2.fill(); }
    x2.fillStyle = '#fff'; x2.fillRect(8, 56, 7, 2); x2.fillRect(18, 56, 7, 2);
    const pt = tex(pf, { clamp: true, nomip: true });
    const table = box(0.66, 0.16, 1.25, [std({ color: `hsl(${hue},50%,25%)` }), std({ color: `hsl(${hue},50%,25%)` }), std({ map: pt, emissiveMap: pt, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.15 }), std({ color: 0x111 }), std({ color: `hsl(${hue},50%,25%)` }), std({ color: `hsl(${hue},50%,25%)` })]);
    table.position.set(0, 0.95, 0); table.rotation.x = 0.1; g.add(table); table.castShadow = table.receiveShadow = true;
    const bb = box(0.66, 0.6, 0.15, std({ color: `hsl(${hue},50%,20%)` })); bb.position.set(0, 1.45, -0.62); g.add(bb); bb.castShadow = true;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.48), std({ map: SCREENS[4].t, emissiveMap: SCREENS[(hue >> 4) % 4].t, emissive: 0xffffff, emissiveIntensity: 1.4 }));
    art.material.userData.nightMul = 0.7;
    art.position.set(0, 1.47, -0.54); g.add(art);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), std({ color: 0xffffff, metalness: 1, roughness: 0.1, emissive: 0x666666 }));
    g.add(ball); ANIM.push(t => { const u = t * 0.9 + hue; ball.position.set(Math.sin(u * 2.1) * 0.22, 1.05 + Math.cos(u * 1.3) * 0.04, Math.cos(u * 1.3) * 0.45); });
    SPOTS.play.push({ x, z: z + 0.95, view: 'back', flip: false, busy: null });
    AUD.srcs.push({ kind: 'pin', seed: hue, x, y: 1.0, z, dx: 0, dz: 1, spot: SPOTS.play[SPOTS.play.length - 1] });
    OBST.push([x - 0.4, z - 0.75, x + 0.4, z + 0.7]);
  };
  pinball(0.9, -5.6, 280); pinball(2.0, -5.6, 30); pinball(-2.9, -5.6, 160);
  // ---- prize counter (left wall)
  {
    const g = new THREE.Group(); g.position.set(-5.35, 0, -3.1); s.add(g);
    const ctr = box(0.8, 1.0, 2.8, std({ color: 0x2a1530, roughness: 0.5 })); ctr.position.y = 0.5; g.add(ctr); ctr.castShadow = ctr.receiveShadow = true;
    const top = box(0.85, 0.04, 2.85, std({ color: 0x5a3a22, roughness: 0.35 })); top.position.y = 1.02; g.add(top);
    const glass = box(0.6, 0.45, 2.6, new THREE.MeshStandardMaterial({ color: 0x88ccff, transparent: true, opacity: 0.15, roughness: 0.05, metalness: 0.2 })); glass.position.set(0.05, 1.26, 0); g.add(glass);
    const shelf = box(0.3, 1.6, 2.8, std({ color: 0x1c1024 })); shelf.position.set(-0.5, 1.6, 0); g.add(shelf);
    const r = rng(12), cols = [0xff6bbf, 0x2de2e6, 0xffd23f, 0x3dff8b, 0xc86bff, 0xff8a52];
    for (let i = 0; i < 26; i++) {
      const pl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07 + r() * 0.05, 0), std({ color: cols[i % 6], roughness: 0.9, flatShading: true }));
      const row = i % 3; pl.position.set(-0.42 + r() * 0.08, 1.05 + row * 0.5 + 0.08, -1.25 + (i / 26) * 2.5); g.add(pl); pl.castShadow = true;
      ANIM.push(t => { pl.rotation.y = Math.sin(t * 0.5 + i) * 0.3; });
    }
    for (let i = 0; i < 3; i++) { const sb = box(0.32, 0.03, 2.8, std({ color: 0x3a2a22 })); sb.position.set(-0.42, 1.05 + i * 0.5, 0); g.add(sb); }
    L.prize = new THREE.PointLight(0xffb060, 5, 5, 2); L.prize.position.set(-4.9, 2.1, -3.1); s.add(L.prize);
    OBST.push([-6, -4.6, -4.8, -1.6]);
  }
  // ---- jukebox
  {
    const g = new THREE.Group(); g.position.set(-5.55, 0, -7.6); g.rotation.y = Math.PI / 2; s.add(g);
    const body = box(0.9, 1.25, 0.6, std({ color: 0x5a2a1a, roughness: 0.4 })); body.position.y = 0.62; g.add(body); body.castShadow = true;
    const archC = cv(32, 32), a = archC.x;
    const archT = tex(archC, { clamp: true, nomip: true });
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.6, 16, 1, false, -Math.PI / 2, Math.PI), std({ map: archT, emissiveMap: archT, emissive: 0xffffff, emissiveIntensity: 2.2 }));
    arch.rotation.z = Math.PI / 2; arch.rotation.y = Math.PI / 2; arch.position.y = 1.25; g.add(arch);
    const grill = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5), std({ map: T.grill })); grill.position.set(0, 0.45, 0.31); g.add(grill);
    L.juke = new THREE.PointLight(0xff8a52, 3, 4, 2); L.juke.position.set(-5.0, 1.4, -7.6); s.add(L.juke);
    let jkCalm = false;
    ANIM.push(t => {
      if (W.calm) { if (jkCalm) return; jkCalm = true; t = 0; } else jkCalm = false;
      for (let y = 0; y < 32; y++) { a.fillStyle = `hsl(${(y * 12 + t * 120) % 360},90%,${55 + (y % 3) * 6}%)`; a.fillRect(0, y, 32, 1); }
      a.fillStyle = 'rgba(0,0,0,.5)'; for (let x = 3; x < 32; x += 6) a.fillRect(x, 0, 2, 32);
      archT.needsUpdate = true; L.juke.color.setHSL(W.calm ? 0.06 : (t * 0.33) % 1, 0.8, 0.6);
    });
    OBST.push([-6, -8.2, -5, -7.0]);
  }
  // ---- speakers (pulse with the music)
  L.speakers = [];
  const speaker = (x, y, z, ry) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; s.add(g);
    const b = box(0.42, 0.62, 0.32, std({ color: 0x141218, roughness: 0.6 })); g.add(b); b.castShadow = true;
    const cone = new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), std({ map: T.cone, roughness: 0.8 })); cone.position.set(0, -0.08, 0.162); g.add(cone);
    const tw = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12), std({ map: T.cone, roughness: 0.5 })); tw.position.set(0, 0.18, 0.162); g.add(tw);
    const led = box(0.02, 0.02, 0.01, glowMat(null, 3, 0x3dff8b)); led.material.transparent = false; led.position.set(0.15, 0.26, 0.165); g.add(led);
    g.rotation.x = 0.15; L.speakers.push({ cone, tw });
    AUD.speakers.push({ x: x + Math.sin(ry) * 0.17, y, z: z + Math.cos(ry) * 0.17, dx: Math.sin(ry), dy: -0.15, dz: Math.cos(ry) });
  };
  speaker(-3.2, 2.9, -9.8, 0); speaker(5.15, 2.9, -9.8, 0); speaker(-5.8, 2.9, -1.0, Math.PI / 2); speaker(5.8, 2.9, -6.0, -Math.PI / 2);
  // ---- plants + trash bin (foreground and corners)
  const plant = (x, z, sc) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(sc); s.add(g);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.4, 10), std({ color: 0x8a4a2a, roughness: 0.7 })); pot.position.y = 0.2; g.add(pot); pot.castShadow = true;
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.1), std({ map: T.leaf, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }));
      l.position.y = 0.4 + 0.55; l.rotation.y = i * Math.PI / 4; l.castShadow = true;
      l.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: T.leaf, alphaTest: 0.5 });
      g.add(l); ANIM.push(t => { l.rotation.z = Math.sin(t * 0.9 + i + x) * 0.03; });
    }
  };
  plant(1.75, 0.55, 1.05); plant(-5.4, -9.3, 1.1); plant(5.4, -9.3, 1.0); plant(-5.4, 0.9, 1.0);
  {
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.62, 12, 1, true), std({ map: T.metal, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide }));
    bin.position.set(-1.3, 0.31, 0.75); s.add(bin); bin.castShadow = true;
    OBST.push([-1.6, 0.45, -1.0, 1.05]);
  }
  // ---- the player's cabinet
  {
    // one player cabinet per course; W.setCourse() shows the right one (same place, same screen)
    const mc = cv(256, 58), mt = tex(mc, { clamp: true, nomip: true });
    const c = makeCabinet({ player: true, title: 'NÄTVERKSSÄKERHET', hue: 320, seed: 7, marquee: mc, marqueeTex: mt, w: 0.78 });
    c.userData.marqC = mc; c.userData.marqT = mt; c.userData.kind = 'natverk';
    const kc = cv(256, 72), kt = tex(kc, { clamp: true, nomip: true });
    const ck = makeCabinet({ player: true, kind: 'krypto', profile: PROFILE_K, title: 'KRYPTO ARCADE', hue: 172, seed: 11, marquee: kc, marqueeTex: kt, w: 0.78 });
    ck.userData.marqC = kc; ck.userData.marqT = kt; ck.userData.kind = 'krypto'; ck.visible = false;
    s.add(c); s.add(ck); L.cabs = { natverk: c, krypto: ck }; L.cab = c;
    L.scrLight = new THREE.PointLight(0x6fa8ff, 1.4, 3.5, 2);
    L.scrLight.position.copy(c.userData.mid).addScaledVector(c.userData.n, 0.55).add(V3(0, -0.25, 0)); s.add(L.scrLight);
    OBST.push([-0.55, -0.7, 0.6, 1.2]);
    const nb = makeCabinet({ title: 'ROOT QUEST', hue: 150, seed: 31, screen: SCREENS[2], w: 0.7 });
    nb.position.set(1.3, 0, -2.45); nb.rotation.y = -0.28; s.add(nb); L.bgCabs.push(nb);
    AUD.srcs.push({ kind: 'cab', seed: 31, x: 1.3 - Math.sin(0.28) * 0.3, y: 1.15, z: -2.45 + Math.cos(0.28) * 0.3, dx: -Math.sin(0.28), dz: Math.cos(0.28), spot: null });
    OBST.push([0.85, -3.1, 2.5, -1.7]);
  }
  // ---- lights
  s.add(new THREE.HemisphereLight(0x5a4a9a, 0x140a1e, 0.55));
  s.add(new THREE.AmbientLight(0x2a1e48, 0.35));
  const pl = (col, i, x, y, z, d) => { const l = new THREE.PointLight(col, i, d || 9, 2); l.position.set(x, y, z); s.add(l); return l; };
  L.neonL = pl(0xff3caa, 9, -2.6, 2.8, -4.5); L.neonR = pl(0x2de2e6, 9, 2.6, 2.8, -4.5);
  L.back1 = pl(0x7a6aff, 3.5, -1.2, 1.5, -8.6, 4); L.back2 = pl(0xff6b9a, 3, 4.0, 1.5, -8.6, 4);
  L.right1 = pl(0x4ad8ff, 3, 4.8, 1.5, -6.0, 4); L.pin = pl(0xffb060, 2.5, 1.4, 1.8, -4.9, 4);
  L.arcSign = pl(0xff3caa, 3, 2.6, 2.5, -9.4, 5); L.hiSign = pl(0x2de2e6, 2, -5.4, 2.5, -6.4, 4);
  const spot = (col, i, x, y, z, tx, ty, tz, ang, shadow) => {
    const l = new THREE.SpotLight(col, i, 9, ang, 0.55, 2); l.position.set(x, y, z); l.target.position.set(tx, ty, tz); s.add(l); s.add(l.target);
    if (shadow) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.02; l.shadow.camera.near = 0.5; l.shadow.camera.far = 8; }
    // visible light shaft
    const h = y - 0.0, r = Math.tan(ang) * h * 0.85;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 24, 1, true), shaftMat(col));
    cone.position.set(x, y - h / 2, z); const dir = V3(tx - x, ty - y, tz - z).normalize(); cone.quaternion.setFromUnitVectors(V3(0, -1, 0), dir);
    cone.position.copy(V3(x, y, z).addScaledVector(dir, h / 2)); s.add(cone);
    const fx = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.16, 10), std({ color: 0x1a1a22, metalness: 0.5, roughness: 0.4 })); fx.position.set(x, y + 0.05, z); s.add(fx);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 10), glowMat(null, 4, col)); lens.material.transparent = false; lens.rotation.x = Math.PI / 2; lens.position.set(x, y - 0.035, z); s.add(lens);
    return l;
  };
  L.spotPlayer = spot(0xffd9a8, 22, 0.75, 3.5, 0.6, 0.45, 0.6, -0.2, 0.5, true);
  L.spotDoor = spot(0xa8c8ff, 18, -1.9, 3.5, -2.8, -1.9, 0, -3.5, 0.42, true);
  L.spotMid = spot(0xffb8e8, 14, 1.4, 3.5, -5.0, 1.4, 0, -5.4, 0.45, true);
  // ---- hang-out and gather spots for the crowd
  SPOTS.hang.push({ x: -3.6, z: -7.0 }, { x: -1.0, z: -7.4 }, { x: 3.2, z: -6.6 }, { x: -3.8, z: -3.4 }, { x: 3.4, z: -2.6 }, { x: -0.4, z: -3.6 }, { x: 2.6, z: -3.9 }, { x: -2.6, z: -6.2 }, { x: 0.2, z: -6.9 }, { x: 4.2, z: -5.0 }, { x: -4.3, z: -5.3 });
  SPOTS.gather.push({ x: -1.55, z: -1.75 }, { x: 2.75, z: -2.6 }, { x: -2.05, z: -2.5 }, { x: 2.55, z: -1.55 }, { x: -1.7, z: -3.2 }, { x: 3.2, z: -3.4 }, { x: -2.6, z: -1.7 }, { x: -2.95, z: -2.8 },
    { x: 3.55, z: -2.0 }, { x: 2.2, z: -3.6 }, { x: -3.5, z: -2.15 }, { x: -2.4, z: -3.75 }, { x: 3.9, z: -3.1 }, { x: -3.6, z: -3.4 });
  OBST.push([-2.75, -4.1, -1.95, -3.3]);   // doorman's spot
  return s;
}
function shaftMat(col) {
  return new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(col) }, uI: { value: 0.16 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uI; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float e=abs(dot(vN,vV)); float a=pow(e,2.0)*pow(vUv.y,1.4)*uI; gl_FragColor=vec4(uCol*a,1.); }`
  });
}

// ============================================================
//  CHARACTERS IN THE WORLD
// ============================================================
function spriteMesh(canvasObj, wM, hM, footPad) {
  const t = tex(canvasObj, { clamp: true });
  t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  const mat = std({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.14 });
  const g = new THREE.PlaneGeometry(wM, hM); g.translate(0, hM / 2 - (footPad || 0), 0);
  mat.userData.nightMul = 1.6;   // night: faces stay faintly visible in the dark
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = false;
  m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t, alphaTest: 0.5 });
  m.userData.tex = t; m.userData.sc = canvasObj; return m;
}
const C = { npcs: [], labels: [] };
const live = () => C.npcs.filter(n => !n.custom || n.active);
W.setCameos = (o) => {
  for (const n of C.npcs) if (n.custom) {
    const on = !!o[n.custom];
    if (on && !n.active) { const h = SPOTS.hang[(n.id * 3) % SPOTS.hang.length]; n.x = h.x + 0.3; n.z = h.z + 0.2; n.state = 'idle'; n.timer = 0.5; const ns = W.nightSpotFor(n); if (ns) { n.nightSpot = ns; n.x = ns.x; n.z = ns.z; arrive(n, 'stare'); } }
    if (!on && n.nightSpot) { n.nightSpot.busy = null; n.nightSpot = null; }
    if (!on) release(n);
    n.active = on; n.m.visible = on;
  }
};
function buildCharacters(s) {
  const P = SPR();
  // doorman
  C.dmS = P.mk(84, 160); C.dm = spriteMesh(C.dmS, 84 * 0.0142, 160 * 0.0142, 5 * 0.0142);
  C.dmBase = V3(-2.35, 0, -3.7); C.dm.position.copy(C.dmBase); s.add(C.dm);
  // Rickard (leans against the cabinet: the billboard pivots at his feet)
  C.rkS = P.mk(136, 252); C.rk = spriteMesh(C.rkS, 136 * 0.0074, 252 * 0.0074, 4 * 0.0074);
  C.rkPivot = new THREE.Group(); C.rkPivot.position.set(1.98, 0, -2.15); C.rkPivot.add(C.rk); C.rk.rotation.z = 0.1; s.add(C.rkPivot);
  // crowd
  const n = 11;
  for (let i = 0; i < n; i++) {
    const P0 = P.person(i * 7 + 3), cs = P.mk(48, 100), m = spriteMesh(cs, 48 * 0.0185 * P0.height, 100 * 0.0185 * P0.height, 3 * 0.0185 * P0.height);
    s.add(m);
    const npc = { id: i, P: P0, s: cs, m, x: 0, z: 0, path: [], state: 'idle', timer: 0, view: 'front', act: 'idle', flip: false, emote: null, emoteT: 0, spot: null, gathered: false, walkPh: 0, lastDraw: -1, speed: 0.9 + (i % 3) * 0.15, interest: 0, mood: 0 };
    const h = SPOTS.hang[i % SPOTS.hang.length]; npc.x = h.x + (i % 2) * 0.4; npc.z = h.z; m.position.set(npc.x, 0, npc.z);
    C.npcs.push(npc); routine(npc, true);
  }
  // rare cameos: hidden unless the round rolled them
  const cam = (kind, w, h, mpp, i) => {
    const cs = P.mk(w, h), m = spriteMesh(cs, w * mpp, h * mpp, (kind === 'volt' ? 1 : 4) * mpp); m.visible = false; s.add(m);
    const npc = { id: i, P: { height: kind === 'volt' ? 0.42 : 0.82 }, custom: kind, active: false, s: cs, m, x: 0, z: 0, path: [], state: 'idle', timer: 0, view: 'front', act: 'idle', flip: false, emote: null, emoteT: 0, spot: null, gathered: false, walkPh: 0, lastDraw: -1, speed: kind === 'volt' ? 1.25 : 0.95, jumpT: 6 + Math.random() * 8 };
    C.npcs.push(npc); return npc;
  };
  cam('volt', 40, 44, 0.0175, 7); cam('pelle', 48, 84, 0.0178, 8);
  // floating labels ("HAHA", "WOO!")
  for (let i = 0; i < 6; i++) { const ls = P.mk(64, 16), t = tex(ls, { clamp: true, nomip: true }), m = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.16), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, alphaTest: 0.1 })); m.visible = false; s.add(m); C.labels.push({ s: ls, t, m, t0: -9, npc: null }); }
}
function popLabel(npc, text, col) {
  if (N.on) return;
  const L0 = C.labels.reduce((a, b) => (a.t0 < b.t0 ? a : b));
  SPR().label(L0.s, text, col); L0.t.needsUpdate = true; L0.t0 = clock.t; L0.npc = npc; L0.m.visible = true;
}

// ---------- crowd navigation ----------
function segBlocked(ax, az, bx, bz, skip) {
  for (const o of OBST) {
    if (o === skip) continue;
    const [x0, z0, x1, z1] = o;
    if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
    for (let k = 0; k <= 20; k++) { const u = k / 20, x = ax + (bx - ax) * u, z = az + (bz - az) * u; if (x > x0 && x < x1 && z > z0 && z < z1) return o; }
  }
  return null;
}
function planPath(npc, tx, tz) {
  const b = segBlocked(npc.x, npc.z, tx, tz);
  if (!b) return [[tx, tz]];
  const e = 0.35, corners = [[b[0] - e, b[1] - e], [b[2] + e, b[1] - e], [b[0] - e, b[3] + e], [b[2] + e, b[3] + e]];
  let best = null, bd = 1e9;
  for (const c of corners) {
    if (segBlocked(npc.x, npc.z, c[0], c[1]) || segBlocked(c[0], c[1], tx, tz)) continue;
    const d = Math.hypot(c[0] - npc.x, c[1] - npc.z) + Math.hypot(tx - c[0], tz - c[1]);
    if (d < bd) { bd = d; best = c; }
  }
  if (best) return [best, [tx, tz]];
  // two-corner fallback
  for (const c1 of corners) for (const c2 of corners) { if (c1 === c2) continue; if (!segBlocked(npc.x, npc.z, c1[0], c1[1]) && !segBlocked(c1[0], c1[1], c2[0], c2[1]) && !segBlocked(c2[0], c2[1], tx, tz)) return [c1, c2, [tx, tz]]; }
  return [[tx, tz]];
}
function freeSpot(list, npc) { const f = list.filter(p => !p.busy || p.busy === npc); return f.length ? f[Math.random() * f.length | 0] : null; }
function release(npc) { if (npc.spot && npc.spot.busy === npc) npc.spot.busy = null; npc.spot = null; }
function goTo(npc, spot, then) {
  release(npc); npc.spot = spot; if (spot) spot.busy = npc;
  npc.path = planPath(npc, spot.x, spot.z); npc.state = 'walk'; npc.then = then;
}
function routine(npc, first) {
  npc.gathered = false; npc.reaction = null;
  const r = Math.random();
  const sp = r < 0.62 ? freeSpot(SPOTS.play, npc) : freeSpot(SPOTS.hang, npc);
  if (!sp) { npc.state = 'idle'; npc.timer = 2 + Math.random() * 3; return; }
  if (first) { npc.x = sp.x + (Math.random() - 0.5) * 0.2; npc.z = sp.z; npc.spot = sp; sp.busy = npc; arrive(npc, sp.view ? 'play' : 'hang'); return; }
  goTo(npc, sp, sp.view ? 'play' : 'hang');
}
function arrive(npc, what) {
  npc.path = [];
  if (what === 'play') { npc.state = 'play'; npc.timer = 9 + Math.random() * 18; }
  else if (what === 'hang') { npc.state = 'hang'; npc.timer = 4 + Math.random() * 7; }
  else if (what === 'stare') { npc.state = 'stare'; npc.timer = 1e9; npc.view = 'front'; npc.act = 'idle'; npc.emote = null; }
  else if (what === 'gather') { npc.state = 'watchP'; npc.timer = 1e9; npc.gathered = true; npc.react = { act: 'clap', until: clock.t + 1.6 }; if (Math.random() < 0.6) popLabel(npc, ['WOW!', 'KOLLA!', 'SNYGGT!'][npc.id % 3], '#ffd23f'); }
}
function emote(npc, e, dur) { npc.emote = e; npc.emoteT = clock.t + (dur || 2); }

// ---------- crowd reactions to how the player is doing ----------
let crowdMood = { lastLaugh: -9, lastCheer: -9 };
W.crowdEvent = (kind, info) => {
  const t = clock.t, npcs = live(), sfx = window.SFX;
  if (N.on) return;   // 03:00-04:00: nobody cheers or laughs
  if (kind === 'reset') { for (const n of npcs) { if (n.gathered || n.state === 'look' || n.state === 'laugh') routine(n); n.react = null; } return; }
  if (kind === 'right') {
    const st = info.streak;
    // people who were laughing lose interest
    for (const n of npcs) if (n.state === 'look' || n.state === 'laugh') { n.state = 'idle'; n.timer = 0.6 + Math.random(); emote(n, 'dots', 1.5); }
    if (st >= 3) {
      const want = Math.min(npcs.length, st === 3 ? 2 : st === 4 ? 3 : st < 7 ? 4 + (st - 5) : npcs.length);
      let have = npcs.filter(n => n.gathered).length;
      const cand = npcs.filter(n => !n.gathered).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
      for (const n of cand) {
        if (have >= want) break;
        const sp = freeSpot(SPOTS.gather, n); if (!sp) break;
        n.gathered = true; have++; emote(n, '!', 1.6); n.state = 'notice'; n.timer = 0.4 + Math.random() * 0.6; n.pending = sp;
      }
      for (const n of npcs) if (n.gathered && n.state === 'watchP') { n.react = { act: 'cheer', until: t + 1.4 }; emote(n, st >= 5 ? 'star' : 'heart', 1.6); }
      if (st >= 5 && st % 5 === 0) { const g = npcs.filter(n => n.state === 'watchP'); if (g.length) popLabel(g[Math.random() * g.length | 0], st >= 10 ? 'LEGEND!' : 'WOOO!', '#3dff8b'); }
      if (have && t - crowdMood.lastCheer > 1) { crowdMood.lastCheer = t; sfx && sfx.cheer && sfx.cheer(Math.min(1, have / 5)); }
    } else {
      for (const n of npcs) if (n.gathered && n.state === 'watchP') n.react = { act: 'clap', until: t + 1.2 };
    }
    return;
  }
  if (kind === 'wrong') {
    const run = info.wrongRun, broke = info.prevStreak >= 3, anger = info.lvl;
    const gathered = npcs.filter(n => n.gathered);
    for (const n of gathered) {
      if (n.state !== 'watchP' && n.state !== 'walk' && n.state !== 'notice') continue;
      const leave = run >= 2 || Math.random() < (broke ? 0.45 : 0.6);
      n.react = { act: 'sad', until: t + 1.3 }; emote(n, run >= 2 ? 'dots' : '?', 1.6);
      if (leave) { n.leaveAt = t + 1.2 + Math.random() * 1.2; }
    }
    // bystanders start to notice when it goes badly, then point and laugh
    const bad = run >= 2 || info.recentWrong >= 3 || anger >= 3;
    if (!bad) return;
    let laughers = 0;
    for (const n of npcs) {
      if (n.gathered && !n.leaveAt) continue;
      if (n.state === 'walk' && Math.random() < 0.5) continue;
      const p = 0.35 + 0.15 * run + 0.08 * anger;
      if (Math.random() > p) continue;
      if (run >= 3 || anger >= 4 || (n.state === 'look' && run >= 2)) {
        n.state = 'laugh'; n.timer = 2.6 + Math.random() * 1.6; laughers++;
        if (Math.random() < 0.7) popLabel(n, ['HAHA!', 'HAHAHA', 'LOL', 'AJAJ!', 'FEL!'][(n.id + run) % 5], '#ff9aa2');
      } else if (n.state !== 'laugh') { n.prev = n.state; n.state = 'look'; n.timer = 2.2 + Math.random() * 1.5; emote(n, '!', 1.2); }
    }
    if (laughers && t - crowdMood.lastLaugh > 1.2) { crowdMood.lastLaugh = t; sfx && sfx.laugh && sfx.laugh(Math.min(1, laughers / 3)); }
    return;
  }
  if (kind === 'out') {
    for (const n of npcs) { n.gathered = false; n.state = 'laugh'; n.timer = 30; release(n); }
    sfx && sfx.laugh && sfx.laugh(1);
  }
};

// ---------- small talk: nearby people take turns talking (audio.js gives them voices) ----------
const TALK = { convs: [], nextTry: 0, seq: 0 };
const canTalk = n => !N.on && (!n.custom || n.active) && (n.state === 'hang' || n.state === 'idle' || n.state === 'watchP' || n.state === 'play');
function updateTalk(t) {
  const npcs = C.npcs.filter(n => !n.custom || n.active);
  // end conversations that broke up
  TALK.convs = TALK.convs.filter(c => {
    const ok = t < c.end && c.ppl.every(canTalk) && Math.hypot(c.ppl[0].x - c.ppl[1].x, c.ppl[0].z - c.ppl[1].z) < 2.6;
    if (!ok) for (const n of c.ppl) { n.conv = null; n.talk = null; }
    return ok;
  });
  // start new ones between people standing close to each other
  if (t > TALK.nextTry) {
    TALK.nextTry = t + 0.8 + Math.random() * 1.2;
    const free = npcs.filter(n => canTalk(n) && !n.conv && !(n.convCool > t));
    for (const a of free) {
      if (a.conv || Math.random() > 0.45) continue;
      const near = free.filter(b => b !== a && !b.conv && Math.hypot(a.x - b.x, a.z - b.z) < (a.state === 'play' && b.state === 'play' ? 1.4 : 2.2));
      if (!near.length) continue;
      const b = near[Math.random() * near.length | 0], c = { ppl: [a, b], end: t + 8 + Math.random() * 20, turn: Math.random() < 0.5 ? 0 : 1, next: t + 0.3 };
      a.conv = b.conv = c; TALK.convs.push(c);
    }
  }
  // turn-taking: one talks at a time, short pauses, sometimes the same person goes on
  for (const c of TALK.convs) {
    if (t < c.next) continue;
    if (Math.random() < 0.7) c.turn ^= 1;
    const who = c.ppl[c.turn], other = c.ppl[c.turn ^ 1];
    const playing = who.state === 'play' || who.state === 'watchP', dur = (playing ? 0.5 : 0.9) + Math.random() * (playing ? 1.0 : 2.2);
    who.talk = { seq: ++TALK.seq, t0: t, dur }; other.talk = null;
    c.next = t + dur + 0.2 + Math.random() * (Math.random() < 0.15 ? 2.5 : 0.7);
  }
  for (const c of TALK.convs) if (t >= c.end - 0.05) for (const n of c.ppl) n.convCool = t + 4 + Math.random() * 8;
}
W.audioScene = () => {
  const d = V3(); camera.getWorldDirection(d);
  return {
    outside: cur === street,
    cam: { x: camera.position.x, y: camera.position.y, z: camera.position.z, fx: d.x, fy: d.y, fz: d.z, ux: camera.up.x, uy: camera.up.y, uz: camera.up.z },
    speakers: AUD.speakers,
    srcs: AUD.srcs.map(a => (a.busy = !!(a.spot && a.spot.busy && a.spot.busy.state === 'play'), a)),
    npcs: C.npcs.filter(n => !n.custom || n.active).map(n => ({ id: n.id, x: n.x, y: 1.55 * (n.P.height || 1), z: n.z, h: n.P.height || 1, talk: n.talk && clock.t < n.talk.t0 + n.talk.dur ? n.talk : null }))
  };
};

function updateNPC(n, t, dt, camPos) {
  // timed reactions
  if (N.on && n.state !== 'walk' && n.state !== 'stare' && n.nightSpot) { n.path = planPath(n, n.nightSpot.x, n.nightSpot.z); n.state = 'walk'; n.then = 'stare'; }
  if (n.leaveAt && t > n.leaveAt) { n.leaveAt = 0; n.gathered = false; n.react = null; routine(n); }
  switch (n.state) {
    case 'walk': {
      const p = n.path[0];
      if (!p) { arrive(n, n.then); break; }
      const dx = p[0] - n.x, dz = p[1] - n.z, d = Math.hypot(dx, dz);
      if (d < 0.05) { n.path.shift(); if (!n.path.length) arrive(n, n.then); break; }
      const sp = n.speed * (n.then === 'gather' ? 1.5 : n.then === 'stare' ? 1.25 : 1);
      n.x += dx / d * Math.min(d, sp * dt); n.z += dz / d * Math.min(d, sp * dt); n.walkPh += dt * sp * 2.6;
      n.view = Math.abs(dx) > Math.abs(dz) * 0.7 ? 'side' : dz > 0 ? 'front' : 'back'; n.flip = dx < 0; n.act = 'walk';
      break;
    }
    case 'play': n.view = n.spot && n.spot.view === 'side' ? 'side' : 'back'; n.flip = false; n.act = n.view === 'side' ? 'idle' : 'play';
      if (n.view === 'side') n.act = 'idle';
      if ((n.timer -= dt) < 0) routine(n); break;
    case 'hang': n.view = 'front'; n.act = (n.id & 1) ? 'hips' : 'idle'; if (Math.random() < dt * 0.2) emote(n, 'note', 1.5); if ((n.timer -= dt) < 0) routine(n); break;
    case 'idle': n.view = 'front'; n.act = 'idle'; if ((n.timer -= dt) < 0) routine(n); break;
    case 'notice': n.view = 'front'; n.act = 'look'; if ((n.timer -= dt) < 0 && n.pending) { const sp = n.pending; n.pending = null; goTo(n, sp, 'gather'); } break;
    case 'look': n.view = 'front'; n.act = 'look'; if ((n.timer -= dt) < 0) { n.state = 'idle'; n.timer = 0.4; } break;
    case 'laugh': n.view = 'front'; n.act = (Math.floor(t * 0.8 + n.id) & 1) ? 'laugh' : 'point'; n.flip = n.x > 0; if ((n.timer -= dt) < 0) { emote(n, 'dots', 1); routine(n); } break;
    case 'stare': n.view = 'front'; n.act = 'idle'; n.flip = false; n.emote = null; break;
    case 'watchP': n.view = 'front'; n.act = n.react && t < n.react.until ? n.react.act : (Math.sin(t * 0.7 + n.id) > 0.3 ? 'hips' : 'idle'); break;
  }
  if (n.conv && (n.state === 'hang' || n.state === 'idle')) {
    const o = n.conv.ppl[0] === n ? n.conv.ppl[1] : n.conv.ppl[0], dx = o.x - n.x, dz = o.z - n.z;
    if (Math.abs(dx) > Math.abs(dz) * 0.8) { n.view = 'side'; n.flip = dx < 0; n.act = 'idle'; }
  }
  if (n.custom === 'pelle' && (n.state === 'hang' || n.state === 'idle' || n.state === 'watchP') && (n.jumpT -= dt) < 0) { n.jumpT = 9 + Math.random() * 9; n.jumpAt = t; n.bumped = false; }
  if (n.custom === 'pelle' && n.react && n.react.act === 'cheer' && t < n.react.until && !(t - (n.jumpAt || -9) < 0.8)) { n.jumpAt = t; }
  // gentle separation so nobody stands inside anybody else
  for (const o of C.npcs) { if (o === n || (o.custom && !o.active)) continue; const dx = n.x - o.x, dz = n.z - o.z, d = Math.hypot(dx, dz); if (d < 0.38 && d > 1e-4) { const k = (0.38 - d) * 0.5; n.x += dx / d * k * dt * 4; n.z += dz / d * k * dt * 4; } }
  n.m.position.set(n.x, 0, n.z);
  n.m.rotation.y = Math.atan2(camPos.x - n.x, camPos.z - n.z);
  n.m.scale.x = (n.view === 'side' && n.flip) ? -1 : 1;
  const f = Math.floor(t * 12);
  if (f !== n.lastDraw) {
    n.lastDraw = f;
    const pose = { view: n.view, act: n.act, t: t + n.id * 0.37, frame: Math.floor(n.walkPh * 2), flip: n.flip, emote: t < n.emoteT && !N.on ? n.emote : null };
    if (n.custom === 'pelle') {
      const j = t - (n.jumpAt || -9); pose.jump = j >= 0 && j < 0.6 ? Math.sin(j / 0.6 * Math.PI) : 0; pose.coin = j > 0.25 && j < 1.0 ? (j - 0.25) / 0.75 : 0;
      if (pose.coin > 0 && j < 0.35 && !n.bumped) { n.bumped = true; }
      SPR().pelle(n.s, pose);
    } else if (n.custom === 'volt') SPR().volt(n.s, pose);
    else SPR().drawPerson(n.s, n.P, pose);
    n.m.userData.tex.needsUpdate = true;
  }
}

// ---------- the rare visitor ----------
const VIS = { on: false };
function buildVisitor(s) {
  const h = SPR().VISITOR.height;
  VIS.s = SPR().mk(48, 100); VIS.m = spriteMesh(VIS.s, 48 * 0.0185 * h, 100 * 0.0185 * h, 3 * 0.0185 * h); VIS.m.visible = false; s.add(VIS.m);
}
W.startVisitor = () => {
  if (VIS.on || cur !== hall || N.on) return false;
  Object.assign(VIS, { on: true, x: -4.4, z: -9.35, phase: 'in', say: null, walkPh: 0, view: 'front', act: 'walk', flip: false, t0: clock.t, last: -1 });
  VIS.path = planPath(VIS, -1.85, -2.35); VIS.m.visible = true; return true;
};
// the rare song is playing: the visitor shows up, does his thing and then dances until the song ends
W.visitorDance = (on) => {
  VIS.wantDance = on;
  if (on && !VIS.on && cur === hall) W.startVisitor();
  return VIS.on;
};
W.visPhase = () => VIS.on ? VIS.phase : null;
W.visitorSay = () => VIS.on && VIS.say ? { text: VIS.say, pos: W.project(VIS.m.localToWorld(V3(0, 1.84, 0))) } : null;   // top of his hair
function updateVisitor(t, dt) {
  if (!VIS.on) return;
  const walk = () => {
    const p = VIS.path[0]; if (!p) return true;
    const dx = p[0] - VIS.x, dz = p[1] - VIS.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { VIS.path.shift(); return !VIS.path.length; }
    const sp = 1.05; VIS.x += dx / d * Math.min(d, sp * dt); VIS.z += dz / d * Math.min(d, sp * dt); VIS.walkPh += dt * sp * 2.6;
    VIS.view = Math.abs(dx) > Math.abs(dz) * 0.7 ? 'side' : dz > 0 ? 'front' : 'back'; VIS.flip = dx < 0; VIS.act = 'walk';
    return false;
  };
  const ph = t - VIS.t0;
  if (VIS.phase === 'in') { if (walk()) { VIS.phase = 'ask'; VIS.t0 = t; } }
  else if (VIS.phase === 'ask') { VIS.view = 'front'; VIS.act = 'idle'; VIS.say = 'Du använder väl Opensuse?'; if (ph > 3.6) { VIS.phase = 'look'; VIS.t0 = t; VIS.say = null; } }
  else if (VIS.phase === 'look') {
    const k = Math.floor(ph / 0.6) % 4; VIS.act = 'look';
    VIS.view = ['side', 'back', 'side', 'front'][k]; VIS.flip = k === 0;
    if (ph > 2.4) { VIS.phase = 'bankee'; VIS.t0 = t; }
  }
  else if (VIS.phase === 'bankee') { VIS.view = 'front'; VIS.act = 'cheer'; VIS.say = 'BANKEE-DEE'; if (ph > 2.3 && VIS.wantDance) { VIS.phase = 'dance'; VIS.say = null; Object.assign(VIS, { beat: 0, lastBeat: t, prevLvl: 0, baseX: VIS.x }); }
    else if (ph > 2.3) { VIS.phase = 'out'; VIS.say = null; VIS.path = planPath(VIS, -4.4, -9.35); } }
  else if (VIS.phase === 'dance') {
    if (!VIS.wantDance) { VIS.phase = 'out'; VIS.x = VIS.baseX; VIS.path = planPath(VIS, -4.4, -9.35); VIS.emote = null; }
    else {
      // beats come from the music level (kick drum peaks); a steady 130 bpm if nothing is heard
      const lv = (GS() && GS().musicLevel) || 0, since = t - VIS.lastBeat;
      if ((lv > 0.22 && lv > VIS.prevLvl * 1.18 + 0.03 && since > 0.3) || since > 0.62) { VIS.beat++; VIS.period = clamp(since, 0.3, 0.62); VIS.lastBeat = t; }
      VIS.prevLvl = lv;
      const b = VIS.beat, move = Math.floor(b / 4) % 6, sub = b % 4;
      VIS.view = 'front'; VIS.flip = false; VIS.x = VIS.baseX;
      if (move === 0) VIS.act = sub & 1 ? 'hips' : 'idle';                                                // groove
      else if (move === 1) VIS.act = sub & 1 ? 'cheer' : 'clap';                                          // hands up
      else if (move === 2) { VIS.view = 'side'; VIS.flip = sub >= 2; VIS.act = 'walk'; VIS.walkPh = b * 0.5; VIS.x = VIS.baseX + (sub < 2 ? sub : 3 - sub) * 0.14 - 0.07; }   // side shuffle
      else if (move === 3) { VIS.act = 'point'; VIS.flip = !!(sub & 1); }                                   // disco point
      else if (move === 4) { VIS.view = ['front', 'side', 'back', 'side'][sub]; VIS.flip = sub === 3; VIS.act = 'idle'; }   // spin
      else VIS.act = 'cheer';                                                                              // jump
      VIS.emote = (b >> 3) & 1 ? 'note' : null;
    }
  }
  else if (VIS.phase === 'out') { if (walk()) { VIS.on = false; VIS.m.visible = false; return; } }
  else if (VIS.phase === 'nightgo') { VIS.say = null; if (walk()) VIS.phase = 'nightstare'; }
  else if (VIS.phase === 'nightstare') { VIS.say = null; VIS.view = 'front'; VIS.act = 'idle'; VIS.flip = false; }
  VIS.m.position.set(VIS.x, 0, VIS.z);
  if (VIS.phase === 'dance') {
    const u = clamp((t - VIS.lastBeat) / (VIS.period || 0.46), 0, 1);
    VIS.m.position.y = Math.max(0, Math.sin(u * Math.PI)) * 0.06 * (VIS.act === 'cheer' ? 1.8 : 1);
    VIS.m.rotation.z = Math.sin((VIS.beat + u) * Math.PI) * 0.06;
  } else { VIS.m.position.y = 0; VIS.m.rotation.z = 0; }
  VIS.m.rotation.y = Math.atan2(camera.position.x - VIS.x, camera.position.z - VIS.z);
  VIS.m.scale.x = VIS.view === 'side' && VIS.flip ? -1 : 1;
  const f = Math.floor(t * 12);
  if (f !== VIS.last) { VIS.last = f; SPR().drawPerson(VIS.s, SPR().VISITOR, { view: VIS.view, act: VIS.act, t, frame: Math.floor(VIS.walkPh * 2), flip: VIS.flip, emote: VIS.phase === 'dance' && !N.on ? VIS.emote : null }); VIS.m.userData.tex.needsUpdate = true; }
}

// ============================================================
//  03:00-04:00 SWEDISH TIME: "KLOCKAN TRE" (game.js decides when and calls W.setNight)
//  The lights die, everybody with a face gathers around the player and stares, and the hall turns into a
//  nightmare: invented sigils that burn up and fade, scratched texts and hand prints that change while you
//  look away, red eyes in the dark, noise and faces on the other machines, garbled marquees, mist on the
//  floor, shadows walking along the back wall and a fluorescent tube flickering far away. 04:00: all gone.
//  Cheap on purpose: ~45 small meshes sharing 4 textures, a few canvas redraws a second, two extra lights.
// ============================================================
const N = { on: false, k: 0, spr: 0, flick: null, texts: [], name: '', built: false, glitch: 0, nextGlitch: 0, sig: [], dec: [], eyes: [], shades: [], fog: [], ringBusy: new Map() };
// where everybody stands at night: two beside the cabinet in view, the rest around and behind the player
const RING = [[-1.3, -0.55], [1.35, -0.5], [-1.45, -0.95], [1.5, -0.85], [-1.95, -0.3], [1.95, -0.2], [-1.3, 0.5], [1.3, 0.55], [-0.95, 1.85], [0.95, 1.9],
  [-0.3, 2.15], [0.35, 2.2], [-1.65, 1.3], [1.65, 1.35], [-2.3, 0.6], [2.3, 0.7], [-2.1, -1.2], [2.2, -1.1]].map(([x, z]) => ({ x, z, busy: null }));
const N_DM = V3(-0.74, 0, -0.5), N_RK = V3(0.92, 0, -0.42);   // the doorman and Rickard, right next to the screen
const NRAND = Math.random;
const pick = a => a[NRAND() * a.length | 0];
// ---- invented glyphs (no real-world religious or hate symbols): a broken ring, an off-centre spine with hooks, dots and ticks
function sigilAtlas() {
  const n = 8, S = 32, c = cv(S * n, S), x = c.x;
  for (let k = 0; k < n; k++) {
    const r = rng(k * 97 + 13), ox = k * S, P = (px, py, w, h, col) => { x.fillStyle = col; x.fillRect(ox + Math.round(px), Math.round(py), w || 2, h || 2); };
    const dot = (px, py) => { P(px - 1, py - 1, 4, 4, '#5a5a5a'); P(px, py, 2, 2, '#fff'); };
    // broken ring with 1-3 gaps
    const R0 = 11 + (r() * 3 | 0), gaps = 1 + (r() * 3 | 0), g0 = r() * 6.28;
    for (let a = 0; a < 6.28; a += 0.09) { let gap = false; for (let g = 0; g < gaps; g++) { const ga = g0 + g * 6.28 / gaps; if (Math.abs(((a - ga + 9.42) % 6.28) - 3.14) < 0.32) gap = true; } if (!gap) dot(16 + Math.cos(a) * R0, 16 + Math.sin(a) * R0); }
    // off-centre spine with hooks (never a symmetric cross)
    const sx = 13 + (r() * 5 | 0), y0 = 7 + (r() * 3 | 0), y1 = 21 + (r() * 4 | 0);
    for (let y = y0; y <= y1; y += 1) dot(sx + Math.round(Math.sin(y * 0.4 + k) * 1.2), y);
    const hk = 1 + (r() * 3 | 0);
    for (let h = 0; h < hk; h++) { const hy = y0 + 2 + r() * (y1 - y0 - 4), dir = r() < 0.5 ? -1 : 1, len = 3 + (r() * 4 | 0); for (let i = 0; i < len; i++) dot(sx + dir * (i + 1), hy - i * 0.6 * (h & 1 ? -1 : 1)); }
    // a small open arc, ticks and dots
    const ax = 20 + r() * 4, ay = 10 + r() * 12, ar = 2.5 + r() * 2, a0 = r() * 6;
    for (let a = a0; a < a0 + 3.6; a += 0.4) dot(ax + Math.cos(a) * ar, ay + Math.sin(a) * ar);
    for (let i = 0; i < 2 + (r() * 3 | 0); i++) { const a = r() * 6.28; dot(16 + Math.cos(a) * (R0 + 4), 16 + Math.sin(a) * (R0 + 4)); }
    for (let i = 0; i < 2; i++) { const tx = 6 + r() * 20, ty = 24 + r() * 4; dot(tx, ty); dot(tx + 2, ty - 2); }
  }
  return c;
}
// ---- a scratched, smeared text (two lines max) in the pixel font
function wrapWords(str, max) { const out = []; let line = ''; for (const w of String(str).split(' ')) { const t = line ? line + ' ' + w : w; if (t.length > max && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out.slice(0, 2); }
function scrawl(c, text, seed) {
  const x = c.x, r = rng(seed), P = SPR(); x.clearRect(0, 0, c.w, c.h);
  const lines = wrapWords(text, 18);
  lines.forEach((ln, i) => {
    const s = 2, w = P.pxW(ln, s), x0 = Math.max(2, (c.w - w) >> 1), y0 = (lines.length === 1 ? 14 : 5 + i * 17);
    // smear, then the letters a bit shaky, then drips
    P.pxText(x, ln, x0 + 1, y0 + 1, 'rgba(60,0,0,.8)', s);
    for (let k = 0; k < ln.length; k++) { const ch = ln[k], cx = x0 + P.pxW(ln.slice(0, k), s) + (k ? s : 0); P.pxText(x, ch, cx + (r() < 0.2 ? 1 : 0), y0 + (r() < 0.25 ? 1 : 0), r() < 0.15 ? '#c8c0c0' : '#e8e0e0', s); }
    for (let k = 0; k < 4; k++) { const dx = x0 + r() * w, dy = y0 + 10; x.fillStyle = 'rgba(200,190,190,.8)'; x.fillRect(dx | 0, dy, 1, 2 + (r() * 7 | 0)); }
  });
  // scratches through it
  x.fillStyle = 'rgba(230,220,220,.5)'; for (let k = 0; k < 3; k++) { let px = r() * c.w, py = r() * c.h; for (let i = 0; i < 14; i++) { x.fillRect(px | 0, py | 0, 1, 1); px += 1.6; py += (r() - 0.5) * 1.5; } }
}
function handprint(c, seed) {
  const x = c.x, r = rng(seed); x.clearRect(0, 0, c.w, c.h);
  const blob = (cx, cy, rx, ry) => { for (let y = -ry; y <= ry; y++) for (let xx = -rx; xx <= rx; xx++) if ((xx * xx) / (rx * rx) + (y * y) / (ry * ry) <= 1 && r() < 0.86) { x.fillStyle = r() < 0.3 ? '#a8a0a0' : '#e0d8d8'; x.fillRect(cx + xx, cy + y, 1, 1); } };
  blob(12, 16, 5, 5);
  [[6, 9, -0.5], [9, 5, -0.15], [13, 4, 0], [17, 6, 0.2], [19, 12, 0.9]].forEach(([fx, fy], i) => { for (let k = 0; k < (i === 4 ? 3 : 5); k++) blob(Math.round(lerp(12, fx, 0.6 + k * 0.12)), Math.round(lerp(14, fy, 0.6 + k * 0.12)), 1, 1); });
  for (let k = 0; k < 3; k++) { const dx = 8 + r() * 9 | 0; x.fillStyle = '#d0c8c8'; x.fillRect(dx, 20, 1, 3 + (r() * 4 | 0)); }
}
// a random spot on a surface: { pos, ry, rx, kind }
function nightSlot(kinds) {
  const k = pick(kinds);
  if (k === 'back') return { p: V3(-5.4 + NRAND() * 10.8, 1.1 + NRAND() * 2.1, -9.95), ry: 0, rx: 0 };
  if (k === 'left') return { p: V3(-5.95, 1.1 + NRAND() * 2.1, -9.2 + NRAND() * 11), ry: Math.PI / 2, rx: 0 };
  if (k === 'right') return { p: V3(5.95, 1.1 + NRAND() * 2.1, -9.2 + NRAND() * 11), ry: -Math.PI / 2, rx: 0 };
  if (k === 'front') return { p: V3(-5 + NRAND() * 10, 1.0 + NRAND() * 2.1, 2.46), ry: Math.PI, rx: 0 };
  if (k === 'floor') return { p: V3(-4.8 + NRAND() * 9.6, 0.012, -9 + NRAND() * 10.5), ry: 0, rx: -Math.PI / 2 };
  return { p: V3(-5 + NRAND() * 10, 3.585, -9.5 + NRAND() * 11.5), ry: 0, rx: Math.PI / 2 };
}
const EYE_SPOTS = [[-2.25, 1.15, -9.3], [-1.35, 1.4, -9.3], [-0.3, 0.95, -9.3], [0.75, 1.5, -9.3], [2.4, 1.2, -9.4], [4.05, 1.35, -9.3], [5.5, 1.3, -7.55], [5.5, 0.9, -4.55],
  [-5.6, 2.5, -9.6], [5.6, 2.6, -9.6], [-5.6, 1.6, 2.1], [5.6, 1.8, 2.1], [-2.9, 0.35, -5.0], [0.9, 0.3, -5.1], [-4.6, 0.6, -1.4], [-4.9, 2.9, -7.6], [3.3, 0.45, -1.2], [-3.4, 2.9, -9.5]];
function buildNight(s) {
  const g = new THREE.Group(); g.visible = false; s.add(g); N.group = g;
  // sigils: one atlas, a material each (opacity), additive dull red
  const at = tex(sigilAtlas(), { clamp: true, nomip: true });
  for (let i = 0; i < 16; i++) {
    const geo = new THREE.PlaneGeometry(0.62, 0.62), uv = geo.attributes.uv, cell = i % 8;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (cell + uv.getX(k)) / 8);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: at, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0x000000 }));
    m.visible = false; g.add(m); N.sig.push({ m, cell, ph: 'wait', t0: -9, wait: NRAND() * 3, hold: 3 });
  }
  N.sigAtlas = at;
  // scratched texts (each its own little canvas) and hand prints
  for (let i = 0; i < 9; i++) {
    const c = cv(160, 40), t = tex(c, { clamp: true, nomip: true });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.5), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, color: 0x000000, fog: false }));
    m.visible = false; g.add(m); N.dec.push({ kind: 'text', c, t, m, hidden: 0, seen: 0, id: i });
  }
  const hands = [0, 1, 2].map(k => { const c = cv(24, 24); handprint(c, k * 31 + 5); return tex(c, { clamp: true, nomip: true }); });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: hands[i % 3], transparent: true, depthWrite: false, color: 0x000000, fog: false }));
    m.visible = false; g.add(m); N.dec.push({ kind: 'hand', m, hidden: 0, seen: 0, id: 100 + i });
  }
  // eyes in the dark: a pair of glowing red dots, billboarded
  const ec = cv(16, 6); ec.x.fillStyle = '#601010'; ec.x.fillRect(1, 1, 4, 4); ec.x.fillRect(11, 1, 4, 4); ec.x.fillStyle = '#ffffff'; ec.x.fillRect(2, 2, 2, 2); ec.x.fillRect(12, 2, 2, 2);
  const et = tex(ec, { clamp: true, nomip: true });
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.09), new THREE.MeshBasicMaterial({ map: et, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0x000000 }));
    m.visible = false; g.add(m); N.eyes.push({ m, ph: 'wait', t0: -9, wait: 1 + NRAND() * 6, spot: null });
  }
  // shadow people along the back wall (only seen against the far tube's light)
  const sc = cv(24, 52), sx = sc.x; sx.fillStyle = '#000';
  sx.beginPath(); sx.arc(12, 7, 5, 0, 7); sx.fill(); sx.fillRect(10, 11, 4, 3); sx.beginPath(); sx.moveTo(3, 15); sx.lineTo(21, 15); sx.lineTo(19, 34); sx.lineTo(17, 52); sx.lineTo(13, 52); sx.lineTo(12, 38); sx.lineTo(11, 52); sx.lineTo(7, 52); sx.lineTo(5, 34); sx.closePath(); sx.fill();
  const st = tex(sc, { clamp: true });
  for (let i = 0; i < 2; i++) {
    const geo = new THREE.PlaneGeometry(0.8, 1.75); geo.translate(0, 0.875, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, opacity: 0, fog: false }));
    m.visible = false; g.add(m); N.shades.push({ m, t0: -9, wait: 4 + NRAND() * 8, dur: 9 });
  }
  // mist along the floor: three slowly drifting layers of one noise texture
  const fc = cv(64, 64), r = rng(3); for (let i = 0; i < 90; i++) { const x0 = r() * 64, y0 = r() * 64, rad = 3 + r() * 9; const gr = fc.x.createRadialGradient(x0, y0, 0, x0, y0, rad); gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fc.x.fillStyle = gr; for (const dx of [-64, 0, 64]) for (const dy of [-64, 0, 64]) { fc.x.save(); fc.x.translate(dx, dy); fc.x.fillRect(x0 - rad, y0 - rad, rad * 2, rad * 2); fc.x.restore(); } }
  for (let i = 0; i < 3; i++) {
    const t = tex(fc); t.magFilter = THREE.LinearFilter; t.repeat.set(2 + i, 2 + i);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 12.5), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0, color: 0x6a3a44, fog: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, 0.06 + i * 0.13, -3.75); g.add(m); N.fog.push({ m, t, sp: 0.006 + i * 0.004, dir: i & 1 ? -1 : 1 });
  }
  // a fluorescent tube far away at the back, flickering (light stays in the scene so the shader light count never changes)
  N.tube = box(0.05, 0.05, 1.4, new THREE.MeshBasicMaterial({ color: 0x000000 })); N.tube.position.set(3.8, 3.05, -8.9); N.tube.rotation.y = Math.PI / 2; g.add(N.tube);
  N.tubeL = new THREE.PointLight(0xc8ffe0, 0, 6, 2); N.tubeL.position.set(3.8, 2.8, -8.7); s.add(N.tubeL);
  // a weak red light at the player, so the faces around you are just visible
  N.red = new THREE.PointLight(0xff2a1a, 0, 3.6, 2); s.add(N.red);
  N.built = true;
}
// what the night scales (filled on first use): every hall light and material except the night's own
function nightLists() {
  if (N.L) return;
  N.L = []; N.M = [];
  const own = new Set(); N.group.traverse(o => own.add(o));
  const seen = new Set();
  hall.traverse(o => {
    if (o.isLight && o !== N.tubeL && o !== N.red) N.L.push(o);
    if (o.isMesh && !own.has(o)) for (const m of [].concat(o.material)) if (m && !seen.has(m)) { seen.add(m); N.M.push(m); }
  });
}
const NMUL = { light: 0, hemi: 0.16, amb: 0.2, scr: 0.4, emis: 0.04, basic: 0.035, shaft: 0.02, env: 0.06 };
function nightPre() {
  const k = N.k; if (k <= 0.001 || cur !== hall) return false;
  nightLists();
  const f = v => lerp(1, v, k);
  for (const l of N.L) { l.userData.nb = l.intensity; l.intensity *= f(l.isHemisphereLight ? NMUL.hemi : l.isAmbientLight ? NMUL.amb : l === L.scrLight ? NMUL.scr : NMUL.light); }
  for (const m of N.M) {
    const mul = m.userData.nightMul;
    if (m.isShaderMaterial) { if (m.uniforms.uI) { m.userData.nb = m.uniforms.uI.value; m.uniforms.uI.value *= f(NMUL.shaft); } }
    else if (m.isMeshBasicMaterial) { m.userData.nb = m.color.clone(); m.color.multiplyScalar(f(mul != null ? mul : NMUL.basic)); }
    else if (m.emissive) { m.userData.nb = m.emissiveIntensity; m.emissiveIntensity *= f(mul != null ? mul : NMUL.emis); }
  }
  N.env = hall.environmentIntensity; hall.environmentIntensity *= f(NMUL.env);
  N.bg = hall.background.clone(); hall.background.lerp(new THREE.Color(0x020001), k);
  N.fogC = hall.fog.color.clone(); hall.fog.color.lerp(new THREE.Color(0x060103), k); hall.fog.density = lerp(0.045, 0.075, k);
  return true;
}
function nightPost() {
  for (const l of N.L) l.intensity = l.userData.nb;
  for (const m of N.M) { const v = m.userData.nb; if (v == null) continue; if (m.isShaderMaterial) m.uniforms.uI.value = v; else if (m.isMeshBasicMaterial) m.color.copy(v); else m.emissiveIntensity = v; }
  hall.environmentIntensity = N.env; hall.background.copy(N.bg); hall.fog.color.copy(N.fogC); hall.fog.density = 0.045;
}
// texts come from game.js ({ t, name }); the player's name (if saved locally) is weighted up
function nightText(not) {
  const used = new Set(N.dec.filter(d => d.kind === 'text' && d.m.visible).map(d => d.text)); used.add(not);
  let list = N.texts.filter(x => !used.has(x.t)); if (!list.length) list = N.texts.filter(x => x.t !== not); if (!list.length) return '03:00';
  const named = list.filter(x => x.name);
  return (named.length && NRAND() < 0.45 ? pick(named) : pick(list)).t;
}
function nightTextAt(i) {
  const list = []; for (const x of N.texts) { list.push(x.t); if (x.name) list.push(x.t); }
  return list.length ? list[((i % list.length) + list.length) % list.length] : '03:00';
}
W.setNight = (on, o = {}) => {
  if (!N.built) return;
  N.on = on; N.texts = o.texts || N.texts; N.t0 = clock.t;
  N.flick = o.instant ? null : { t0: clock.t, on };
  if (o.instant) { N.k = on ? 1 : 0; N.spr = on ? 1 : 0; }
  if (on) nightGather(!!o.instant); else nightRelease();
  if (!on) { N.group.visible = false; for (const d of N.dec) { d.m.visible = false; d.placed = false; } for (const s of N.sig) { s.m.visible = false; s.ph = 'wait'; s.wait = NRAND() * 2; } for (const e of N.eyes) { e.m.visible = false; e.ph = 'wait'; } restoreMarquees(); }
  lastSpriteF = -1;
};
W.setNightTexts = (texts) => { N.texts = texts; };
W.nightK = () => N.k;
// test helpers
W._crowdStates = () => live().map(n => n.state);
W._labelsVisible = () => C.labels.filter(l => l.m.visible).length;
W._decorVisible = () => !!(N.group && N.group.visible);
W._texts = () => N.texts.map(x => x.t);
function nightGather(instant) {
  for (const p of RING) p.busy = null;
  const who = live();
  // the nearest free ring spot for everybody, front ones first
  for (const n of who) {
    n.leaveAt = 0; n.react = null; n.pending = null; n.conv = null; n.talk = null; n.gathered = false; n.emote = null;
    const sp = RING.filter(p => !p.busy).sort((a, b) => Math.hypot(a.x - n.x, a.z - n.z) * 0.3 + RING.indexOf(a) * 0.4 - (Math.hypot(b.x - n.x, b.z - n.z) * 0.3 + RING.indexOf(b) * 0.4))[0];
    if (!sp) continue;
    release(n); n.spot = null; sp.busy = n; n.nightSpot = sp;
    if (instant) { n.x = sp.x; n.z = sp.z; arrive(n, 'stare'); } else { n.path = planPath(n, sp.x, sp.z); n.state = 'walk'; n.then = 'stare'; n.wait = 0.4 + NRAND() * 1.2; }
  }
  if (VIS.on) { const sp = RING.find(p => !p.busy); if (sp) { sp.busy = VIS; VIS.say = null; VIS.phase = 'nightgo'; VIS.path = planPath(VIS, sp.x, sp.z); if (instant) { VIS.x = sp.x; VIS.z = sp.z; VIS.phase = 'nightstare'; } } }
}
function nightRelease() {
  for (const p of RING) p.busy = null;
  for (const n of live()) { n.nightSpot = null; if (n.state === 'stare' || n.then === 'stare') { n.state = 'idle'; n.timer = 0.2 + NRAND() * 1.2; n.then = null; n.path = []; } }
  if (VIS.on && /^night/.test(VIS.phase)) { VIS.phase = 'out'; VIS.path = planPath(VIS, -4.4, -9.35); }
}
W.nightSpotFor = (n) => { if (!N.on) return null; const sp = RING.find(p => !p.busy); if (sp) sp.busy = n; return sp; };
// garbled marquees on the other machines (letters swapped, words mirrored); redrawn clean at 04:00
function garble(str, k) {
  const A = 'ABCDEFGHIJKLNOPRSTUVXYZ0123456789';
  return [...str].map(ch => ch !== ' ' && NRAND() < k ? (NRAND() < 0.5 ? A[NRAND() * A.length | 0] : '?') : ch).join('');
}
function garbleMarquee(cab) {
  const u = cab.userData; if (!u.marqC || !u.title) return;
  const c = marqueeCanvas(garble(u.title, 0.35), u.hue), x = u.marqC.x;
  x.save(); x.clearRect(0, 0, u.marqC.w, u.marqC.h);
  if (NRAND() < 0.5) { x.translate(u.marqC.w, 0); x.scale(-1, 1); }
  x.drawImage(c.c, 0, 0); x.restore();
  x.fillStyle = 'rgba(120,0,0,.35)'; x.fillRect(0, 0, u.marqC.w, u.marqC.h);
  u.marqT.needsUpdate = true; u.garbled = true;
}
function restoreMarquees() { for (const cab of L.bgCabs || []) { const u = cab.userData; if (!u.garbled) continue; u.garbled = false; u.marqC.x.clearRect(0, 0, u.marqC.w, u.marqC.h); u.marqC.x.drawImage(marqueeCanvas(u.title, u.hue).c, 0, 0); u.marqT.needsUpdate = true; } }
// the other machines' screens at night (64x48): static, a sigil, a smeared face, the texts
function nightScreen(s, t) {
  const x = s.c.x, f = Math.floor(t * 10), r = rng(f * 7 + s.kind * 101), P = SPR();
  x.fillStyle = '#000'; x.fillRect(0, 0, 64, 48);
  const noise = (a) => { for (let i = 0; i < 260 * a; i++) { const v = r() * 120 | 0; x.fillStyle = `rgb(${v + 30},${v},${v})`; x.fillRect(r() * 64 | 0, r() * 48 | 0, 2, 1); } };
  const mode = (s.kind + Math.floor(t / 6)) % 5;
  const txt = nightTextAt(Math.floor(t / 3) + s.kind * 5);
  if (mode === 0) { noise(1); if (f % 23 < 3) P.pxText(x, txt.split(' ')[0].slice(0, 15), 4, 21, '#ff2a1a'); }
  else if (mode === 1) { noise(0.25); const k = 0.5 + 0.5 * Math.sin(t * 3 + s.kind); x.globalAlpha = 0.5 + k * 0.5; x.drawImage(N.sigAtlas.image, ((s.kind * 3 + Math.floor(t / 4)) % 8) * 32, 0, 32, 32, 16, 8, 32, 32); x.globalAlpha = 1; x.globalCompositeOperation = 'multiply'; x.fillStyle = '#ff2010'; x.fillRect(0, 0, 64, 48); x.globalCompositeOperation = 'source-over'; }
  else if (mode === 2) {
    // a face, sliced and shifted line by line
    for (let y = 0; y < 48; y++) {
      const sh = Math.round(Math.sin(y * 0.7 + t * 9) * (f % 17 < 4 ? 6 : 1.5)), wy = Math.abs(y - 24);
      const w = Math.max(0, Math.round(Math.sqrt(Math.max(0, 22 * 22 - wy * wy * 0.8))));
      x.fillStyle = '#3a2a2a'; x.fillRect(32 - w + sh, y, w * 2, 1);
    }
    x.fillStyle = '#000'; x.fillRect(19, 16, 9, 7); x.fillRect(37, 16, 9, 7); x.fillStyle = '#ff2010'; x.fillRect(23, 19, 2, 2); x.fillRect(41, 19, 2, 2);
    x.fillStyle = '#000'; x.fillRect(26, 29, 13, 5 + (f & 3)); noise(0.2);
  } else {
    noise(mode === 3 ? 0.5 : 0.15);
    const lines = wrapWords(txt, 14);
    if (f % 9 < 7) lines.forEach((ln, i) => P.pxText(x, ln, Math.max(1, (64 - P.pxW(ln)) >> 1), 16 + i * 9 - (lines.length - 1) * 4, i ? '#ffb0a0' : '#ff2a1a'));
  }
  s.t.needsUpdate = true;
}
function inView(p) { N.fr = N.fr || new THREE.Frustum(); return N.fr.containsPoint(p); }
function frameNight(t, dt) {
  // ---- the light level: a flickering switch-off at 03:00 and switch-on at 04:00
  if (N.flick) {
    const u = t - N.flick.t0, SEQ = [0.0, 0.09, 0.22, 0.3, 0.55, 0.62, 0.68, 1.15];   // toggles
    let st = 1; for (const s of SEQ) if (u >= s) st ^= 1;
    if (u >= 1.25) { N.k = N.flick.on ? 1 : 0; N.flick = null; }
    else if (W.calm) N.k = N.flick.on ? u / 1.25 : 1 - u / 1.25;   // calm: a smooth fade, no flicker
    else N.k = N.flick.on ? (st ? 0.55 : 1) * (u > 1.15 ? 1 : 1) : (st ? 0 : 0.85);
    if (!N.flick && N.on) N.lightsOut = t;
  }
  // eyes/mouths: eyes as soon as it is dark, mouths open slowly over a few seconds; gone at once at 04:00
  if (N.on) N.spr = N.k > 0.8 ? Math.min(1, Math.max(N.spr, 0.55) + dt / 4) : N.spr; else N.spr = 0;
  SPR().setNight(N.spr);
  const show = N.on && N.k > 0.8;
  N.group.visible = show;
  const F = M.final.uniforms;
  F.uNight.value = N.k;
  N.red.intensity = 1.5 * N.k; N.red.position.copy(camera.position).add(V3(0, 0.5, 0.2));
  // glitch jerks every few seconds
  if (show && t > N.nextGlitch) { N.nextGlitch = t + 4 + NRAND() * 9; N.glitch = W.calm ? 0 : 1; W.shake(0.25); const vis = N.dec.filter(d => d.m.visible && d.kind === 'text'); if (vis.length) { const d = pick(vis); scrawl(d.c, nightText(d.text), (t * 1000) | 0); d.t.needsUpdate = true; } }
  N.glitch = Math.max(0, N.glitch - dt * 6); F.uGlitch.value = show ? N.glitch : 0;
  // the far tube
  const tf = W.calm ? 0.6 : (Math.sin(t * 43) > 0.6 || Math.sin(t * 7.1) > 0.9) ? 0.05 : (Math.sin(t * 2.1) > 0.97 ? 0 : 1);
  N.tubeL.intensity = show ? 2.6 * tf : 0; N.tube.material.color.setRGB(2.2 * tf, 3 * tf, 2.6 * tf);
  if (!show) return;
  camera.updateMatrixWorld(); N.fr = N.fr || new THREE.Frustum();
  N.fr.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const camQ = camera.quaternion;
  // ---- sigils burn up, glow a while, fade, and come back somewhere else
  const lit = N.sig.filter(s => s.ph !== 'wait').length;
  for (const s of N.sig) {
    const a = t - s.t0;
    if (s.ph === 'wait') { if (a > s.wait && lit < 11) { const sl = nightSlot(['back', 'back', 'left', 'right', 'front', 'floor', 'floor', 'ceil']); s.m.position.copy(sl.p); s.m.rotation.set(sl.rx, sl.ry, sl.rx ? NRAND() * 6.28 : (NRAND() - 0.5) * 0.4); const sc = 1.0 + NRAND() * 1.1; s.m.scale.set(sc, sc, 1); if (sl.rx) s.m.position.y += 0; else s.m.position.addScaledVector(V3(Math.sin(sl.ry), 0, Math.cos(sl.ry)), 0.02); s.ph = 'in'; s.t0 = t; s.hold = 2 + NRAND() * 4; s.m.visible = true; } continue; }
    let k = 0;
    if (s.ph === 'in') { k = clamp(a / 1.4, 0, 1) * (W.calm || NRAND() < 0.7 ? 1 : 0.6); if (a > 1.4) { s.ph = 'hold'; s.t0 = t; } }
    else if (s.ph === 'hold') { k = W.calm ? 0.9 : 0.85 + 0.15 * Math.sin(a * 5 + s.cell); if (a > s.hold) { s.ph = 'out'; s.t0 = t; } }
    else if (s.ph === 'out') { k = 1 - a / 2; if (a > 2) { s.ph = 'wait'; s.t0 = t; s.wait = 0.4 + NRAND() * 3; s.m.visible = false; } }
    s.m.material.color.setRGB(1.3 * k, 0.12 * k, 0.06 * k);
  }
  // ---- texts + hand prints: placed at 03:00, then they only move/change/vanish while nobody is looking
  for (const d of N.dec) {
    if (!d.placed) { d.placed = true; d.hidden = d.kind === 'hand' ? 0 : (NRAND() < 0.2 ? 1 : 0); placeDecal(d, d.id < 3 ? ['back'] : ['back', 'left', 'right', 'front']); }
    const vis = inView(d.m.position);
    if (vis) d.seen = t;
    else if (t - d.seen > 0.7 && t - (d.changed || 0) > 1.2) {
      d.changed = t;
      if (NRAND() < 0.55) { d.hidden = d.hidden && NRAND() < 0.5 ? 1 : 0; placeDecal(d, ['back', 'left', 'right', 'front'], true); }
      else d.hidden = d.hidden ? 0 : (NRAND() < 0.35 ? 1 : 0);
      d.seen = t;
    }
    d.m.visible = !d.hidden;
    const pulse = d.kind === 'text' ? (W.calm ? 0.9 : 0.8 + 0.2 * Math.sin(t * 1.3 + d.id)) : 0.75;
    d.m.material.color.setRGB(0.9 * pulse, 0.07 * pulse, 0.05 * pulse);
  }
  // ---- eyes open in the dark, blink, follow the player a little, close and move on
  for (const e of N.eyes) {
    const a = t - e.t0;
    if (e.ph === 'wait') { if (a > e.wait) { const free = EYE_SPOTS.filter(p => !N.eyes.some(o => o.spot === p)); e.spot = pick(free); e.base = V3(...e.spot); e.ph = 'open'; e.t0 = t; e.life = 3 + NRAND() * 6; e.m.visible = true; } continue; }
    let open = 1;
    const eo = W.calm ? 1.2 : 0.35;
    if (e.ph === 'open') { open = clamp(a / eo, 0, 1); if (a > eo) { e.ph = 'stare'; e.t0 = t; } }
    else if (e.ph === 'stare') { open = !W.calm && (a % 3.1) < 0.12 ? 0.1 : 1; if (a > e.life) { e.ph = 'close'; e.t0 = t; } }
    else { open = 1 - clamp(a / (W.calm ? 1 : 0.3), 0, 1); if (a > (W.calm ? 1 : 0.3)) { e.ph = 'wait'; e.t0 = t; e.wait = 1 + NRAND() * 5; e.spot = null; e.m.visible = false; continue; } }
    const toCam = camera.position.clone().sub(e.base); toCam.y = 0; toCam.normalize();
    e.m.position.copy(e.base).addScaledVector(V3(-toCam.z, 0, toCam.x), clamp((camera.position.x - e.base.x) * 0.04, -0.12, 0.12));
    e.m.quaternion.copy(camQ); e.m.scale.set(1, Math.max(0.05, open), 1);
    e.m.material.color.setRGB(3.2, 0.25, 0.12);
  }
  // ---- shadow people walk along the back wall now and then
  for (const s of N.shades) {
    const a = t - s.t0;
    if (a > s.dur + s.wait) { s.t0 = t; s.wait = 5 + NRAND() * 10; s.dur = 7 + NRAND() * 6; s.dir = NRAND() < 0.5 ? -1 : 1; s.x0 = 2 + NRAND() * 1.5; s.z = -9.7 + NRAND() * 0.4; }
    const u = a / s.dur;
    if (u >= 0 && u <= 1) { s.m.visible = true; s.m.position.set(s.x0 + s.dir * (u - 0.5) * 4.5, Math.sin(u * 40) * 0.015, s.z); s.m.material.opacity = Math.sin(u * Math.PI) * 0.75; }
    else s.m.visible = false;
  }
  // ---- mist
  for (const f of N.fog) { f.t.offset.x += f.sp * dt * f.dir; f.t.offset.y += f.sp * 0.6 * dt; f.m.material.opacity = 0.32 * N.k; }
  // ---- marquees on the other machines get garbled one by one
  if (t - (N.lastMarq || 0) > (W.calm ? 6 : 0.6) && L.bgCabs) { N.lastMarq = t; garbleMarquee(pick(L.bgCabs)); }
}
// decals: above the machines on the back wall, at eye height and up on the side walls; never on top of each other
function decalSlot(kinds) {
  const sl = nightSlot(kinds);
  if (sl.ry === 0) sl.p.y = 2.15 + NRAND() * 1.1; else sl.p.y = 1.3 + NRAND() * 1.7;
  return sl;
}
function placeDecal(d, kinds, unseen) {
  const gap = d.kind === 'text' ? 2.2 : 0.7; let ok = false;
  for (let tries = 0; tries < 24; tries++) {
    const sl = decalSlot(kinds);
    if (N.dec.some(o => o !== d && o.placed && o.m.position.distanceTo(sl.p) < (o.kind === 'text' || d.kind === 'text' ? 2.2 : gap))) continue;
    d.m.position.copy(sl.p).addScaledVector(V3(Math.sin(sl.ry), 0, Math.cos(sl.ry)), 0.025); d.m.rotation.set(0, sl.ry, (NRAND() - 0.5) * (d.kind === 'hand' ? 1.2 : 0.18));
    ok = true;
    if (!unseen || !N.fr || !inView(d.m.position)) break;
  }
  if (!ok) { d.hidden = 1; d.m.position.set(0, -50, 0); return; }
  if (d.kind === 'text') { d.text = nightText(d.text); scrawl(d.c, d.text, d.id * 77 + ((clock.t * 1000) | 0)); d.t.needsUpdate = true; }
}

// ============================================================
//  STREET (thrown out)
// ============================================================
function buildStreet() {
  const s = new THREE.Scene(); s.fog = new THREE.FogExp2(0x0a0c1e, 0.06); s.background = new THREE.Color(0x070818);
  const S = {}; L.street = S;
  const road = new THREE.Mesh(planeUV(30, 10, 2), std({ map: T.asphalt, roughness: 0.18, metalness: 0.2 })); road.rotation.x = -Math.PI / 2; road.position.set(0, -0.15, 5.5); road.receiveShadow = true; s.add(road);
  const walk = new THREE.Mesh(planeUV(30, 3, 2), std({ map: T.pave, roughness: 0.5 })); walk.rotation.x = -Math.PI / 2; walk.position.set(0, 0, 1.5); walk.receiveShadow = true; s.add(walk);
  const curb = box(30, 0.15, 0.2, std({ color: 0x55556a })); curb.position.set(0, -0.075, 3.0); s.add(curb);
  for (let i = -6; i <= 6; i++) { const m = box(1.2, 0.01, 0.12, std({ color: 0xd8c84a, emissive: 0x332a00 })); m.position.set(i * 2.4, -0.145, 6.5); s.add(m); }
  const facade = new THREE.Mesh(planeUV(30, 9, 2), std({ map: T.brickRed.map, normalMap: T.brickRed.normal, roughness: 0.85 })); facade.position.set(0, 4.5, 0); facade.receiveShadow = true; s.add(facade);
  // door (lit from inside)
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb85a).multiplyScalar(0.95) })); door.position.set(0, 1.15, 0.01); s.add(door);
  const frame = box(1.7, 0.15, 0.2, std({ color: 0x1a0e18 })); frame.position.set(0, 2.38, 0.08); s.add(frame);
  S.dmFill = new THREE.PointLight(0x8aa0ff, 1.2, 6, 2); S.dmFill.position.set(0.6, 1.6, 2.6); s.add(S.dmFill);
  for (const x of [-0.78, 0.78]) { const f = box(0.15, 2.4, 0.2, std({ color: 0x1a0e18 })); f.position.set(x, 1.2, 0.08); s.add(f); }
  S.doorLight = new THREE.PointLight(0xffb060, 2.6, 7, 2); S.doorLight.position.set(0, 0.6, 1.4); s.add(S.doorLight);
  // windows glowing with arcade colors
  for (const x of [-3.2, 3.2]) {
    const c = cv(32, 24); const t = tex(c, { clamp: true, nomip: true });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.3), std({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1.5 })); win.position.set(x, 1.6, 0.01); s.add(win);
    ANIM.push(tt => { if (cur !== street) return; if (W.calm) tt = 1; const f = Math.floor(tt * 4); for (let y = 0; y < 24; y++) { c.x.fillStyle = `hsl(${(x > 0 ? 180 : 300) + Math.sin(tt + y * 0.2) * 30},70%,${12 + (y > 14 ? 6 : 0)}%)`; c.x.fillRect(0, y, 32, 1); } for (let i = 0; i < 3; i++) { c.x.fillStyle = '#05030a'; c.x.fillRect(3 + i * 10, 8, 6, 16); c.x.fillStyle = `hsl(${(f * 40 + i * 90) % 360},90%,60%)`; c.x.fillRect(4 + i * 10, 9, 4, 3); } c.x.fillStyle = '#05030a'; c.x.fillRect(15, 0, 2, 24); c.x.fillRect(0, 11, 32, 1); t.needsUpdate = true; });
    const sill = box(2.0, 0.08, 0.15, std({ color: 0x2a1a22 })); sill.position.set(x, 0.92, 0.07); s.add(sill);
  }
  // sign
  {
    const P = SPR(), c = cv(80, 22); P.pxText(c.x, 'ARCADE', 4, 3, '#ffd0ee', 3);
    const t = tex(c, { clamp: true, nomip: true });
    const back = box(4.4, 1.3, 0.15, std({ color: 0x12081c, roughness: 0.4 })); back.position.set(0, 3.05, 0.1); s.add(back);
    S.sign = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.1), glowMat(t, 3.4)); S.sign.position.set(0, 3.05, 0.19); s.add(S.sign);
    S.signLight = new THREE.PointLight(0xff3caa, 4, 6, 2); S.signLight.position.set(0, 2.9, 1.2); s.add(S.signLight);
  }
  // street lamp
  {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 4.2, 8), std({ color: 0x1a1a22, metalness: 0.6, roughness: 0.4 })); pole.position.set(-3.6, 2.1, 2.6); s.add(pole); pole.castShadow = true;
    const arm = box(0.9, 0.06, 0.06, std({ color: 0x1a1a22 })); arm.position.set(-3.2, 4.15, 2.6); s.add(arm);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.2, 10, 1, true), std({ color: 0x22222a, side: THREE.DoubleSide })); head.position.set(-2.8, 4.05, 2.6); s.add(head);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), glowMat(null, 5, 0xfff0c0)); bulb.material.transparent = false; bulb.position.set(-2.8, 3.97, 2.6); s.add(bulb);
    const l = new THREE.SpotLight(0xffe8b0, 30, 10, 0.75, 0.5, 2); l.position.set(-2.8, 3.95, 2.6); l.target.position.set(-2.4, 0, 2.2); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0005; s.add(l); s.add(l.target);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.9, 24, 1, true), shaftMat(0xffe8b0)); cone.material.uniforms.uI.value = 0.12; cone.position.set(-2.7, 2.0, 2.5); s.add(cone);
  }
  // trash cans
  S.cans = [];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group(); g.position.set(2.4 + i * 0.7, 0, 1.2); s.add(g);
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.85, 14, 1, true), std({ map: T.metal, metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide })); can.position.y = 0.425; can.castShadow = true; g.add(can);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 14), std({ map: T.metal, metalness: 0.6, roughness: 0.3 })); lid.position.y = 0.88; lid.castShadow = true; g.add(lid);
    S.cans.push({ g, lid });
  }
  // characters
  const P = SPR();
  S.dmS = P.mk(84, 160); S.dm = spriteMesh(S.dmS, 84 * 0.0142, 160 * 0.0142, 5 * 0.0142); S.dm.position.set(0, 0, 0.35); s.add(S.dm);
  S.plS = P.mk(30, 44); S.pl = spriteMesh(S.plS, 0.6, 0.88, 0); S.pl.geometry.translate(0, -0.44, 0); s.add(S.pl);
  S.starS = P.mk(48, 16); const st = tex(S.starS, { clamp: true, nomip: true });
  S.stars = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.2), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false })); S.stars.userData.t = st; s.add(S.stars);
  // rain
  const N = 700, pos = new Float32Array(N * 6), vel = [];
  for (let i = 0; i < N; i++) { const x = (Math.random() - 0.5) * 14, y = Math.random() * 6, z = Math.random() * 7 + 0.2; pos.set([x, y, z, x - 0.02, y + 0.25, z], i * 6); vel.push(6 + Math.random() * 3); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x8aa0d0, transparent: true, opacity: 0.35 })); s.add(rain);
  ANIM.push((t, dt) => { if (cur !== street) return; const p = rg.attributes.position.array; for (let i = 0; i < N; i++) { let y = p[i * 6 + 1] - vel[i] * dt; if (y < -0.1) y += 6; p[i * 6 + 1] = y; p[i * 6 + 4] = y + 0.25; } rg.attributes.position.needsUpdate = true; });
  s.add(new THREE.HemisphereLight(0x3a4a8a, 0x0a0a14, 0.5));
  return s;
}

// ============================================================
//  POST-PROCESSING
// ============================================================
const FSV = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
function makePost() {
  quadScene = new THREE.Scene(); quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quadScene.add(quad);
  const rt = (w, h, depth) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: !!depth, depthTexture: depth ? new THREE.DepthTexture(w, h) : undefined });
  rtScene = rt(iw, ih, true); rtDof = rt(iw, ih);
  for (let i = 0; i < 3; i++) { rtB.push(rt(8, 8)); rtT.push(rt(8, 8)); }
  M.dof = new THREE.ShaderMaterial({
    uniforms: { tC: { value: null }, tD: { value: null }, uRes: { value: new THREE.Vector2() }, uFocus: { value: 1.1 }, uRange: { value: 0.6 }, uMaxR: { value: 5 }, uNear: { value: 0.05 }, uFar: { value: 60 } },
    vertexShader: FSV, fragmentShader: `
      uniform sampler2D tC, tD; uniform vec2 uRes; uniform float uFocus, uRange, uMaxR, uNear, uFar; varying vec2 vUv;
      float lin(float d){ return (uNear*uFar)/(uFar - d*(uFar-uNear)); }
      float coc(float z){ return clamp(abs(z-uFocus)/(uRange*max(z,0.2)) - 0.12, 0., 1.); }
      void main(){
        float zc = lin(texture2D(tD,vUv).x), cc = coc(zc);
        vec3 acc = texture2D(tC,vUv).rgb; float tot = 1.;
        if (cc > 0.02 || true) {
          for (int i=0;i<28;i++){
            float fi=float(i)+0.5, r=sqrt(fi/28.), a=fi*2.39996;
            vec2 o = vec2(cos(a),sin(a))*r*uMaxR;
            vec2 suv = vUv + o/uRes;
            float zs = lin(texture2D(tD,suv).x), cs = coc(zs);
            float reach = (zs < zc ? max(cs, cc) : min(cs, cc)) * uMaxR;
            float w = clamp(reach - r*uMaxR + 1., 0., 1.);
            acc += texture2D(tC,suv).rgb*w; tot += w;
          }
        }
        gl_FragColor = vec4(acc/tot,1.);
      }` });
  M.bright = new THREE.ShaderMaterial({ uniforms: { tC: { value: null }, uTh: { value: 1.15 } }, vertexShader: FSV, fragmentShader: `uniform sampler2D tC; uniform float uTh; varying vec2 vUv; void main(){ vec3 c=texture2D(tC,vUv).rgb; float l=max(c.r,max(c.g,c.b)); float k=smoothstep(uTh, uTh+0.6, l); gl_FragColor=vec4(c*k,1.); }` });
  M.blur = new THREE.ShaderMaterial({ uniforms: { tC: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: FSV, fragmentShader: `uniform sampler2D tC; uniform vec2 uDir; varying vec2 vUv; void main(){ vec3 c=texture2D(tC,vUv).rgb*0.227; c+=texture2D(tC,vUv+uDir*1.385).rgb*0.316; c+=texture2D(tC,vUv-uDir*1.385).rgb*0.316; c+=texture2D(tC,vUv+uDir*3.23).rgb*0.07; c+=texture2D(tC,vUv-uDir*3.23).rgb*0.07; gl_FragColor=vec4(c,1.); }` });
  M.copy = new THREE.ShaderMaterial({ uniforms: { tC: { value: null } }, vertexShader: FSV, fragmentShader: `uniform sampler2D tC; varying vec2 vUv; void main(){ gl_FragColor=vec4(texture2D(tC,vUv).rgb,1.); }` });
  M.final = new THREE.ShaderMaterial({
    uniforms: { tC: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, uRes: { value: new THREE.Vector2() }, uBloom: { value: 0.5 }, uExp: { value: 1.25 }, uFlash: { value: 0 }, uFlashC: { value: new THREE.Color(1, 1, 1) }, uFade: { value: 1 }, uT: { value: 0 }, uCA: { value: 0.7 }, uNight: { value: 0 }, uGlitch: { value: 0 } },
    vertexShader: FSV, fragmentShader: `
      uniform sampler2D tC,tB0,tB1,tB2; uniform vec2 uRes; uniform float uBloom,uExp,uFlash,uFade,uT,uCA,uNight,uGlitch; uniform vec3 uFlashC; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.,1.); }
      float bayer(vec2 p){ int x=int(mod(p.x,4.)), y=int(mod(p.y,4.)); int i=x+y*4;
        float m[16]; m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
        for(int k=0;k<16;k++){ if(k==i) return m[k]/16.; } return 0.; }
      void main(){
        vec2 d = (vUv-0.5); float r2 = dot(d,d);
        // night: the room breathes (slow radial swell + a warp), and now and then a glitch tears lines sideways
        vec2 uv = vUv + d*sin(uT*0.55)*0.014*uNight + vec2(sin(vUv.y*9.+uT*0.8), cos(vUv.x*7.+uT*0.6))*0.003*uNight;
        float band = step(0.8, fract(sin(floor(vUv.y*36.)*12.9898 + floor(uT*30.))*43758.5453));
        uv.x += band*uGlitch*0.05;
        vec2 off = d*r2*(uCA + uGlitch*6.)*8./uRes;
        vec3 c = vec3(texture2D(tC,uv+off).r, texture2D(tC,uv).g, texture2D(tC,uv-off).b);
        vec3 b = texture2D(tB0,uv).rgb*0.55 + texture2D(tB1,uv).rgb*0.8 + texture2D(tB2,uv).rgb*1.1;
        c += b*uBloom;
        c = aces(c*uExp);
        float l = dot(c, vec3(0.299,0.587,0.114));
        c = mix(c, c*vec3(0.82,0.95,1.22), (1.-l)*0.35);
        c = mix(c, c*vec3(1.12,1.0,0.86), smoothstep(0.4,1.,l)*0.3);
        c = pow(c, vec3(1./2.2));
        c *= 1. - smoothstep(0.25, 0.9, r2*2.2)*0.5;
        float gl = dot(c, vec3(0.299,0.587,0.114));
        c = mix(c, vec3(gl)*vec3(1.25,0.55,0.5) + c*vec3(0.25,0.,0.), uNight*0.65);
        c *= 1. - smoothstep(0.05, 0.6, r2*2.2)*0.55*uNight;
        c = mix(c, uFlashC, uFlash);
        c *= uFade;
        c += (bayer(gl_FragCoord.xy)-0.5)/48.;
        c = floor(c*48.+0.5)/48.;
        gl_FragColor = vec4(c,1.);
      }` });
}
function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); }
function resizeTargets() {
  rtScene.setSize(iw, ih); rtDof.setSize(iw, ih);
  let w = iw, h = ih; for (let i = 0; i < 3; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); rtB[i].setSize(w, h); rtT[i].setSize(w, h); }
  M.dof.uniforms.uRes.value.set(iw, ih); M.final.uniforms.uRes.value.set(iw, ih);
}

// ============================================================
//  CAMERA + SCREEN MAPPING
// ============================================================
const CAM = { pos: V3(), look: V3(), focus: 1.1, k: 0, mode: 'screen', shake: 0, mx: 0, my: 0, sx: 0, sy: 0 };
function screenCam() {
  const u = L.cab.userData, c = u.mid.clone(), n = u.n.clone();
  return { pos: c.clone().addScaledVector(n, 1.3).add(V3(0, 0.02, 0)), look: c.clone().add(V3(0, 0.1, 0)), focus: 1.3 };
}
function rickCam() {
  const head = C.rk.localToWorld(V3(0.08, 1.62, 0));
  return { pos: head.clone().add(V3(-0.62, -0.2, 1.6)), look: head.clone().add(V3(-0.3, -0.38, 0)), focus: 1.75 };
}
const SC = { corners: [V3(), V3(), V3(), V3()] };
W.screenCorners = screenCorners;
function screenCorners() {
  const u = L.cab.userData, up = V3(0, u.n.z, -u.n.y), c = u.mid.clone().addScaledVector(u.n, 0.006), hw = 0.31, hh = 0.31 / 1.45;
  SC.corners[0].copy(c).addScaledVector(up, hh).x -= hw;
  SC.corners[1].copy(c).addScaledVector(up, hh).x += hw;
  SC.corners[2].copy(c).addScaledVector(up, -hh).x -= hw;
  SC.corners[3].copy(c).addScaledVector(up, -hh).x += hw;
  return SC.corners.map(v => W.project(v));
}
W.project = (v) => {
  const p = v.clone().project(camera);
  return { x: W.ox + (p.x * 0.5 + 0.5) * iw * px, y: W.oy + (-p.y * 0.5 + 0.5) * ih * px, z: p.z, vis: p.z < 1 };
};
W.headPos = (who) => {
  if (who === 'doorman') return W.project(C.dm.localToWorld(V3(0, 2.02, 0)));   // top of his head
  if (who === 'rickard') return W.project(C.rk.localToWorld(V3(0.0, 1.9, 0)));
  if (who === 'hand') return W.project(C.rk.localToWorld(V3(0.33, 1.15, 0)));
};

// ============================================================
//  PUBLIC API
// ============================================================
W.init = (cnv) => {
  canvas = cnv;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  makeTextures(); makeScreens(); drawScreens(0);
  hall = buildHall(); buildCharacters(hall); buildVisitor(hall); buildNight(hall); street = buildStreet(); cur = hall;
  camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.05, 60);
  makePost(); W.resize();
  // a soft reflection probe so glossy floors and metal pick up the neon
  try {
    const pm = new THREE.PMREMGenerator(renderer);
    const sc = screenCam(); camera.position.copy(sc.pos); camera.lookAt(sc.look);
    const env = pm.fromScene(hall, 0.02, 0.1, 40).texture; hall.environment = env; hall.environmentIntensity = 0.45;
    street.environment = env; street.environmentIntensity = 0.2; pm.dispose();
  } catch (e) { }
  const sc = screenCam(); CAM.pos.copy(sc.pos); CAM.look.copy(sc.look);
};
W.resize = () => {
  const w = innerWidth, h = innerHeight;
  px = Math.max(2, Math.round(h / 340));
  iw = Math.ceil(w / px); ih = Math.ceil(h / px);
  renderer.setSize(iw, ih, false);
  canvas.style.width = iw * px + 'px'; canvas.style.height = ih * px + 'px';
  W.ox = Math.floor((w - iw * px) / 2); W.oy = Math.floor((h - ih * px) / 2);
  canvas.style.left = W.ox + 'px'; canvas.style.top = W.oy + 'px';
  const asp = iw / ih, hf = 64 * Math.PI / 180;
  camera.aspect = asp; camera.fov = Math.max(34, 2 * Math.atan(Math.tan(hf / 2) / asp) * 180 / Math.PI); camera.updateProjectionMatrix();
  if (rtScene) resizeTargets();
  W.px = px; W.iw = iw; W.ih = ih;
};
W.setFocus = (m) => { CAM.mode = m; };
// ---- director mode (trailer): scripted camera moves, absolute or around a (moving) character
W.cine = (spec) => { CAM.cine = spec ? Object.assign({ t0: clock.t }, spec) : null; };
function cineTarget(name) {
  if (name === 'doorman') return C.dm.position.clone().add(V3(0, 1.95, 0));
  if (name === 'rickard') return C.rk.localToWorld(V3(0.05, 1.55, 0));
  if (name === 'visitor') return VIS.m.position.clone().add(V3(0, 1.75, 0));
  if (name === 'screen') return L.cab.userData.mid.clone();
  if (name === 'crowd') { const g = C.npcs.filter(n => n.gathered && (!n.custom || n.active)); if (!g.length) return V3(1.5, 1.3, -2.5); const v = V3(); g.forEach(n => v.add(V3(n.x, 1.3, n.z))); return v.multiplyScalar(1 / g.length); }
  return V3();
}
// how far the view is turned away from the game screen (0 = straight at it)
W.lookAway = () => cur !== hall || CAM.cine ? 1 : Math.max(Math.abs(CAM.sx), Math.abs(CAM.sy), CAM.k, A_charge());
const A_charge = () => (GS().charge >= 0 ? 1 : 0);
// a canvas copy of the DOM screen, shown on the 3D glass when the DOM screen is hidden
W.setMirror = (c) => {
  const t = tex(c, { clamp: true }); t.minFilter = THREE.LinearMipmapLinearFilter;
  for (const cab of Object.values(L.cabs)) { const m = cab.userData.scr.material; m.map = t; m.emissiveMap = t; m.color.set(0xffffff); m.emissive.set(0xffffff); m.emissiveIntensity = 0.95; m.needsUpdate = true; }
  W.mirrorTex = t;
};
// which course's machine stands in front of the player ('natverk' | 'krypto'); switched live
W.setCourse = (c) => {
  const cab = L.cabs[c] || L.cabs.natverk;
  for (const k in L.cabs) L.cabs[k].visible = L.cabs[k] === cab;
  L.cab = cab; W.course = cab.userData.kind;
  if (L.scrBase) L.scrBase.set(cab.userData.kind === 'krypto' ? 0x7aa8b0 : 0x6fa8ff);
  lastSpriteF = -1;
};
W.mirrorDirty = () => { if (W.mirrorTex) W.mirrorTex.needsUpdate = true; };
// demo/test helper: send the named crowd members (e.g. the cameos) to watch the player
W.forceGather = (names) => {
  const front = SPOTS.gather.filter(p => p.x < 0).sort((a, b) => Math.hypot(a.x + 1.7, a.z + 2.0) - Math.hypot(b.x + 1.7, b.z + 2.0));
  let k = 0;
  for (const n of C.npcs) if (n.custom && names.includes(n.custom) && n.active) { const sp = front.find(p => !p.busy); if (sp) { n.gathered = true; goTo(n, sp, 'gather'); k++; } }
};
const AF = { rc: new THREE.Raycaster(), list: null };
function autoFocus(def) {
  if (CAM.mode === 'rickard') return def;
  if (!AF.list) { AF.list = []; hall.traverse(o => { if (o.isMesh && !(o.material.isShaderMaterial) && !(o.material.transparent && !o.material.alphaTest)) AF.list.push(o); }); }
  AF.rc.setFromCamera(new THREE.Vector2(CAM.px || 0, -(CAM.py || 0)), camera); AF.rc.far = 40;
  const hits = AF.rc.intersectObjects(AF.list, false);
  for (const h of hits) {
    if (!h.object.visible) continue;
    const sc = h.object.userData.sc;
    if (sc && h.uv) { const u = Math.floor(h.uv.x * sc.w), v = Math.floor((1 - h.uv.y) * sc.h); if (sc.x.getImageData(clamp(u, 0, sc.w - 1), clamp(v, 0, sc.h - 1), 1, 1).data[3] < 40) continue; }
    return clamp(h.distance, 0.6, 14);
  }
  return 8;
}
// how blurry the (DOM) game screen should look, in CSS pixels
W.screenBlur = () => { const d = 1.3, r = M.dof.uniforms.uRange.value; const coc = clamp(Math.abs(d - CAM.focus) / (r * d) - 0.12, 0, 1); return coc * M.dof.uniforms.uMaxR.value * px * 0.8; };
// calm mode (setting "Lugnt läge"): nothing blinks, flickers, flashes or shakes; light levels hold steady
W.calm = false;
W.setCalm = (on) => { W.calm = !!on; calmScr = ''; if (on) { CAM.shake = 0; M.final && (M.final.uniforms.uFlash.value = 0); } };
W.shake = (a) => { if (W.calm) return; CAM.shake = Math.max(CAM.shake, a); };
W.mouse = (x, y) => { CAM.mx = x; CAM.my = y; };
W.pointer = (x, y) => { CAM.px = x; CAM.py = y; };
W.flash = (col, k) => { if (W.calm) return; M.final.uniforms.uFlashC.value.set(col); M.final.uniforms.uFlash.value = k; };
W.outside = (on) => { cur = on ? street : hall; };
W.isOutside = () => cur === street;
W.pick = (cx, cy) => {
  if (cur !== hall) return null;
  const x = ((cx - W.ox) / (iw * px)) * 2 - 1, y = -((cy - W.oy) / (ih * px)) * 2 + 1;
  const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(x, y), camera);
  const hit = rc.intersectObject(C.rk, false)[0];
  if (!hit || !hit.uv) return null;
  const s = C.rkS, u = Math.floor(hit.uv.x * s.w), v = Math.floor((1 - hit.uv.y) * s.h);
  const a = s.x.getImageData(clamp(u, 0, s.w - 1), clamp(v, 0, s.h - 1), 1, 1).data[3];
  return a > 40 ? 'rickard' : null;
};

let lastSpriteF = -1, calmScr = '';
W.frame = (t, dt) => {
  clock.t = t;
  const A = GS();
  for (const f of ANIM) f(t, dt);
  if (cur === hall) frameHall(t, dt, A); else frameStreet(t, dt, A);
  // ---- render pipeline
  M.dof.uniforms.uNear.value = camera.near; M.dof.uniforms.uFar.value = camera.far;
  const nScaled = nightPre();
  renderer.setRenderTarget(rtScene); renderer.render(cur, camera);
  if (nScaled) nightPost();
  M.dof.uniforms.tC.value = rtScene.texture; M.dof.uniforms.tD.value = rtScene.depthTexture; pass(M.dof, rtDof);
  M.bright.uniforms.tC.value = rtDof.texture; pass(M.bright, rtB[0]);
  for (let i = 0; i < 3; i++) {
    if (i > 0) { M.copy.uniforms.tC.value = rtB[i - 1].texture; pass(M.copy, rtB[i]); }
    const w = rtB[i].width, h = rtB[i].height;
    M.blur.uniforms.tC.value = rtB[i].texture; M.blur.uniforms.uDir.value.set(1 / w, 0); pass(M.blur, rtT[i]);
    M.blur.uniforms.tC.value = rtT[i].texture; M.blur.uniforms.uDir.value.set(0, 1 / h); pass(M.blur, rtB[i]);
  }
  const F = M.final.uniforms;
  F.tC.value = rtDof.texture; F.tB0.value = rtB[0].texture; F.tB1.value = rtB[1].texture; F.tB2.value = rtB[2].texture; F.uT.value = t;
  F.uFlash.value = Math.max(0, F.uFlash.value - dt * 1.8);
  pass(M.final, null);
};

function frameHall(t, dt, A) {
  // ---- camera
  const want = CAM.mode === 'rickard' ? rickCam() : screenCam();
  CAM.k = clamp(CAM.k + (CAM.mode === 'rickard' ? dt : -dt) / 0.8, 0, 1);
  const sc = screenCam(), rk = rickCam(), k = smooth(CAM.k);
  const pos = sc.pos.clone().lerp(rk.pos, k), look = sc.look.clone().lerp(rk.look, k);
  const par = (1 - k) * (A.camOn ? 1 : 0) * (A.camFreeze ? 0 : 1);
  // first-person look: a calm dead zone in the middle (reading), turn the head towards the edges
  const dz = v => Math.sign(v) * Math.pow(Math.min(1, Math.abs(v)), 1.25);   // the game passes 0 while the pointer is over the screen
  CAM.sx += ((dz(CAM.mx) * par) - CAM.sx) * Math.min(1, dt * 3.2); CAM.sy += ((dz(CAM.my) * par) - CAM.sy) * Math.min(1, dt * 3.2);
  const dir = look.clone().sub(pos), right = V3().crossVectors(dir, V3(0, 1, 0)).normalize();
  const away = Math.min(1, Math.max(Math.abs(CAM.sx), Math.abs(CAM.sy)) * 8);
  dir.applyAxisAngle(V3(0, 1, 0), -CAM.sx * 0.62 + Math.sin(t * 0.23) * 0.006 * par * away);
  dir.applyAxisAngle(right, -CAM.sy * 0.3 + Math.sin(t * 0.37) * 0.004 * par * away);
  look.copy(pos).add(dir);
  if (CAM.shake > 0) { pos.x += (Math.random() - 0.5) * CAM.shake * 0.04; pos.y += (Math.random() - 0.5) * CAM.shake * 0.03; CAM.shake = Math.max(0, CAM.shake - dt * 3); }
  if (CAM.cine) {
    const c = CAM.cine, u = smooth(clamp((t - c.t0) / c.dur, 0, 1)), base = c.around ? cineTarget(c.around) : V3();
    pos.copy(base).add(V3(...c.from).lerp(V3(...c.to), u));
    look.copy(base).add(V3(...c.look).lerp(V3(...(c.lookTo || c.look)), u));
  }
  // the doorman charging the camera (at night: faster, straight into your face)
  let chargeU = -1;
  if (A.charge >= 0) {
    chargeU = clamp((t - A.charge) / (A.nightCharge ? 0.95 : 1.5), 0, 1);
    pos.x += (Math.random() - 0.5) * 0.02 * chargeU; pos.y += (Math.random() - 0.5) * 0.02 * chargeU;
  }
  camera.position.copy(pos); camera.lookAt(look);
  if (t - (CAM.afT || 0) > 0.08) { CAM.afT = t; CAM.afTarget = autoFocus(sc.focus); }
  const wantF = CAM.cine ? (CAM.cine.focus || pos.distanceTo(look)) : lerp(CAM.afTarget || sc.focus, rk.focus, k);
  CAM.focus += (wantF - CAM.focus) * Math.min(1, dt * (CAM.cine ? 12 : 4.5));
  M.dof.uniforms.uFocus.value = CAM.focus;
  M.dof.uniforms.uRange.value = 2.2; M.dof.uniforms.uMaxR.value = 2.2;
  M.final.uniforms.uFade.value = 1;
  // ---- lights + neon flicker
  const CA = W.calm, fl = !CA && (Math.sin(t * 31) > 0.985 || Math.sin(t * 7.3) > 0.995) ? 0.35 : 1;
  L.neonL.intensity = 9 * (CA ? 0.92 : 0.85 + 0.15 * Math.sin(t * 2.3)) * fl; L.tubeM.material.color.setRGB(4 * fl, 0.94 * fl, 2.67 * fl);
  L.neonR.intensity = 9 * (CA ? 0.95 : 0.9 + 0.1 * Math.sin(t * 1.7 + 2));
  L.signArcade.material.color.setScalar(!CA && Math.sin(t * 40) > 0.97 && Math.floor(t * 0.7) % 5 === 0 ? 0.8 : 3.2);
  // screen glow follows the quiz feedback
  const gk = !CA && A.glow && t - A.glowT < 0.9 ? 1 - (t - A.glowT) / 0.9 : 0;
  const base = L.scrBase || (L.scrBase = new THREE.Color(W.course === 'krypto' ? 0x7aa8b0 : 0x6fa8ff)), gc = new THREE.Color(A.glow || '#ffffff');
  L.scrLight.color.copy(base).lerp(gc, gk); L.scrLight.intensity = A.screenOff ? 0.15 : 1.4 + gk * 3;
  const sm = L.cab.userData.scr.material; if (sm.emissiveMap) { sm.emissive.set(0xffffff).lerp(gc, gk * 0.5); sm.emissiveIntensity = A.screenOff ? 0.02 : 0.95; } else sm.emissive.copy(new THREE.Color(0x0a1630)).lerp(gc, gk * 0.6);
  // music-reactive speakers
  const lv = CA ? 0 : A.musicLevel || 0;
  for (const s of L.speakers) { s.cone.scale.setScalar(1 + lv * 0.25); s.tw.scale.setScalar(1 + lv * 0.12); }
  // ---- player cabinet: buttons, joystick, marquee
  const ud = L.cab.userData;
  ud.buttons.forEach((b, i) => { const pt = t - A.btnT[i], dn = pt >= 0 && pt < 0.3; b.mesh.position.copy(b.base).addScaledVector(b.n, dn ? -0.009 : 0); b.mesh.material.emissiveIntensity = dn ? 2.2 : 0.25; });
  const jt = t - A.joyT, jd = jt >= 0 && jt < 0.25 ? A.joyDir : 0;
  ud.joy.rotation.z = -jd * 0.35 + Math.sin(t * 0.9) * 0.02;
  if (Math.floor(t * 12) !== lastSpriteF) (ud.kind === 'krypto' ? drawMarqueeK : drawMarquee)(t, A);
  for (const [i, wh] of (ud.wheels || []).entries()) wh.rotation.z = (i ? -1 : 1) * (t * 0.25 + (t - A.marqT < 1.6 ? (t - A.marqT) * 2.5 : 0));
  if (ud.glow) ud.glow.intensity = (A.screenOff ? 0.08 : 0.25) * (!CA && Math.sin(t * 31) > 0.99 ? 0.4 : 1);
  if (CA) { const key = N.on && N.k > 0.8 ? 'n' : 'd'; if (key !== calmScr) { calmScr = key; drawScreens(2.35); } }
  else if (Math.floor(t * 10) !== Math.floor((t - dt) * 10)) drawScreens(t);
  // ---- characters (sprites redrawn at 12 fps for pixel-art cadence)
  const f = Math.floor(t * 12), redraw = f !== lastSpriteF; lastSpriteF = f;
  if (redraw) {
    SPR().doorman(C.dmS, t, { lvl: chargeU >= 0 ? 5 : N.on ? Math.min(A.lvl, 1) : A.lvl, reactT: N.on ? -9 : A.reactT, nodT: N.on ? -9 : A.nodT }); C.dm.userData.tex.needsUpdate = true;
    SPR().rickard(C.rkS, t, { mode: A.rick, grinT: A.rickGrinT, hover: A.rickHover }); C.rk.userData.tex.needsUpdate = true;
  }
  // at night the doorman and Rickard glide over and stand right next to the screen
  const nk = N.on ? 1 : 0;
  N.dmK = clamp((N.dmK || 0) + (nk ? dt / 5 : -dt / 2.5), 0, 1); const dk = smooth(N.dmK);
  const dmBase = C.dmBase.clone().lerp(N_DM, dk);
  C.rkPivot.position.copy(V3(1.98, 0, -2.15).lerp(N_RK, dk));
  if (A.nightCharge && chargeU >= 0) {
    const e = chargeU * chargeU * chargeU, fw = V3(); camera.getWorldDirection(fw);
    const tgt = camera.position.clone().addScaledVector(fw, 0.32).add(V3(0, -1.86, 0));
    C.dm.position.copy(dmBase).lerp(tgt, e); C.dm.position.y += Math.abs(Math.sin(chargeU * 30)) * 0.05 * (1 - chargeU);
    W.shake(0.3 + chargeU);
  } else if (chargeU >= 0) {
    const e = chargeU * chargeU, tgt = camera.position.clone().add(V3(0, -1.75, -0.55));
    C.dm.position.copy(C.dmBase).lerp(tgt, e); C.dm.position.y = Math.abs(Math.sin(chargeU * 22)) * 0.08 * (1 - chargeU) + C.dm.position.y;
    if (!W.calm) M.final.uniforms.uFlash.value = Math.max(M.final.uniforms.uFlash.value, chargeU > 0.85 ? (chargeU - 0.85) / 0.15 : 0);
    M.final.uniforms.uFlashC.value.set(0xffffff);
  } else C.dm.position.copy(dmBase);
  C.dm.visible = !A.hideDoorman;
  C.dm.rotation.y = Math.atan2(camera.position.x - C.dm.position.x, camera.position.z - C.dm.position.z);
  C.rkPivot.rotation.y = Math.atan2(camera.position.x - C.rkPivot.position.x, camera.position.z - C.rkPivot.position.z) * 0.6;
  frameNight(t, dt);
  updateTalk(t);
  for (const n of C.npcs) if (!n.custom || n.active) updateNPC(n, t, dt, camera.position);
  updateVisitor(t, dt);
  // floating labels
  for (const lb of C.labels) {
    if (!lb.m.visible) continue;
    const a = t - lb.t0; if (a > 1.6 || !lb.npc) { lb.m.visible = false; continue; }
    lb.m.position.set(lb.npc.x, 1.95 * lb.npc.P.height + a * 0.35, lb.npc.z);
    lb.m.quaternion.copy(camera.quaternion); lb.m.material.opacity = a < 1.2 ? 1 : 1 - (a - 1.2) / 0.4;
  }
}
function drawMarquee(t, A) {
  const c = L.cab.userData.marqC, x = c.x, P = SPR(), fast = t - A.marqT < 1.6, W2 = c.w, H2 = c.h;
  x.fillStyle = '#12061a'; x.fillRect(0, 0, W2, H2);
  const g = x.createLinearGradient(0, 6, 0, H2 - 6); g.addColorStop(0, '#4a1240'); g.addColorStop(0.5, '#a0246e'); g.addColorStop(1, '#4a1a10');
  x.fillStyle = g; x.fillRect(4, 7, W2 - 8, H2 - 14);
  for (let i = 0; i < 14; i++) { x.fillStyle = 'rgba(255,200,240,.06)'; x.fillRect(8 + i * 18, 7, 6, H2 - 14); }
  const title = 'NÄTVERKSSÄKERHET', s3 = 3, w = P.pxW(title, s3), x0 = (W2 - w) >> 1, y0 = (H2 >> 1) - 7;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 3], [3, 3]]) P.pxText(x, title, x0 + dx, y0 + dy, '#2a0618', s3);
  P.pxText(x, title, x0, y0, '#ffe6f4', s3);
  x.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < w; i += 3) x.fillRect(x0 + i, y0 - 1, 1, 1);
  const stp = W.calm ? 0 : Math.floor(t * (fast ? 16 : 5));
  for (let i = 0; i < 42; i++) { x.fillStyle = (i + stp) % 3 === 0 ? '#fff7a8' : '#4a3010'; x.fillRect(4 + i * 6, 2, 3, 3); x.fillStyle = (i + stp + 1) % 3 === 0 ? '#fff7a8' : '#4a3010'; x.fillRect(4 + i * 6, H2 - 5, 3, 3); }
  L.cab.userData.marqT.needsUpdate = true;
  L.cab.userData.marq.emissiveIntensity = W.calm ? 0.95 : fast ? 1.4 : (Math.sin(t * 23) > 0.97 ? 0.65 : 0.95);
}
// KRYPTO ARCADE: green/gold, a lock and a key, a scrolling hex line and binary chaser lights
function drawMarqueeK(t, A) {
  const ud = L.cab.userData, c = ud.marqC, x = c.x, P = SPR(), fast = t - A.marqT < 1.6, W2 = c.w, H2 = c.h;
  x.fillStyle = '#061614'; x.fillRect(0, 0, W2, H2);
  const g = x.createLinearGradient(0, 7, 0, H2 - 7); g.addColorStop(0, '#123f3b'); g.addColorStop(0.5, '#1d5c55'); g.addColorStop(1, '#0b2a27');
  x.fillStyle = g; x.fillRect(4, 7, W2 - 8, H2 - 14);
  // scrolling hex dump behind the title
  const off = Math.floor(t * (fast ? 40 : 12));
  for (let row = 0; row < 3; row++) for (let i = 0; i < 42; i++) P.pxText(x, HEX[(i * 7 + row * 5 + Math.floor((off + i * 3) / 9)) & 15], 6 + ((i * 6 + off * (row & 1 ? 1 : -1)) % 246 + 246) % 246, 10 + row * 20, 'rgba(170,215,205,.07)');
  // KRYPTO (white-green) ARCADE (gold) on one line, like the other machine
  const s3 = 3, t1 = 'KRYPTO', t2 = 'ARCADE', w1 = P.pxW(t1, s3), gap = 4 * s3, w = w1 + gap + P.pxW(t2, s3), x0 = (W2 - w) >> 1, y0 = (H2 >> 1) - 9;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 3], [3, 3]]) { P.pxText(x, t1, x0 + dx, y0 + dy, '#04100f', s3); P.pxText(x, t2, x0 + w1 + gap + dx, y0 + dy, '#2a1a00', s3); }
  P.pxText(x, t1, x0, y0, '#cfe8e1', s3);
  P.pxText(x, t2, x0 + w1 + gap, y0, !W.calm && ((Math.floor(t * 2) & 1) || fast) ? '#d6b46a' : '#c9a45a', s3);
  x.fillStyle = 'rgba(255,255,255,.18)'; for (let i = 0; i < w; i += 3) x.fillRect(x0 + i, y0 - 1, 1, 1);
  // padlock (left, springs open on a right answer) and key (right)
  const px = (rows, ox, oy, cols, k) => rows.forEach((r, yy) => { for (let xx = 0; xx < r.length; xx++) if (r[xx] !== '0') { x.fillStyle = cols[r[xx]]; x.fillRect(ox + xx * k, oy + yy * k, k, k); } });
  const open = fast && (W.calm || (Math.floor(t * 6) & 1));
  px(open ? ['0011100', '0100010', '0000010', '1111111', '1112111', '1112111', '1111111'] : ['0011100', '0100010', '0100010', '1111111', '1112111', '1112111', '1111111'], 10, (H2 >> 1) - 10, { 1: '#c9a45a', 2: '#04100f' }, 3);
  px(['0111000000', '1000100000', '1000111111', '1000100101', '0111000101'], W2 - 10 - 10 * 3, (H2 >> 1) - 7, { 1: '#c9a45a' }, 3);
  // binary chaser lights along the edges
  const stp = W.calm ? 0 : Math.floor(t * (fast ? 16 : 5));
  for (let i = 0; i < 42; i++) { const on = ((i * 5 + stp) >> 1) & 1; x.fillStyle = on ? '#9fc7bd' : '#123f3b'; x.fillRect(4 + i * 6, 2, 3, 3); x.fillStyle = on ? '#2a1f0c' : '#b89a5a'; x.fillRect(4 + i * 6, H2 - 5, 3, 3); }
  ud.marqT.needsUpdate = true;
  ud.marq.emissiveIntensity = W.calm ? 0.62 : fast ? 0.9 : (Math.sin(t * 19) > 0.97 ? 0.45 : 0.62);
}
function frameStreet(t, dt, A) {
  const S = L.street, tt = t - A.outsideT0;
  camera.position.set(0.7 + Math.sin(t * 0.3) * 0.05, 1.5, 7.0); camera.lookAt(0.6, 1.55, 0.5);
  if (CAM.shake > 0) { camera.position.x += (Math.random() - 0.5) * CAM.shake * 0.06; CAM.shake = Math.max(0, CAM.shake - dt * 3); }
  M.dof.uniforms.uFocus.value = 6.6; M.dof.uniforms.uRange.value = 2.6; M.dof.uniforms.uMaxR.value = 2.2;
  M.final.uniforms.uFade.value = clamp(tt * 2.5, 0, 1);
  const fl = !W.calm && Math.sin(t * 29) > 0.93 ? 0.4 : 1; S.sign.material.color.setScalar(3.4 * fl); S.signLight.intensity = 6 * fl;
  const f = Math.floor(t * 12);
  if (f !== lastSpriteF) {
    lastSpriteF = f;
    SPR().doorman(S.dmS, t, { lvl: tt > 2.2 ? 1 : 5, reactT: -9, nodT: -9 }); S.dm.userData.tex.needsUpdate = true;
    SPR().thrown(S.plS, t); S.pl.userData.tex.needsUpdate = true;
  }
  S.dm.rotation.y = Math.atan2(camera.position.x, camera.position.z - 0.35);
  // flight into the trash can
  const land = 1.55, can = S.cans[0];
  if (tt < 0.35) { S.pl.visible = true; S.pl.position.set(0, 1.2, 0.6); S.pl.rotation.set(0, 0, 0); }
  else if (tt < land) {
    const u = (tt - 0.35) / (land - 0.35);
    S.pl.visible = true; S.pl.position.set(lerp(0, 2.4, u), 1.2 + Math.sin(u * Math.PI) * 1.6 - u * 0.1, lerp(0.6, 1.2, u)); S.pl.rotation.set(0, 0, -u * Math.PI * 4);
  } else {
    S.pl.visible = true; S.pl.position.set(2.4, 1.05, 1.2); S.pl.rotation.set(0, 0, Math.PI);   // legs sticking up out of the can
    if (tt < land + 0.05) W.shake(1.2);
  }
  const lu = clamp((tt - land) / 0.9, 0, 1);
  can.lid.position.set(lu * 1.4, 0.88 + Math.sin(lu * Math.PI) * 1.2 - lu * 0.86, lu * 0.6); can.lid.rotation.set(lu * 6, 0, lu * 4);
  const sh = tt > land && tt < land + 0.5 ? Math.sin(tt * 60) * 0.06 : 0; can.g.rotation.z = sh;
  // dizzy stars
  S.stars.visible = tt > land;
  if (S.stars.visible) {
    const c = S.starS.x; c.clearRect(0, 0, 48, 16);
    for (let i = 0; i < 4; i++) { const a = t * 4 + i * Math.PI / 2, x = 24 + Math.cos(a) * 18, y = 8 + Math.sin(a) * 4; c.fillStyle = '#ffd23f'; c.fillRect(x - 1, y - 3, 3, 7); c.fillRect(x - 3, y - 1, 7, 3); }
    S.stars.userData.t.needsUpdate = true; S.stars.position.set(2.4, 1.5, 1.25); S.stars.quaternion.copy(camera.quaternion);
  }
}
export default W;
