// Procedural PBR texture library. Everything is painted on 2D canvases at load time.
// roughnessMap is ORM-style: R = ambient occlusion, G = roughness, B = tint mask.
import * as THREE from 'three';

// ---------------------------------------------------------------- basics
let seed = 1;
const reseed = (s) => { seed = s >>> 0 || 1; };
function rnd() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (a, b) => a + rnd() * (b - a);
const pick = (a) => a[(rnd() * a.length) | 0];
const c255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const rgb = (r, g, b) => `rgb(${c255(r)},${c255(g)},${c255(b)})`;
const rgba = (r, g, b, a) => `rgba(${c255(r)},${c255(g)},${c255(b)},${clamp01(a).toFixed(3)})`;
const col = (c, d = 0) => rgb(c[0] + d, c[1] + d, c[2] + d);
const gray = (v) => rgb(v, v, v);

function makeCanvas(w, h) {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
  c.width = w; c.height = h;
  return c;
}
const context = (c) => c.getContext('2d', { willReadFrequently: true });

// ---------------------------------------------------------------- tileable value noise
const noiseCache = new Map();
/** Periodic value noise in [-1,1]; size must be a power of two, cells divides size. */
function field(size, cells, salt = 0) {
  const key = `${size}:${cells}:${salt}`;
  let f = noiseCache.get(key);
  if (f) return f;
  const keep = seed;
  reseed(9001 + cells * 131 + salt * 7919);
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd() * 2 - 1;
  seed = keep;
  f = new Float32Array(size * size);
  const step = cells / size;
  for (let y = 0; y < size; y++) {
    const gy = y * step, y0 = gy | 0, ty = gy - y0, sy = ty * ty * (3 - 2 * ty);
    const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < size; x++) {
      const gx = x * step, x0 = gx | 0, tx = gx - x0, sx = tx * tx * (3 - 2 * tx);
      const a = x0 % cells, b = (x0 + 1) % cells;
      const top = lat[r0 + a] + (lat[r0 + b] - lat[r0 + a]) * sx;
      const bot = lat[r1 + a] + (lat[r1 + b] - lat[r1 + a]) * sx;
      f[y * size + x] = top + (bot - top) * sy;
    }
  }
  noiseCache.set(key, f);
  return f;
}
/** Standard noise bundle for a tile of the given power-of-two size. */
function noises(size) {
  return {
    size,
    fine: field(size, size / 2),
    fine2: field(size, size / 2, 1),
    mid: field(size, size / 8),
    low: field(size, size / 32),
    big: field(size, 4),
    big2: field(size, 4, 1),
  };
}
const at = (f, size, x, y) => f[(y & (size - 1)) * size + (x & (size - 1))];

/** Call fn at every wrapped position of a shape of radius r so tiles stay seamless. */
function wrap(W, H, x, y, r, fn) {
  for (let ox = -W; ox <= W; ox += W) {
    if (x + ox + r < 0 || x + ox - r > W) continue;
    for (let oy = -H; oy <= H; oy += H) {
      if (y + oy + r < 0 || y + oy - r > H) continue;
      fn(x + ox, y + oy);
    }
  }
}

// ---------------------------------------------------------------- layered surface
// A surface is four aligned canvases: albedo, height, ORM and (facades) emissive.
// All drawing uses logical ("high" quality) coordinates; k scales to real pixels.
class Surf {
  constructor(w, h, k, emissive = false) {
    this.w = w; this.h = h; this.k = k;
    this.W = Math.max(1, Math.round(w * k)); this.H = Math.max(1, Math.round(h * k));
    const mk = (fill) => {
      const c = makeCanvas(this.W, this.H), x = context(c);
      x.fillStyle = fill; x.fillRect(0, 0, this.W, this.H);
      x.setTransform(k, 0, 0, k, 0, 0);
      return [c, x];
    };
    [this.ac, this.a] = mk('#808080');
    [this.zc, this.z] = mk('#808080');
    [this.oc, this.o] = mk('rgb(255,230,255)');
    if (emissive) [this.ec, this.e] = mk('#000');
  }

  /** Paint a shape into the layers. p: {c: colour, z: height 0-255, r: roughness 0-255, m: tint 0/255, ao} */
  shape(path, p) {
    const draw = (x, style) => { x.fillStyle = style; x.beginPath(); path(x); x.fill(); };
    if (p.c !== undefined) draw(this.a, p.c);
    if (p.z !== undefined) draw(this.z, typeof p.z === 'number' ? gray(p.z) : p.z);
    if (p.r !== undefined) draw(this.o, rgb(p.ao ?? 255, p.r, p.m ?? 255));
    if (p.e !== undefined && this.e) draw(this.e, p.e);
  }
  rect(x, y, w, h, p) { this.shape((c) => c.rect(x, y, w, h), p); }

  /** Vertical gradient on one layer. stops: [[t, style], ...] */
  grad(ctx, x, y, w, h, stops, mode = 'source-over', horizontal = false) {
    const g = horizontal ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
    for (const [t, s] of stops) g.addColorStop(t, s);
    ctx.globalCompositeOperation = mode;
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }
  /** Darken ambient occlusion only; fades from k (0-255) at the top to none at the bottom. */
  occlude(x, y, w, h, k = 140, upward = false) {
    const a = rgb(k, 255, 255), b = rgb(255, 255, 255);
    this.grad(this.o, x, y, w, h, upward ? [[0, b], [1, a]] : [[0, a], [1, b]], 'multiply');
  }
  /** Rain streaks / grime running downward from a ledge. */
  streaks(x, y, w, len, n, colour = [70, 66, 52], alpha = 0.14) {
    for (let i = 0; i < n; i++) {
      const sx = x + rnd() * w, sw = rr(1, 5), sl = len * rr(0.35, 1);
      this.grad(this.a, sx, y, sw, sl, [[0, rgba(...colour, alpha * rr(0.4, 1))], [1, rgba(...colour, 0)]]);
    }
  }
}

/** Fill all layers of a surface per pixel. fn(x, y, out) with logical integer coords. */
function paint(s, fn) {
  const { W, H } = s, inv = 1 / s.k;
  const A = s.a.createImageData(W, H), Z = s.a.createImageData(W, H), O = s.a.createImageData(W, H);
  const out = { r: 0, g: 0, b: 0, z: 128, ao: 255, ro: 230, m: 255 };
  let i = 0;
  for (let y = 0; y < H; y++) {
    const ly = (y * inv) | 0;
    for (let x = 0; x < W; x++, i += 4) {
      out.z = 128; out.ao = 255; out.ro = 230; out.m = 255;
      fn((x * inv) | 0, ly, out);
      A.data[i] = out.r; A.data[i + 1] = out.g; A.data[i + 2] = out.b; A.data[i + 3] = 255;
      Z.data[i] = Z.data[i + 1] = Z.data[i + 2] = out.z; Z.data[i + 3] = 255;
      O.data[i] = out.ao; O.data[i + 1] = out.ro; O.data[i + 2] = out.m; O.data[i + 3] = 255;
    }
  }
  s.a.putImageData(A, 0, 0); s.z.putImageData(Z, 0, 0); s.o.putImageData(O, 0, 0);
}

/** Add fine grain to albedo / roughness in place. */
function grain(s, albedo, rough, salt = 0) {
  const { W, H } = s, inv = 1 / s.k, f = field(256, 128, 2 + salt), g = field(256, 32, 3 + salt);
  const A = s.a.getImageData(0, 0, W, H), O = s.o.getImageData(0, 0, W, H);
  let i = 0;
  for (let y = 0; y < H; y++) {
    const row = (((y * inv) | 0) & 255) * 256;
    for (let x = 0; x < W; x++, i += 4) {
      const j = row + (((x * inv) | 0) & 255);
      const n = f[j] * 0.7 + g[j] * 0.5;
      const d = n * albedo;
      A.data[i] += d; A.data[i + 1] += d; A.data[i + 2] += d;
      O.data[i + 1] += g[j] * rough;
    }
  }
  s.a.putImageData(A, 0, 0); s.o.putImageData(O, 0, 0);
}

/** Sobel normal map (OpenGL convention) from a height array with wrap-around. */
function normalFromHeight(h, W, H, strength) {
  const c = makeCanvas(W, H), x2 = context(c), img = x2.createImageData(W, H), d = img.data;
  const k = strength / (8 * 255);
  let i = 0;
  for (let y = 0; y < H; y++) {
    const u = ((y - 1 + H) % H) * W, m = y * W, l = ((y + 1) % H) * W;
    for (let x = 0; x < W; x++, i += 4) {
      const a = x === 0 ? W - 1 : x - 1, b = x === W - 1 ? 0 : x + 1;
      const gx = h[u + b] + 2 * h[m + b] + h[l + b] - h[u + a] - 2 * h[m + a] - h[l + a];
      const gy = h[l + a] + 2 * h[l + x] + h[l + b] - h[u + a] - 2 * h[u + x] - h[u + b];
      const nx = -gx * k, ny = gy * k;
      const n = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
      d[i] = 127.5 + nx * n; d[i + 1] = 127.5 + ny * n; d[i + 2] = 127.5 + n; d[i + 3] = 255;
    }
  }
  x2.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------- shared painters
const BLOB = (cx, cy, rx, ry, rot = 0) => (c) => c.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);

/** Irregular wrapped pebbles / leaves / flecks. */
function scatter(s, n, fn) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * s.w, y = rnd() * s.h, spec = fn(i);
    wrap(s.w, s.h, x, y, spec.rx + spec.ry, (px, py) => s.shape(BLOB(px, py, spec.rx, spec.ry, spec.rot || 0), spec.p));
  }
}

/** Soft wrapped stain on albedo only. */
function stains(s, n, colour, rMin, rMax, alpha) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * s.w, y = rnd() * s.h, r = rr(rMin, rMax), a = alpha * rr(0.4, 1);
    wrap(s.w, s.h, x, y, r, (px, py) => {
      const g = s.a.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, rgba(...colour, a));
      g.addColorStop(0.65, rgba(...colour, a * 0.6));
      g.addColorStop(1, rgba(...colour, 0));
      s.a.fillStyle = g;
      s.a.beginPath(); s.a.arc(px, py, r, 0, Math.PI * 2); s.a.fill();
    });
  }
}

/** Wandering hairline crack. */
function cracks(s, n, len, alpha) {
  for (let i = 0; i < n; i++) {
    const pts = [[rnd() * s.w, rnd() * s.h]];
    let dir = rnd() * Math.PI * 2;
    for (let j = 1; j < len; j++) {
      dir += rr(-0.6, 0.6);
      const p = pts[j - 1];
      pts.push([p[0] + Math.cos(dir) * 8, p[1] + Math.sin(dir) * 8]);
    }
    for (const ox of [-s.w, 0, s.w]) for (const oy of [-s.h, 0, s.h]) {
      for (const [ctx, style, w] of [[s.a, rgba(8, 8, 8, alpha), 1.1], [s.z, 'rgb(96,96,96)', 1.4]]) {
        ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath();
        ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (const p of pts) ctx.lineTo(p[0] + ox, p[1] + oy);
        ctx.stroke();
      }
    }
  }
}

/** Grass blades as short tapered strokes on albedo and height. */
function blades(s, n, lenMin, lenMax, palette, width, bias = 0) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * s.w, y = rnd() * s.h, l = rr(lenMin, lenMax);
    const a = -Math.PI / 2 + bias + rr(-1.25, 1.25);
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l, c = pick(palette), d = rr(-12, 12);
    wrap(s.w, s.h, x, y, l, (px, py) => {
      for (const [ctx, style] of [[s.a, col(c, d)], [s.z, gray(rr(105, 185))]]) {
        ctx.fillStyle = style; ctx.beginPath();
        ctx.moveTo(px - width, py); ctx.lineTo(px + dx, py + dy); ctx.lineTo(px + width, py);
        ctx.fill();
      }
    });
  }
}

/** Brickwork covering w x h with a whole number of bricks and courses (seamless). */
function bricks(s, w, h, across, courses, mask) {
  const bw = w / across, bh = h / courses;
  s.rect(0, 0, w, h, { c: rgb(184, 176, 162), z: 92, r: 240, m: mask, ao: 205 });
  const keep = seed;
  const tones = [[150, 70, 50], [138, 62, 46], [160, 82, 56], [122, 56, 44], [145, 76, 58], [104, 52, 44], [166, 90, 60]];
  for (let j = 0; j < courses; j++) {
    for (let i = -1; i < across; i++) {
      const x = i * bw + (j % 2 ? bw / 2 : 0), y = j * bh;
      reseed(400 + j * 97 + ((i + across) % across));
      const c = pick(tones), d = rr(-9, 9), z = rr(168, 190), m = Math.max(1, bh * 0.14);
      s.rect(x + m / 2, y + m / 2, bw - m, bh - m, { c: col(c, d), z: z - 25, r: c255(rr(205, 235)), m: mask });
      s.rect(x + m / 2 + 1, y + m / 2 + 1, bw - m - 2, bh - m - 2, { z });
      for (let q = 0; q < 7; q++) {
        s.rect(x + m + rnd() * (bw - m * 3), y + m + rnd() * (bh - m * 3), rr(1, 4), rr(1, 2.5),
          { c: rnd() < 0.5 ? rgba(40, 20, 16, 0.35) : rgba(225, 180, 150, 0.22) });
      }
      s.rect(x + m / 2, y + bh - m / 2 - 1.5, bw - m, 1.5, { c: rgba(40, 20, 15, 0.35) });
    }
  }
  seed = keep;
}

/** Coursed limestone. heights in px are normalised to fill h exactly; wraps horizontally. */
function masonry(s, w, h, nCourses, wMin, wMax, jitter, mask = 255) {
  s.rect(0, 0, w, h, { c: rgb(150, 146, 136), z: 70, r: 245, ao: 185, m: mask });
  const hs = Array.from({ length: nCourses }, () => rr(1 - jitter, 1 + jitter));
  const sum = hs.reduce((a, b) => a + b, 0);
  const tones = [[128, 130, 130], [142, 140, 132], [112, 116, 118], [150, 144, 130], [132, 126, 112], [160, 158, 150]];
  let y = 0;
  for (const rel of hs) {
    const ch = (rel / sum) * h;
    const widths = [];
    let t = 0;
    while (t < w - wMin) { const v = rr(wMin, wMax); widths.push(v); t += v; }
    const scale = w / t;
    let x = rnd() * w;
    for (const wd of widths) {
      const sw = wd * scale, c = pick(tones), d = rr(-10, 10), g = 3.2;
      const j = () => rr(-1, 1) * jitter * 9;
      const pts = [[g / 2, g / 2 + j()], [sw * 0.5, g / 2 + j() * 0.6], [sw - g / 2, g / 2 + j()], [sw - g / 2 + j() * 0.5, ch * 0.5],
        [sw - g / 2, ch - g / 2 + j()], [sw * 0.5, ch - g / 2 + j() * 0.6], [g / 2, ch - g / 2 + j()], [g / 2 + j() * 0.5, ch * 0.5]];
      const flecks = Array.from({ length: Math.min(40, (sw * ch) / 90) | 0 }, () =>
        [rr(4, Math.max(5, sw - 6)), rr(4, Math.max(5, ch - 6)), rr(0.8, 2.6), rnd()]);
      for (const ox of [0, -w]) {
        const X = x + ox;
        const poly = (inset) => (cx) => {
          pts.forEach(([px, py], i) => {
            const qx = X + px + Math.sign(sw / 2 - px) * inset, qy = y + py + Math.sign(ch / 2 - py) * inset;
            i ? cx.lineTo(qx, qy) : cx.moveTo(qx, qy);
          });
          cx.closePath();
        };
        s.shape(poly(0), { c: col(c, d), z: 140, r: 222, m: mask });
        s.shape(poly(3), { z: 172 });
        s.shape(poly(7), { z: 190 });
        s.rect(X + g, y + g, sw - g * 2, 2, { c: rgba(235, 235, 225, 0.22) });
        s.rect(X + g, y + ch - g - 2, sw - g * 2, 2.5, { c: rgba(30, 30, 28, 0.25) });
        for (const [fx, fy, fr, v] of flecks) {
          s.shape(BLOB(X + fx, y + fy, fr, fr * 0.7), {
            c: v < 0.45 ? rgba(50, 52, 52, 0.35) : v < 0.9 ? rgba(215, 214, 204, 0.3) : rgba(168, 160, 82, 0.4),
            z: v < 0.45 ? 150 : 200,
          });
        }
      }
      x = (x + sw) % w;
    }
    y += ch;
  }
}

/** Painted render / pebble-dash, near white, seamless at 256 px period. */
function renderPixels(N, x, y, o, dash) {
  const f = at(N.fine, N.size, x, y), f2 = at(N.fine2, N.size, x, y);
  const mid = at(N.mid, N.size, x, y), low = at(N.low, N.size, x, y), big = at(N.big, N.size, x, y);
  const peb = dash ? smooth(0.25, 0.75, f) : 0;
  const pit = dash ? smooth(0.3, 0.8, -f) : 0;
  const d = low * 2.5 + big * 3.5 + mid * 2 + f2 * 3 + peb * 9 - pit * (8 + 10 * (f2 > 0.35));
  o.r = 232 + d; o.g = 230 + d; o.b = 224 + d * 0.95 - Math.max(0, big) * 3;
  o.z = dash ? 128 + f * 44 + f2 * 14 + mid * 6 : 128 + f * 7 + mid * 8 + low * 5;
  o.ro = 228 + f2 * 10;
  o.ao = dash ? 255 - pit * 42 : 255;
}

// ---------------------------------------------------------------- ground & surface sets
function groundDefs() {
  const N = noises(512);
  const base = (s, rgbBase, amp, z, ro) => paint(s, (x, y, o) => {
    const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
    const d = f * amp + m * amp * 0.5 + l * amp * 0.35 + b * amp * 0.2;
    o.r = rgbBase[0] + d; o.g = rgbBase[1] + d; o.b = rgbBase[2] + d;
    o.z = 128 + f * z + m * z * 0.6; o.ro = ro + m * 10; o.ao = 255 - Math.max(0, -f) * z;
  });

  const tarmac = (s, tone, old) => {
    paint(s, (x, y, o) => {
      const f = at(N.fine, 512, x, y), f2 = at(N.fine2, 512, x + 71, y + 13);
      const m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
      const stone = smooth(0.45, 0.8, f), pale = smooth(0.62, 0.9, f2);
      const d = m * 4 + l * (old ? 7 : 3) + b * (old ? 8 : 4) + stone * 20 + pale * 42 - smooth(0.4, 0.9, -f) * 14;
      o.r = tone + d; o.g = tone + d + 1; o.b = tone + d + (old ? 0 : 4);
      o.z = 128 + f * 34 + f2 * 16; o.ro = 232 + m * 10 - stone * 18; o.ao = 255 - smooth(0.2, 0.9, -f) * 55;
    });
  };

  return {
    asphalt: [4, 512, 512, 2.2, (s) => {
      tarmac(s, 56, false);
      stains(s, 9, [18, 18, 20], 20, 70, 0.22);
      stains(s, 6, [120, 118, 112], 30, 90, 0.07);
      cracks(s, 4, 26, 0.5);
    }],
    asphaltOld: [4, 512, 512, 2.4, (s) => {
      tarmac(s, 92, true);
      for (let i = 0; i < 4; i++) {
        const x = rr(20, 330), y = rr(20, 360), w = rr(60, 150), h = rr(45, 120), t = rr(58, 76);
        s.rect(x - 2, y - 2, w + 4, h + 4, { c: rgba(20, 20, 20, 0.6), z: 122 });
        s.rect(x, y, w, h, { c: rgba(t, t, t + 3, 0.82), z: 'rgba(148,148,148,0.55)' });
      }
      stains(s, 12, [25, 24, 24], 10, 42, 0.35);
      stains(s, 8, [170, 165, 150], 30, 90, 0.09);
      cracks(s, 9, 34, 0.55);
    }],
    pavement: [2, 512, 512, 2.0, (s) => {
      paint(s, (x, y, o) => {
        const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const brush = at(N.fine2, 512, x >> 4, y); // horizontal brush strokes
        const slab = ((x * 3) >> 9) * 17 % 5 - 2 + ((y >> 8) * 3);
        const d = f * 9 + m * 4 + l * 4 + b * 6 + brush * 5 + slab * 2.2;
        o.r = 156 + d; o.g = 154 + d; o.b = 147 + d;
        o.z = 138 + f * 10 + brush * 12 + m * 4; o.ro = 225 + m * 12;
      });
      const groove = (x, y, w, h) => {
        s.rect(x - (w < h ? 2 : 0), y - (h < w ? 2 : 0), w + (w < h ? 4 : 0), h + (h < w ? 4 : 0),
          { c: rgba(210, 208, 198, 0.25), z: 132 });
        s.rect(x, y, w, h, { c: rgba(55, 52, 46, 0.75), z: 80, r: 245, ao: 170 });
      };
      for (let i = 0; i <= 3; i++) groove(i * (512 / 3) - 1.5, 0, 3, 512);
      groove(0, -3, 512, 6); groove(0, 509, 512, 6); groove(0, 254.5, 512, 3);
      stains(s, 14, [80, 72, 56], 12, 60, 0.16);
      scatter(s, 15, () => {
        const r = rr(3, 6), t = rr(48, 100);
        return { rx: r, ry: r * rr(0.7, 1), rot: rr(0, 3), p: { c: rgba(t, t - 2, t - 4, 0.85), z: 145, r: 170 } };
      });
      cracks(s, 2, 18, 0.4);
    }],
    paving: [2, 512, 512, 2.4, (s) => {
      s.rect(0, 0, 512, 512, { c: rgb(98, 93, 84), z: 80, r: 242, ao: 180 });
      const rh = 512 / 6, fw = 128;
      for (let j = 0; j < 6; j++) for (let i = -1; i < 4; i++) {
        const x = i * fw + (j % 2 ? fw / 2 : 0), y = j * rh;
        reseed(77 + j * 31 + ((i + 4) % 4));
        const c = pick([[166, 158, 146], [150, 144, 136], [176, 168, 154], [142, 134, 124], [160, 148, 134]]), d = rr(-6, 6);
        s.rect(x + 2, y + 2, fw - 4, rh - 4, { c: col(c, d), z: 152, r: 205 });
        s.rect(x + 4, y + 4, fw - 8, rh - 8, { z: rr(165, 178) });
        for (let q = 0; q < 190; q++) {
          const v = rnd();
          s.rect(x + rr(3, fw - 6), y + rr(3, rh - 6), rr(1, 3), rr(1, 3),
            { c: v < 0.45 ? rgba(45, 40, 36, 0.45) : v < 0.85 ? rgba(235, 232, 222, 0.4) : rgba(160, 110, 90, 0.4) });
        }
      }
      reseed(78);
      stains(s, 12, [60, 52, 40], 15, 70, 0.14);
      grain(s, 7, 8);
    }],
    kerb: [1, 512, 512, 2.2, (s) => {
      base(s, [152, 150, 144], 16, 20, 208);
      scatter(s, 2600, () => {
        const r = rr(0.8, 2.8), v = rnd();
        return { rx: r, ry: r * 0.8, rot: rr(0, 3), p: { c: v < 0.5 ? rgba(55, 55, 56, 0.55) : rgba(228, 226, 218, 0.55) } };
      });
      stains(s, 8, [70, 66, 52], 30, 110, 0.18);
      for (const x of [-5, 507]) s.rect(x, 0, 10, 512, { c: rgb(84, 80, 72), z: 70, r: 242, ao: 175 });
    }],
    grass: [4, 512, 512, 2.0, (s) => {
      paint(s, (x, y, o) => {
        const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const b2 = at(N.big2, 512, x, y), d = f * 14 + m * 9 + l * 6;
        o.r = 66 + d * 0.8 + b * 5 + b2 * 3; o.g = 103 + d + b * 6; o.b = 38 + d * 0.5;
        o.z = 110 + f * 28 + m * 14; o.ro = 238; o.ao = 228 + m * 27;
      });
      blades(s, 9000, 5, 13, [[72, 114, 40], [86, 130, 44], [62, 100, 36], [98, 138, 52], [78, 122, 50], [110, 142, 58]], 1.4);
      blades(s, 500, 6, 11, [[138, 160, 78], [150, 148, 86]], 1);
    }],
    meadow: [4, 512, 512, 2.0, (s) => {
      paint(s, (x, y, o) => {
        const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const d = f * 14 + m * 10 + l * 8;
        o.r = 100 + d + b * 8; o.g = 118 + d + b * 4; o.b = 48 + d * 0.5;
        o.z = 110 + f * 26 + m * 16; o.ro = 240; o.ao = 225 + m * 30;
      });
      blades(s, 6000, 10, 27, [[112, 134, 52], [134, 144, 62], [96, 122, 44], [158, 152, 80], [120, 140, 60], [172, 160, 98]], 1.3, 0.25);
      scatter(s, 420, () => ({ rx: rr(1.2, 2), ry: rr(2.5, 4.5), rot: rr(-0.7, 0.7), p: { c: col(pick([[196, 176, 118], [180, 156, 100]])), z: 190 } }));
      scatter(s, 80, () => {
        const r = rr(1.6, 2.8);
        return { rx: r, ry: r, p: { c: col(pick([[240, 240, 230], [240, 240, 230], [232, 204, 60], [172, 130, 190]])), z: 200 } };
      });
    }],
    field: [4, 512, 512, 2.2, (s) => {
      paint(s, (x, y, o) => {
        const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const ridge = Math.cos(((x + l * 5) / 32) * Math.PI * 2); // 16 drills per tile
        const d = f * 13 + m * 10 + b * 6 + ridge * 11;
        o.r = 126 + d; o.g = 101 + d; o.b = 70 + d * 0.8;
        o.z = 128 + ridge * 48 + f * 16 + m * 12; o.ro = 240; o.ao = 222 + ridge * 33;
      });
      scatter(s, 350, () => ({ rx: rr(2, 5), ry: rr(2, 4), rot: rr(0, 3), p: { c: col([140, 118, 88], rr(-25, 30)), z: 175 } }));
      for (let row = 0; row < 16; row++) {
        for (let i = 0; i < 46; i++) {
          const x = row * 32 + rr(-4, 4), y = i * (512 / 46) + rr(-3, 3);
          for (let q = 0; q < 4; q++) {
            const dx = rr(-6, 6), dy = rr(-6, 6);
            const c = col(pick([[186, 170, 110], [150, 156, 82], [130, 146, 70], [196, 182, 128]]), rr(-10, 10));
            wrap(512, 512, x, y, 9, (px, py) => {
              s.a.strokeStyle = c; s.a.lineWidth = 1.8;
              s.a.beginPath(); s.a.moveTo(px, py); s.a.lineTo(px + dx, py + dy); s.a.stroke();
            });
          }
        }
      }
    }],
    forestFloor: [4, 512, 512, 2.4, (s) => {
      base(s, [62, 48, 34], 18, 30, 236);
      stains(s, 34, [74, 98, 36], 14, 60, 0.6);
      scatter(s, 1500, () => ({
        rx: rr(4, 10), ry: rr(2, 5), rot: rr(0, 6.3),
        p: { c: col(pick([[122, 80, 40], [96, 66, 38], [150, 108, 52], [74, 52, 32], [128, 96, 44], [88, 80, 36]]), rr(-12, 12)), z: rr(120, 185) },
      }));
      for (let i = 0; i < 90; i++) {
        const x = rnd() * 512, y = rnd() * 512, a = rnd() * 6.3, l = rr(14, 40), w = rr(1.2, 3);
        wrap(512, 512, x, y, l, (px, py) => {
          for (const [ctx, style] of [[s.a, rgb(66, 50, 36)], [s.z, gray(200)]]) {
            ctx.strokeStyle = style; ctx.lineWidth = w;
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); ctx.stroke();
          }
        });
      }
      blades(s, 350, 5, 11, [[86, 116, 44], [66, 96, 36]], 1.2);
    }],
    gravel: [2, 512, 512, 2.6, (s) => {
      base(s, [120, 108, 92], 20, 26, 236);
      scatter(s, 3600, () => {
        const r = rr(2, 6.5), c = col(pick([[140, 132, 120], [112, 104, 94], [164, 154, 136], [130, 116, 98], [92, 88, 84]]), rr(-10, 12));
        return { rx: r, ry: r * rr(0.6, 0.95), rot: rr(0, 3), p: { c, z: 140 + r * 8, r: 225, ao: 240 } };
      });
      stains(s, 10, [70, 56, 40], 30, 100, 0.25);
    }],
    concrete: [4, 512, 512, 1.6, (s) => {
      base(s, [150, 148, 142], 11, 10, 212);
      stains(s, 18, [70, 66, 56], 20, 90, 0.18);
      stains(s, 10, [205, 204, 196], 20, 70, 0.12);
      stains(s, 7, [30, 28, 26], 6, 26, 0.45);
      cracks(s, 3, 30, 0.4);
      for (const v of [0, 256, 512]) {
        s.rect(v - 2, 0, 4, 512, { c: rgb(78, 76, 70), z: 74, r: 240, ao: 180 });
        s.rect(0, v - 2, 512, 4, { c: rgb(78, 76, 70), z: 74, r: 240, ao: 180 });
      }
    }],
    bank: [4, 512, 512, 2.6, (s) => {
      base(s, [92, 74, 52], 22, 34, 232);
      stains(s, 24, [70, 100, 36], 20, 75, 0.65);
      scatter(s, 240, () => {
        const r = rr(4, 17);
        return { rx: r, ry: r * rr(0.55, 0.85), rot: rr(0, 3), p: { c: col(pick([[132, 128, 118], [110, 102, 90], [154, 146, 128]]), rr(-12, 12)), z: 150 + r * 4, r: 210 } };
      });
      blades(s, 2200, 7, 22, [[88, 118, 42], [108, 130, 50], [70, 100, 36], [146, 136, 76]], 1.3);
    }],
    slate: [2, 512, 512, 3.0, (s) => {
      s.rect(0, 0, 512, 512, { c: rgb(34, 38, 44), z: 60, r: 170, ao: 150 });
      const ch = 64, sw = 512 / 6;
      for (let j = 0; j < 8; j++) for (let i = -1; i < 6; i++) {
        const x = i * sw + (j % 2 ? sw / 2 : 0), y = j * ch;
        reseed(900 + j * 53 + ((i + 6) % 6));
        const c = pick([[70, 78, 90], [62, 70, 82], [78, 84, 94], [66, 70, 78], [74, 72, 82], [58, 66, 76]]), d = rr(-6, 8), lip = rr(-2, 2);
        const path = (cx) => {
          cx.moveTo(x + 1.5, y); cx.lineTo(x + sw - 1.5, y); cx.lineTo(x + sw - 1.5, y + ch - 4 + lip);
          cx.lineTo(x + sw * 0.6, y + ch - 1.5 + lip); cx.lineTo(x + 1.5, y + ch - 3); cx.closePath();
        };
        const g = s.z.createLinearGradient(0, y, 0, y + ch);
        g.addColorStop(0, 'rgb(96,96,96)'); g.addColorStop(1, 'rgb(190,190,190)');
        s.shape(path, { c: col(c, d), z: g, r: c255(rr(132, 172)) });
        s.grad(s.a, x + 1.5, y, sw - 3, 26, [[0, 'rgba(8,10,14,0.5)'], [1, 'rgba(8,10,14,0)']]);
        s.occlude(x + 1.5, y, sw - 3, 20, 150);
        s.rect(x + 3, y + ch - 7, sw - 6, 2, { c: rgba(175, 185, 200, 0.28) });
        for (let q = 0; q < 30; q++) {
          s.rect(x + rr(3, sw - 9), y + rr(4, ch - 9), rr(1, 7), rr(1, 3), { c: rnd() < 0.5 ? rgba(20, 24, 30, 0.35) : rgba(140, 150, 165, 0.2) });
        }
      }
      reseed(901);
      scatter(s, 130, () => {
        const r = rr(1, 4);
        return { rx: r, ry: r * 0.8, p: { c: pick([rgba(168, 172, 140, 0.55), rgba(190, 188, 170, 0.45), rgba(170, 140, 60, 0.5)]), r: 225 } };
      });
      grain(s, 6, 10);
    }],
    rooftile: [2, 512, 512, 3.0, (s) => {
      const cw = 512 / 7, ch = 512 / 6;
      paint(s, (x, y, o) => {
        const course = Math.floor(y / ch) % 6, u = (x + (course % 2) * cw * 0.5) / cw;
        const col_ = ((Math.floor(u) % 7) + 7) % 7, fx = u - Math.floor(u), fy = y / ch - Math.floor(y / ch);
        const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const tone = (((course * 13 + col_ * 7) % 9) - 4) * 2.4;
        const roll = fx < 0.3 ? Math.sin((fx / 0.3) * Math.PI) : 0;
        const joint = smooth(0.96, 1, fx) + (1 - smooth(0, 0.025, fx));
        const under = 1 - smooth(0, 0.18, fy); // shadow of the course above
        const lip = smooth(0.9, 0.97, fy);
        const moss = smooth(0.3, 0.7, l + b * 0.6 + m * 0.3) * 0.55;
        const d = tone + f * 9 + m * 7 + roll * 10 - under * 30 - joint * 26 + lip * 9;
        o.r = (112 + d) * (1 - moss) + 88 * moss; o.g = (80 + d) * (1 - moss) + 92 * moss; o.b = (62 + d) * (1 - moss) + 50 * moss;
        o.z = 75 + fy * 90 + roll * 60 - joint * 40 + f * 9;
        o.ro = 215 + m * 14; o.ao = 255 - under * 110 - joint * 70;
      });
    }],
    flatRoof: [4, 512, 512, 1.8, (s) => {
      paint(s, (x, y, o) => {
        const f = at(N.fine, 512, x, y), f2 = at(N.fine2, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const d = f * 17 + f2 * 8 + l * 4 + b * 7 + smooth(0.55, 0.9, f2) * 24;
        o.r = 106 + d; o.g = 108 + d; o.b = 108 + d;
        o.z = 128 + f * 28; o.ro = 228 + l * 14;
      });
      for (let i = 0; i <= 4; i++) {
        const x = i * 128;
        s.rect(x - 6, 0, 12, 512, { c: rgba(70, 72, 74, 0.65), z: 'rgba(175,175,175,0.7)', r: 190 });
        s.rect(x + 6, 0, 2, 512, { c: rgba(25, 25, 28, 0.5), z: 100 });
      }
      for (let i = 0; i < 6; i++) {
        const x = rnd() * 512, y = rnd() * 512, r = rr(28, 80);
        wrap(512, 512, x, y, r + 4, (px, py) => {
          s.shape(BLOB(px, py, r, r * 0.65, 0.3), { c: rgba(45, 46, 42, 0.22) });
          s.a.strokeStyle = rgba(190, 186, 164, 0.22); s.a.lineWidth = 4;
          s.a.beginPath(); BLOB(px, py, r, r * 0.65, 0.3)(s.a); s.a.stroke();
        });
      }
    }],
    metalRoof: [2, 512, 512, 2.6, (s) => {
      paint(s, (x, y, o) => {
        const p = (x % 64) / 64, f = at(N.fine, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const run = at(N.mid, 512, x, y >> 4);
        const rib = smooth(0.3, 0.42, p) * (1 - smooth(0.58, 0.7, p));
        const minor = Math.max(0, Math.cos(p * Math.PI * 6)) * (1 - rib) * 0.12;
        const d = f * 3 + l * 3 + b * 5 + run * 5 + rib * 9 - smooth(0.68, 0.72, p) * (1 - smooth(0.72, 0.82, p)) * 26;
        o.r = 168 + d; o.g = 171 + d; o.b = 173 + d;
        o.z = 90 + (rib + minor) * 120 + f * 2; o.ro = 100 + l * 16 + run * 14; o.ao = 225 + rib * 30;
      });
      s.rect(0, 254, 512, 3, { c: rgba(40, 44, 48, 0.45), z: 'rgba(60,60,60,0.5)' });
      for (let x = 32; x < 512; x += 64) for (const y of [20, 268]) {
        s.shape(BLOB(x, y, 4, 4), { c: rgb(96, 98, 100), z: 240, r: 90 });
      }
    }],
    stone: [2, 512, 512, 2.6, (s) => {
      masonry(s, 512, 512, 9, 55, 140, 0.38);
      stains(s, 12, [62, 68, 40], 18, 70, 0.22);
      stains(s, 8, [212, 208, 190], 12, 50, 0.16);
      grain(s, 13, 10);
    }],
    renderWall: [2, 512, 512, 1.5, (s) => {
      paint(s, (x, y, o) => renderPixels(N, x, y, o, true));
      stains(s, 9, [120, 114, 90], 40, 140, 0.07);
    }],
    // bare concrete blockwork, the usual back-garden wall of an Irish estate: 450 x 225 mm blocks, 4 across and 8 courses in 1.8 m
    blockWall: [1.8, 512, 512, 2.6, (s) => {
      s.rect(0, 0, 512, 512, { c: rgb(156, 153, 146), z: 96, r: 244, ao: 205 });
      const bw = 128, bh = 64;
      for (let j = 0; j < 8; j++) for (let i = -1; i < 4; i++) {
        const x = i * bw + (j % 2 ? bw / 2 : 0), y = j * bh, t = rr(-13, 13);
        s.rect(x + 2.5, y + 2.5, bw - 5, bh - 5, { c: rgb(138 + t, 137 + t, 131 + t), z: 168 + rr(-10, 10), r: 236, ao: 255 });
        s.rect(x + 2.5, y + bh - 5, bw - 5, 2.5, { c: rgba(40, 40, 36, 0.22) });
        if (rnd() < 0.12) s.rect(x + 2.5, y + 2.5, bw - 5, bh - 5, { c: rgba(92, 96, 78, 0.2) });
      }
      stains(s, 12, [62, 68, 52], 30, 120, 0.14);
      stains(s, 7, [214, 212, 204], 20, 80, 0.12);
      grain(s, 16, 12);
    }],
    brickWall: [2, 512, 512, 2.2, (s) => {
      bricks(s, 512, 512, 9, 26, 255);
      stains(s, 10, [50, 30, 24], 30, 110, 0.14);
      stains(s, 6, [220, 210, 196], 20, 80, 0.1);
      grain(s, 13, 10);
    }],
    hedge: [2, 512, 512, 3.2, (s) => {
      base(s, [22, 34, 14], 10, 16, 235);
      const layers = [[1300, [[32, 52, 20], [40, 62, 24]], 90, 130], [1500, [[52, 80, 30], [62, 92, 34], [44, 72, 28]], 125, 175],
        [1100, [[76, 108, 40], [92, 122, 46], [66, 98, 36], [106, 130, 50]], 165, 235]];
      for (const [n, pal, z0, z1] of layers) {
        for (let i = 0; i < n; i++) {
          const x = rnd() * 512, y = rnd() * 512, rx = rr(6, 11), ry = rx * rr(0.5, 0.65), a = rr(0, 6.3);
          const c = col(pick(pal), rr(-8, 10)), z = rr(z0, z1);
          wrap(512, 512, x, y, rx + 4, (px, py) => {
            s.shape(BLOB(px + 2, py + 3, rx, ry, a), { c: rgba(4, 10, 2, 0.5) });
            s.shape(BLOB(px, py, rx, ry, a), { c, z, r: 205, ao: c255(z + 40) });
            s.a.strokeStyle = rgba(190, 215, 130, 0.28); s.a.lineWidth = 0.9;
            s.a.beginPath(); s.a.moveTo(px - Math.cos(a) * rx * 0.8, py - Math.sin(a) * rx * 0.8);
            s.a.lineTo(px + Math.cos(a) * rx * 0.8, py + Math.sin(a) * rx * 0.8); s.a.stroke();
          });
        }
      }
    }],
    bark: [1, 512, 512, 3.2, (s) => {
      paint(s, (x, y, o) => {
        const f = at(N.fine, 512, x, y), m = at(N.mid, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const warp = at(N.low, 512, x * 2, y >> 1) * 20 + at(N.mid, 512, x, y >> 1) * 7;
        const ridge = Math.abs(at(N.mid, 512, Math.round(x + warp), y >> 3) * 0.55 + at(N.low, 512, Math.round(x * 2 + warp), y >> 2) * 0.6);
        const furrow = 1 - smooth(0.02, 0.24, ridge);
        const d = f * 12 + m * 8 + l * 7 + ridge * 34 - furrow * 34;
        const green = smooth(0.25, 0.8, b + l * 0.4) * 0.5;
        o.r = 94 + d - green * 14; o.g = 80 + d + green * 14; o.b = 62 + d * 0.9 - green * 10;
        o.z = 135 + ridge * 90 - furrow * 85 + f * 16; o.ro = 238; o.ao = 255 - furrow * 110;
      });
    }],
    fence: [2, 512, 512, 2.6, (s) => {
      const bw = 32;
      paint(s, (x, y, o) => {
        const i = Math.floor(x / bw), fx = (x % bw) / bw;
        const f = at(N.fine, 512, x, y), l = at(N.low, 512, x, y), b = at(N.big, 512, x, y);
        const g = at(N.fine2, 512, x * 2 + i * 37, y >> 4), g2 = at(N.mid, 512, x * 2 + i * 91, y >> 3);
        const tone = (((i * 7) % 11) - 5) * 2.6;
        const gap = fx < 0.07 ? 1 : 0, lap = smooth(0.07, 0.95, fx);
        const d = tone + g * 13 + g2 * 9 + f * 4 + l * 4 + b * 5 - gap * 66 - (fx > 0.07 && fx < 0.2 ? 14 : 0);
        o.r = 132 + d; o.g = 100 + d; o.b = 68 + d * 0.85;
        o.z = gap ? 60 : 125 + lap * 55 + g * 10; o.ro = 222 + g * 12; o.ao = gap ? 120 : 225 + lap * 30;
      });
      scatter(s, 24, () => ({ rx: rr(2, 5), ry: rr(4, 10), p: { c: rgba(58, 38, 22, 0.8), z: 130 } }));
      for (let i = 0; i < 16; i++) for (const y of [60, 316]) {
        s.shape(BLOB(i * bw + 17, y, 2.2, 2.2), { c: rgb(66, 62, 58), z: 200, r: 130 });
        s.streaks(i * bw + 15, y + 2, 2, 46, 1, [40, 26, 16], 0.5);
      }
    }],
  };
}

// ---------------------------------------------------------------- facade parts
const BAY = 256;
const PX = BAY / 3; // pixels per metre horizontally
const GLASS_R = 30;
const CURTAINS = [[190, 170, 140], [150, 70, 60], [96, 112, 130], [214, 206, 190], [120, 128, 92], [200, 186, 160]];

/** Glass pane with sky reflection, hints of the room, and night emission. */
function pane(s, x, y, w, h, o = {}) {
  if (w <= 1 || h <= 1) return;
  const lit = o.lit || null;
  s.rect(x, y, w, h, { c: rgb(34, 44, 56), z: 66, r: o.frost ? 110 : GLASS_R, m: 0, ao: 240 });
  s.grad(s.a, x, y, w, h, [[0, 'rgb(112,134,156)'], [0.3, 'rgb(72,90,110)'], [0.55, 'rgb(38,48,62)'], [1, 'rgb(24,30,40)']]);
  const u = o.u || { x, w, y, h }; // whole-opening rect, so curtains span panes
  s.a.save(); s.a.beginPath(); s.a.rect(x, y, w, h); s.a.clip();
  if (o.blind) {
    for (let yy = u.y + 2; yy < u.y + u.h * o.blind; yy += 6) {
      s.a.fillStyle = 'rgba(205,200,188,0.55)'; s.a.fillRect(u.x, yy, u.w, 4);
    }
  }
  if (o.curtain) {
    for (const side of [0, 1]) {
      const cw = u.w * 0.2, cx = side ? u.x + u.w - cw : u.x;
      s.a.fillStyle = rgba(...o.curtain, 0.62); s.a.fillRect(cx, u.y, cw, u.h);
      for (let q = 3; q < cw; q += 7) { s.a.fillStyle = 'rgba(0,0,0,0.25)'; s.a.fillRect(cx + q, u.y, 2.5, u.h); }
    }
  }
  if (o.frost) {
    s.a.fillStyle = 'rgba(178,192,198,0.6)'; s.a.fillRect(x, y, w, h);
    for (let q = 0; q < (w * h) / 22; q++) {
      s.a.fillStyle = rnd() < 0.5 ? 'rgba(235,242,244,0.4)' : 'rgba(96,112,124,0.35)';
      s.a.fillRect(x + rnd() * w, y + rnd() * h, 2.5, 2.5);
    }
  }
  // diagonal sky reflection
  s.a.fillStyle = 'rgba(190,212,232,0.16)';
  s.a.beginPath(); s.a.moveTo(x, y + h * 0.75); s.a.lineTo(x + w * 0.7, y); s.a.lineTo(x + w, y); s.a.lineTo(x, y + h); s.a.fill();
  s.a.fillStyle = 'rgba(8,10,14,0.4)'; s.a.fillRect(x, y, w, 3); s.a.fillRect(x, y, 2, h);
  s.a.restore();

  if (!lit || !s.e) return;
  const e = s.e;
  const tone = lit === 'tv' ? [[74, 112, 168], [30, 50, 92]] : lit === 'dim' ? [[150, 98, 46], [92, 56, 28]] : [[255, 196, 112], [178, 112, 52]];
  e.save(); e.beginPath(); e.rect(x, y, w, h); e.clip();
  const g = e.createRadialGradient(u.x + u.w * 0.5, u.y + u.h * (lit === 'tv' ? 0.75 : 0.25), 2, u.x + u.w * 0.5, u.y + u.h * 0.4, Math.max(u.w, u.h) * 0.85);
  g.addColorStop(0, col(tone[0])); g.addColorStop(1, col(tone[1]));
  e.fillStyle = g; e.fillRect(x, y, w, h);
  if (o.curtain) {
    for (const side of [0, 1]) {
      const cw = u.w * 0.2, cx = side ? u.x + u.w - cw : u.x;
      e.fillStyle = rgba(o.curtain[0] * 0.45, o.curtain[1] * 0.3, o.curtain[2] * 0.22, 0.8); e.fillRect(cx, u.y, cw, u.h);
      for (let q = 3; q < cw; q += 7) { e.fillStyle = 'rgba(0,0,0,0.35)'; e.fillRect(cx + q, u.y, 2.5, u.h); }
    }
  }
  if (o.blind) {
    for (let yy = u.y + 2; yy < u.y + u.h * o.blind; yy += 6) { e.fillStyle = 'rgba(40,22,8,0.65)'; e.fillRect(u.x, yy, u.w, 3.5); }
  }
  if (o.lamp) {
    const lx = u.x + u.w * 0.68, ly = u.y + u.h * 0.66;
    e.fillStyle = 'rgb(60,32,14)'; e.fillRect(lx - 1.5, ly, 3, u.h * 0.3);
    e.fillStyle = 'rgb(255,234,180)';
    e.beginPath(); e.moveTo(lx - 7, ly - 14); e.lineTo(lx + 7, ly - 14); e.lineTo(lx + 13, ly + 2); e.lineTo(lx - 13, ly + 2); e.fill();
  }
  e.restore();
}

/** A raised stone/concrete ledge with shadow and drip grime underneath. */
function sill(s, x, y, w, h = 8, colour = [188, 184, 172], grime = true) {
  s.rect(x, y, w, h, { c: col(colour), z: 232, r: 205, m: 0 });
  s.rect(x, y, w, 2, { c: col(colour, 34) });
  s.rect(x, y + h - 3, w, 3, { c: col(colour, -48), z: 205 });
  s.grad(s.a, x + 1, y + h, w - 2, 9, [[0, 'rgba(20,18,14,0.38)'], [1, 'rgba(20,18,14,0)']]);
  s.occlude(x, y + h, w, 16, 125);
  if (grime) {
    s.streaks(x, y + h, w, 44, Math.max(4, (w / 9) | 0));
    s.streaks(x - 1, y + h, 5, 64, 3, [60, 56, 42], 0.22);
    s.streaks(x + w - 4, y + h, 5, 64, 3, [60, 56, 42], 0.22);
  }
}

/** Framed window. o.lights: relative widths; o.transom: fraction of top vents; o.bars: [cols, rows]. */
function window_(s, x, y, w, h, o = {}) {
  const frame = o.frame || [236, 238, 236], fw = o.fw ?? 6;
  s.rect(x - 4, y - 4, w + 8, h + 8, { c: rgba(40, 36, 30, 0.5), z: 104 }); // reveal edge
  s.rect(x, y, w, h, { c: col(frame), z: 120, r: o.frameR ?? 110, m: 0 });
  s.rect(x, y, w, 1.5, { c: col(frame, -60) });
  const lights = o.lights || [1, 1], total = lights.reduce((a, b) => a + b, 0);
  let px = x + fw;
  const inner = w - fw * 2 - (lights.length - 1) * fw, u = { x, y, w, h };
  lights.forEach((l, i) => {
    const pw = (inner * l) / total;
    const panes = o.transom && i % 2 === 0 ? [[y + fw, h * o.transom - fw], [y + h * o.transom + fw * 0.6, h * (1 - o.transom) - fw * 1.6]] : [[y + fw, h - fw * 2]];
    for (const [py, ph] of panes) {
      pane(s, px, py, pw, ph, { ...o, u });
      // inner sash bevel
      s.a.strokeStyle = col(frame, -38); s.a.lineWidth = 1.2; s.a.strokeRect(px - 0.6, py - 0.6, pw + 1.2, ph + 1.2);
      if (o.bars) {
        const [cols, rows] = o.bars;
        for (let c = 1; c < cols; c++) s.rect(px + (pw * c) / cols - 1.3, py, 2.6, ph, { c: col(frame, -6), z: 112, r: 140, m: 0, e: '#000' });
        for (let r = 1; r < rows; r++) s.rect(px, py + (ph * r) / rows - 1.3, pw, 2.6, { c: col(frame, -6), z: 112, r: 140, m: 0, e: '#000' });
      }
    }
    px += pw + fw;
  });
  s.occlude(x, y, w, 12, 160);
  if (o.sill !== false) sill(s, x - 7, y + h, w + 14, 9, o.sillColour);
}

/** Raised or recessed bevelled panel drawn over a flat door / stall riser. */
function panel(s, x, y, w, h, base, m = 0) {
  s.rect(x, y, w, h, { c: col(base, -30), z: 92, r: 120, m, ao: 205 });
  s.rect(x + 2, y + 2, w - 2, h - 2, { c: col(base, 24), r: 120, m });
  s.rect(x + 2, y + 2, w - 4, h - 4, { c: col(base), z: 112, r: 120, m });
  s.rect(x + 6, y + 6, w - 12, h - 12, { c: col(base, 8), z: 138, r: 115, m });
}

/** Dark rendered plinth band along the bottom 0.25 m of a bay. */
function plinth(s, bay, h, ppmY) {
  const y = h - 0.25 * ppmY, x = bay * BAY;
  s.rect(x, y, BAY, h - y, { c: rgb(92, 90, 86), z: 160, r: 228, m: 0 });
  s.rect(x, y, BAY, 3, { c: rgb(142, 138, 130), z: 190 });
  reseed(55);
  for (let i = 0; i < 260; i++) {
    s.rect(x + rnd() * (BAY - 3), y + 4 + rnd() * (h - y - 6), 2.5, 2.5, { c: rnd() < 0.5 ? rgba(30, 30, 30, 0.4) : rgba(170, 168, 160, 0.3) });
  }
  s.grad(s.a, x, y - 26, BAY, 26, [[0, 'rgba(90,82,56,0)'], [1, 'rgba(90,82,56,0.2)']]);
}

// ---------------------------------------------------------------- facade walls
function renderTile(k, dash) {
  const s = new Surf(BAY, BAY, k), N = noises(256);
  paint(s, (x, y, o) => renderPixels(N, x, y, o, dash));
  return s;
}
function brickTile(k) {
  const s = new Surf(BAY, BAY, k);
  bricks(s, BAY, BAY, 13, 36, 0);
  stains(s, 7, [55, 34, 26], 20, 60, 0.14);
  grain(s, 14, 10, 4);
  return s;
}
/** Lay an identical wall tile into every bay so bay edges always match. */
function tileWall(s, tile) {
  for (let i = 0; i < 4; i++) {
    for (const [dst, src] of [[s.a, tile.ac], [s.z, tile.zc], [s.o, tile.oc]]) dst.drawImage(src, i * BAY, 0, BAY, s.h);
  }
}

function houseOpenings(s, ppmY, floor, brick) {
  const Y = (m) => s.h - m * ppmY;
  const head = (x, y, w) => {
    if (!brick) return;
    // soldier-course lintel
    const n = Math.round((w + 16) / 8), bw = (w + 16) / n;
    s.rect(x - 8, y - 22, w + 16, 19, { c: rgb(184, 176, 162), z: 100, r: 240, m: 0 });
    for (let i = 0; i < n; i++) {
      s.rect(x - 8 + i * bw + 0.8, y - 21, bw - 1.6, 17, { c: col([142, 66, 48], rr(-16, 14)), z: rr(180, 200), r: 220, m: 0 });
    }
  };
  const win = (bay, wm, hm, sillM, o) => {
    const w = wm * PX, h = hm * ppmY, x = bay * BAY + (BAY - w) / 2, y = Y(sillM + hm);
    head(x, y, w);
    window_(s, x, y, w, h, o);
  };
  if (!floor) {
    win(0, 1.2, 1.15, 0.95, { lit: 'warm', curtain: CURTAINS[3], transom: 0.3 });
    win(1, 1.6, 1.15, 0.95, { lights: [1, 1.25, 1], transom: 0.3, blind: 0.45, curtain: CURTAINS[2] });
    win(2, 0.6, 0.9, 1.35, { lights: [1], frost: true, lit: 'dim', transom: 0.32 });
    return;
  }
  // living room
  win(0, 1.6, 1.3, 0.8, { lights: [1, 1.5, 1], transom: 0.28, curtain: CURTAINS[1], lit: 'warm' });

  // front door with sidelight
  const dw = 0.95 * PX, dh = 2.1 * ppmY, sw = 0.28 * PX, gap = 5;
  const x = BAY + (BAY - dw - sw - gap) / 2, step = 0.1 * ppmY, y = s.h - step - dh;
  const door = brick ? [26, 56, 72] : [34, 70, 52];
  head(x - 2, y - 4, dw + sw + gap + 4);
  s.rect(x - 7, y - 8, dw + sw + gap + 14, dh + 8, { c: rgb(228, 228, 222), z: 150, r: 130, m: 0 });
  s.rect(x - 3, y - 3, dw + sw + gap + 6, dh + 3, { c: rgb(120, 118, 112), z: 100, r: 150, m: 0, ao: 190 });
  s.rect(x, y, dw, dh, { c: col(door), z: 118, r: 105, m: 0 });
  s.grad(s.a, x, y, dw, dh, [[0, 'rgba(255,255,255,0.10)'], [0.5, 'rgba(255,255,255,0.01)'], [1, 'rgba(0,0,0,0.22)']]);
  for (const [fx, fy, fw, fh] of [[0.1, 0.06, 0.34, 0.3], [0.56, 0.06, 0.34, 0.3], [0.1, 0.58, 0.34, 0.36], [0.56, 0.58, 0.34, 0.36]]) {
    panel(s, x + fx * dw, y + fy * dh, fw * dw, fh * dh, door);
  }
  // small glazed panel, brass letterbox and knob
  s.rect(x + dw * 0.34, y + dh * 0.1, dw * 0.32, dh * 0.22, { c: rgb(200, 204, 204), z: 160, r: 90, m: 0 });
  pane(s, x + dw * 0.34 + 3, y + dh * 0.1 + 3, dw * 0.32 - 6, dh * 0.22 - 6, { frost: true, lit: 'warm' });
  s.rect(x + dw * 0.29, y + dh * 0.47, dw * 0.42, 9, { c: rgb(184, 148, 70), z: 175, r: 70, m: 0 });
  s.rect(x + dw * 0.33, y + dh * 0.47 + 3.5, dw * 0.34, 2.5, { c: rgb(40, 30, 14), z: 100 });
  s.shape(BLOB(x + dw * 0.86, y + dh * 0.5, 4.5, 4.5), { c: rgb(206, 170, 88), z: 220, r: 60, m: 0 });
  s.shape(BLOB(x + dw * 0.86 - 1.3, y + dh * 0.5 - 1.5, 1.5, 1.5), { c: rgb(250, 232, 170) });
  // sidelight
  s.rect(x + dw + gap, y, sw, dh, { c: rgb(232, 234, 232), z: 120, r: 110, m: 0 });
  pane(s, x + dw + gap + 4, y + 4, sw - 8, dh - 8, { frost: true, lit: 'warm' });
  for (let i = 1; i < 4; i++) s.rect(x + dw + gap, y + (dh * i) / 4 - 1.5, sw, 3, { c: rgb(226, 228, 226), z: 130, r: 110, m: 0, e: '#000' });
  // number plate
  const nx = x - 7 - 25, ny = y + dh * 0.25;
  if (nx > BAY + 20) {
    s.rect(nx, ny, 21, 17, { c: rgb(180, 144, 66), z: 180, r: 80, m: 0 });
    s.a.fillStyle = 'rgb(46,32,12)'; s.a.font = 'bold 13px Georgia, serif'; s.a.textAlign = 'center';
    s.a.fillText('14', nx + 10.5, ny + 13);
  }
  s.occlude(x - 3, y - 3, dw + sw + gap + 6, 16, 140);
  sill(s, x - 12, s.h - step, dw + sw + gap + 24, step, [170, 168, 160], false);

  // patio doors
  const pw = 1.7 * PX, ph = 2.05 * ppmY, px = 2 * BAY + (BAY - pw) / 2, py = Y(0.06 + 2.05);
  head(px, py, pw);
  window_(s, px, py, pw, ph, { lights: [1, 1], fw: 8, curtain: CURTAINS[0], lit: 'tv', sill: false });
  for (const dx of [-9, 5]) s.rect(px + pw / 2 + dx, py + ph * 0.52, 4, 18, { c: rgb(120, 124, 128), z: 190, r: 70, m: 0 });
  sill(s, px - 4, py + ph, pw + 8, s.h - py - ph, [164, 162, 154], false);
}

function house(s, ppmY, floor, brick) {
  houseOpenings(s, ppmY, floor, brick);
  if (floor) {
    // plinth on all bays, but keep the door step and patio threshold clear of it
    const gaps = [[BAY + 61, BAY + 195], [2 * BAY + 51, 2 * BAY + 206]]; // step and threshold extents
    const clip = (x) => {
      x.save(); x.beginPath(); x.rect(0, 0, s.w, s.h);
      for (const [a, b] of gaps) x.rect(a, s.h - 40, b - a, 40);
      x.clip('evenodd');
    };
    const ctxs = [s.a, s.z, s.o];
    ctxs.forEach(clip);
    for (let i = 0; i < 4; i++) plinth(s, i, s.h, ppmY);
    ctxs.forEach((x) => x.restore());
  }
}

function sashWindow(s, bay, ppmY, o) {
  const w = 0.95 * PX, h = 1.75 * ppmY, x = bay * BAY + (BAY - w) / 2, y = s.h - (0.72 + 1.75) * ppmY;
  const stone = [224, 220, 208];
  s.rect(x - 14, y - 14, w + 28, h + 14, { c: col(stone), z: 186, r: 190, m: 0 });
  s.rect(x - 9, y - 9, w + 18, h + 9, { c: col(stone, -16), z: 165, r: 190, m: 0 });
  s.rect(x - 4, y - 4, w + 8, h + 4, { c: col(stone, -44), z: 130, r: 190, m: 0, ao: 200 });
  // hood moulding
  sill(s, x - 19, y - 22, w + 38, 9, stone, false);
  s.rect(x, y, w, h, { c: rgb(238, 236, 228), z: 112, r: 125, m: 0 });
  const half = h / 2;
  for (const [py, ph] of [[y + 6, half - 8], [y + half + 3, half - 9]]) {
    pane(s, x + 6, py, w - 12, ph, { ...o, u: { x, y, w, h } });
    for (let c = 1; c < o.cols; c++) s.rect(x + 6 + ((w - 12) * c) / o.cols - 1.3, py, 2.6, ph, { c: rgb(230, 228, 220), z: 118, r: 140, m: 0, e: '#000' });
    for (let r = 1; r < o.rows; r++) s.rect(x + 6, py + (ph * r) / o.rows - 1.3, w - 12, 2.6, { c: rgb(230, 228, 220), z: 118, r: 140, m: 0, e: '#000' });
  }
  s.rect(x + 2, y + half - 4, w - 4, 8, { c: rgb(240, 238, 230), z: 140, r: 125, m: 0, e: '#000' });
  s.rect(x + 2, y + half + 3, w - 4, 2, { c: rgba(30, 30, 30, 0.45) });
  s.occlude(x, y, w, 14, 150);
  sill(s, x - 17, y + h, w + 34, 11, [186, 182, 170]);
}

/** Painted timber fascia with cornice above and architrave below (tintable). */
function fascia(s, bay, ppmY) {
  const x = bay * BAY, h = 0.65 * ppmY;
  const wood = (y, hh, v, z) => s.rect(x, y, BAY, hh, { c: rgb(v, v - 2, v - 7), z, r: 130, m: 255 });
  wood(0, h, 228, 150);
  wood(0, 4, 244, 215); wood(4, 5, 232, 238); wood(9, 4, 196, 195); wood(13, 3, 150, 140); // cornice
  s.occlude(x, 13, BAY, 12, 150);
  wood(h - 9, 4, 240, 205); wood(h - 5, 5, 182, 180); // architrave
  s.occlude(x, h, BAY, 14, 135);
  s.grad(s.a, x, h, BAY, 8, [[0, 'rgba(10,8,6,0.4)'], [1, 'rgba(10,8,6,0)']]);
}
/** Half pilasters at both bay edges; neighbours join into one. */
function pilasters(s, bay, ppmY) {
  const top = 0.65 * ppmY;
  for (const side of [0, 1]) {
    const x = bay * BAY + (side ? BAY - 14 : 0);
    s.rect(x, top, 14, s.h - top, { c: rgb(224, 222, 216), z: 180, r: 130, m: 255 });
    const gx = side ? x + 3 : x + 8;
    s.rect(gx, top + 26, 3, s.h - top - 62, { c: rgb(186, 184, 178), z: 140 });
    s.rect(x, top, 14, 14, { c: rgb(240, 238, 232), z: 222 });
    s.rect(x, top + 14, 14, 3, { c: rgb(160, 158, 152), z: 150 });
    s.rect(x, s.h - 30, 14, 30, { c: rgb(206, 204, 198), z: 210 });
    s.rect(side ? x - 2 : x + 14, top, 2, s.h - top, { c: rgba(10, 8, 6, 0.45), ao: 180, r: 200, m: 0 });
  }
}
function stallRiser(s, x, w, ppmY) {
  const h = 0.5 * ppmY, y = s.h - h;
  s.rect(x, y, w, h, { c: rgb(222, 220, 214), z: 150, r: 130, m: 255 });
  const n = Math.max(1, Math.round(w / 70)), pw = w / n;
  for (let i = 0; i < n; i++) panel(s, x + i * pw + 6, y + 9, pw - 12, h - 17, [218, 216, 210], 255);
  sill(s, x - 2, y - 5, w + 4, 8, [204, 202, 196], false);
  s.streaks(x, s.h - 14, w, 14, 12, [80, 70, 50], 0.25);
}
function shopGoods(s, x, y, w, h) {
  for (let row = 0; row < 3; row++) {
    const sy = y + h * (0.4 + row * 0.24);
    for (let gx = x + 6; gx < x + w - 14; ) {
      const gw = rr(7, 18), gh = rr(8, h * 0.17), c = pick([[150, 62, 48], [62, 92, 120], [168, 140, 80], [80, 112, 72], [188, 180, 164], [110, 70, 100]]);
      if (rnd() < 0.82) {
        const path = rnd() < 0.3 ? BLOB(gx + gw / 2, sy - gh / 2, gw / 2, gh / 2) : (cx) => cx.rect(gx, sy - gh, gw, gh);
        s.a.fillStyle = rgba(...c, 0.72); s.a.beginPath(); path(s.a); s.a.fill();
        s.e.fillStyle = col([c[0] * 0.95, c[1] * 0.75, c[2] * 0.5]); s.e.beginPath(); path(s.e); s.e.fill();
      }
      gx += gw + rr(3, 9);
    }
    s.a.fillStyle = 'rgba(170,150,120,0.7)'; s.a.fillRect(x, sy, w, 3);
    s.e.fillStyle = 'rgb(60,36,18)'; s.e.fillRect(x, sy, w, 3);
  }
  // reflection back on top of the goods
  s.a.fillStyle = 'rgba(190,212,232,0.14)';
  s.a.beginPath(); s.a.moveTo(x, y + h * 0.7); s.a.lineTo(x + w * 0.65, y); s.a.lineTo(x + w * 0.85, y); s.a.lineTo(x, y + h * 0.92); s.a.fill();
}

function shop(s, ppmY) {
  const top = 0.65 * ppmY;
  for (let bay = 0; bay < 3; bay++) {
    s.rect(bay * BAY, top, BAY, s.h - top, { c: rgb(220, 218, 212), z: 140, r: 135, m: 255 });
    fascia(s, bay, ppmY);
  }
  const winTop = top + 14, sillY = s.h - 0.5 * ppmY - 5;
  const display = (bay, lights, goods) => {
    const x = bay * BAY + 22, w = BAY - 44, h = sillY - winTop;
    window_(s, x, winTop, w, h, { lights, fw: 6, frame: [44, 46, 48], sill: false, lit: 'warm' });
    s.rect(x + 6, winTop + h * 0.2, w - 12, 5, { c: rgb(44, 46, 48), z: 118, r: 110, m: 0, e: '#000' }); // transom rail
    if (goods) shopGoods(s, x + 10, winTop + h * 0.2 + 5, w - 20, h * 0.8 - 14);
    stallRiser(s, bay * BAY + 14, BAY - 28, ppmY);
  };
  display(0, [1, 1, 1], true);
  display(2, [1], true);

  // recessed door with fanlight plus narrow window
  const x = BAY + 26, dw = 1.05 * PX, dy = winTop + 50;
  s.rect(x - 8, winTop - 2, dw + 16, s.h - winTop + 2, { c: rgb(96, 94, 90), z: 80, r: 170, m: 0, ao: 170 });
  pane(s, x + 2, winTop + 4, dw - 4, 38, { lit: 'warm' });
  for (let i = 1; i < 3; i++) s.rect(x + (dw * i) / 3 - 1.5, winTop + 4, 3, 38, { c: rgb(50, 52, 54), z: 110, r: 110, m: 0, e: '#000' });
  s.rect(x, dy, dw, s.h - dy - 8, { c: rgb(48, 50, 52), z: 108, r: 105, m: 0 });
  pane(s, x + 10, dy + 10, dw - 20, (s.h - dy) * 0.66, { lit: 'dim' });
  panel(s, x + 10, s.h - 56, dw - 20, 40, [48, 50, 52]);
  s.rect(x + dw - 17, dy + (s.h - dy) * 0.5, 4, 26, { c: rgb(190, 160, 90), z: 200, r: 65, m: 0, e: '#000' });
  s.occlude(x - 8, winTop - 2, dw + 16, 30, 110);
  sill(s, x - 8, s.h - 9, dw + 16, 9, [150, 148, 142], false);
  const nx = x + dw + 18, nw = 2 * BAY - 22 - nx;
  window_(s, nx, winTop, nw, sillY - winTop, { lights: [1], fw: 5, frame: [44, 46, 48], sill: false, lit: 'warm' });
  stallRiser(s, nx - 8, 2 * BAY - 14 - (nx - 8), ppmY);

  for (let bay = 0; bay < 3; bay++) pilasters(s, bay, ppmY);
}

function pub(s, ppmY) {
  const top = 0.65 * ppmY;
  for (let bay = 0; bay < 3; bay++) {
    const bx = bay * BAY;
    s.rect(bx, top, BAY, s.h - top, { c: rgb(214, 210, 202), z: 140, r: 120, m: 255 });
    for (let gx = bx + 2; gx < bx + BAY; gx += 18) s.rect(gx, top, 1.5, s.h - top, { c: rgba(60, 52, 40, 0.35), z: 110 });
    fascia(s, bay, ppmY);
  }
  const winTop = top + 22, sillY = s.h - 0.85 * ppmY;
  for (const bay of [0, 2]) {
    const x = bay * BAY + 28, w = BAY - 56, h = sillY - winTop, ww = (w - 14) / 3;
    s.rect(x - 9, winTop - 9, w + 18, h + 18, { c: rgb(232, 228, 218), z: 195, r: 125, m: 255 });
    s.rect(x - 2, winTop - 2, w + 4, h + 4, { c: rgb(54, 36, 24), z: 120, r: 130, m: 0 });
    for (let i = 0; i < 3; i++) {
      const wx = x + i * (ww + 7);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
        pane(s, wx + 2 + c * (ww / 2), winTop + 3 + r * (h * 0.22), ww / 2 - 4, h * 0.22 - 4, { lit: 'warm' });
      }
      const fy = winTop + h * 0.44 + 3;
      pane(s, wx + 2, fy, ww - 4, h - (fy - winTop) - 3, { frost: true, lit: 'dim' });
      s.a.strokeStyle = 'rgba(235,240,240,0.55)'; s.a.lineWidth = 1.5;
      s.a.beginPath(); BLOB(wx + ww / 2, fy + h * 0.26, ww * 0.3, h * 0.17)(s.a); s.a.stroke();
    }
    sill(s, x - 12, sillY + 6, w + 24, 10, [214, 210, 200], false);
    for (let i = 0; i < 2; i++) panel(s, x - 4 + i * ((w + 8) / 2) + 3, sillY + 25, (w + 8) / 2 - 6, s.h - sillY - 38, [210, 206, 198], 255);
  }
  // double door
  const dw = 1.5 * PX, x = BAY + (BAY - dw) / 2, y = winTop + 26;
  s.rect(x - 11, winTop - 9, dw + 22, s.h - winTop + 9, { c: rgb(232, 228, 218), z: 195, r: 125, m: 255 });
  s.rect(x - 2, winTop - 2, dw + 4, s.h - winTop + 2, { c: rgb(40, 26, 18), z: 90, r: 150, m: 0, ao: 180 });
  pane(s, x + 2, winTop + 1, dw - 4, 21, { lit: 'warm' });
  for (const side of [0, 1]) {
    const lx = x + side * (dw / 2) + 1, lw = dw / 2 - 2, wood = [72, 42, 26];
    s.rect(lx, y, lw, s.h - y - 8, { c: col(wood), z: 118, r: 110, m: 0 });
    for (let i = 0; i < 26; i++) s.rect(lx + rnd() * lw, y, 1, s.h - y - 8, { c: rgba(24, 10, 4, 0.3) });
    const hh = s.h - y - 8;
    panel(s, lx + 7, y + 10, lw - 14, hh * 0.38, wood);
    panel(s, lx + 7, y + hh * 0.56, lw - 14, hh * 0.38, wood);
    s.shape(BLOB(x + dw / 2 + (side ? 9 : -9), y + hh * 0.51, 4, 4), { c: rgb(204, 166, 82), z: 220, r: 60, m: 0 });
  }
  sill(s, x - 11, s.h - 9, dw + 22, 9, [140, 136, 130], false);
  // hanging lantern beside the door
  const lx = x + dw + 19, ly = winTop + 20;
  s.rect(lx - 16, ly - 10, 18, 3, { c: rgb(24, 24, 26), z: 230, r: 100, m: 0 });
  s.rect(lx - 2, ly - 8, 2, 8, { c: rgb(24, 24, 26), z: 230, r: 100, m: 0 });
  const body = (cx) => { cx.moveTo(lx - 9, ly); cx.lineTo(lx + 7, ly); cx.lineTo(lx + 4, ly + 26); cx.lineTo(lx - 6, ly + 26); cx.closePath(); };
  s.shape(body, { c: rgb(186, 150, 92), z: 235, r: 60, m: 0, e: 'rgb(255,190,90)' });
  s.a.strokeStyle = s.e.strokeStyle = 'rgb(20,20,20)';
  for (const ctx of [s.a, s.e]) { ctx.lineWidth = 2; ctx.beginPath(); body(ctx); ctx.moveTo(lx - 1, ly); ctx.lineTo(lx - 1, ly + 26); ctx.stroke(); }
  s.rect(lx - 11, ly - 3, 20, 5, { c: rgb(20, 20, 22), z: 240, r: 100, m: 0 });
  for (let bay = 0; bay < 3; bay++) pilasters(s, bay, ppmY);
}

function office(s, ppmY, floor) {
  const Y = (m) => s.h - m * ppmY;
  // panel joints shared by all bays
  for (let i = 0; i <= 4; i++) s.rect(i * BAY - 1.5, 0, 3, s.h, { c: rgb(168, 166, 162), z: 92, r: 220, ao: 210 });
  for (const y of [-2, s.h - 2]) s.rect(0, y, s.w, 4, { c: rgb(162, 160, 156), z: 90, r: 220, ao: 205 });
  const alu = [158, 164, 168];
  for (let bay = 0; bay < 3; bay++) {
    const x = bay * BAY + 28, w = BAY - 56;
    if (floor && bay === 1) {
      const dw = 2.0 * PX, dx = bay * BAY + (BAY - dw) / 2, y = Y(2.45);
      s.rect(dx - 9, y - 14, dw + 18, 12, { c: rgb(88, 94, 100), z: 225, r: 90, m: 0 }); // canopy
      s.occlude(dx - 9, y - 2, dw + 18, 22, 120);
      window_(s, dx, y, dw, s.h - y - 4, { lights: [1, 1], fw: 7, frame: alu, frameR: 80, sill: false, lit: 'warm' });
      s.rect(dx + 7, y + 34, dw - 14, 6, { c: col(alu), z: 130, r: 80, m: 0, e: '#000' });
      for (const o of [-14, 9]) s.rect(dx + dw / 2 + o, Y(1.35), 5, 46, { c: rgb(214, 218, 220), z: 215, r: 55, m: 0, e: '#000' });
      s.rect(dx - 6, s.h - 5, dw + 12, 5, { c: rgb(110, 112, 114), z: 180, r: 120, m: 0 });
    } else {
      const sillM = floor ? 0.9 : 0.95, hm = floor ? 1.65 : 1.55, y = Y(sillM + hm);
      window_(s, x, y, w, hm * ppmY, {
        lights: [1, 1, 1], fw: 5, frame: alu, frameR: 80, sillColour: [150, 154, 156],
        blind: bay === 0 ? 0.3 : bay === 2 ? 0.55 : 0, lit: bay === 0 ? 'warm' : bay === 1 && !floor ? 'tv' : null,
      });
    }
  }
  if (floor) {
    const gap = [BAY + 36, BAY + 220];
    for (let i = 0; i < 4; i++) {
      const bx = i * BAY;
      const segs = i === 1 ? [[bx, gap[0]], [gap[1], bx + BAY]] : [[bx, bx + BAY]];
      for (const [a, b] of segs) s.rect(a, Y(0.2), b - a, s.h - Y(0.2), { c: rgb(100, 100, 100), z: 155, r: 220, m: 0 });
    }
  }
}

function apartment(s, ppmY) {
  const Y = (m) => s.h - m * ppmY;
  // balcony door with Juliet railing
  const w = 1.5 * PX, x = (BAY - w) / 2, y = Y(2.3), frame = [64, 68, 72];
  window_(s, x, y, w, 2.22 * ppmY, { lights: [1, 1], fw: 7, frame, curtain: CURTAINS[5], lit: 'warm', sill: false });
  sill(s, x - 12, s.h - 9, w + 24, 9, [170, 168, 162], false);
  const ry = Y(1.1), rx = x - 10, rw = w + 20, rh = s.h - ry - 12;
  s.grad(s.a, rx, ry, rw, rh, [[0, 'rgba(150,190,200,0.38)'], [1, 'rgba(90,120,135,0.28)']]);
  s.grad(s.e, rx, ry, rw, rh, [[0, 'rgba(0,0,0,0.25)'], [1, 'rgba(0,0,0,0.35)']]);
  s.a.fillStyle = 'rgba(235,248,255,0.2)';
  s.a.beginPath(); s.a.moveTo(rx + 20, ry + rh); s.a.lineTo(rx + 60, ry); s.a.lineTo(rx + 80, ry); s.a.lineTo(rx + 40, ry + rh); s.a.fill();
  const steel = { z: 235, r: 70, m: 0, e: '#000' };
  s.rect(rx - 3, ry - 4, rw + 6, 7, { c: rgb(196, 202, 206), ...steel });
  s.rect(rx - 3, ry + rh - 2, rw + 6, 4, { c: rgb(120, 126, 132), ...steel });
  for (let i = 0; i <= 3; i++) s.rect(rx + (rw - 5) * (i / 3), ry, 5, rh + 2, { c: rgb(160, 167, 172), ...steel });
  s.occlude(rx, ry + 3, rw, 10, 180);

  for (const [bay, o] of [[1, { blind: 0.4 }], [2, { curtain: CURTAINS[4], lit: 'warm' }]]) {
    const ww = 1.3 * PX;
    window_(s, bay * BAY + (BAY - ww) / 2, Y(2.3), ww, 1.35 * ppmY,
      { lights: [1.6, 1], frame, sillColour: [176, 174, 168], ...o });
  }
  // floor slab band
  s.rect(0, 0, s.w, 6, { c: rgb(190, 188, 182), z: 190, r: 210, m: 0 });
}

function industrial(s, ppmY) {
  const N = noises(256), rib = BAY / 15;
  const tile = new Surf(BAY, BAY, s.k);
  paint(tile, (x, y, o) => {
    const p = (x % rib) / rib, f = at(N.fine, 256, x, y), b = at(N.big, 256, x, y), run = at(N.mid, 256, x, y >> 3);
    const h = smooth(0.12, 0.3, p) * (1 - smooth(0.6, 0.78, p));
    const low = smooth(0.82, 1, y / 256);
    const d = f * 3 + b * 3 + run * 4 + h * 9 - smooth(0.76, 0.82, p) * (1 - smooth(0.82, 0.95, p)) * 34 - low * Math.max(0, run) * 24;
    o.r = 222 + d; o.g = 223 + d; o.b = 222 + d;
    o.z = 80 + h * 130; o.ro = 112 + run * 18 + low * 40; o.ao = 215 + h * 40;
  });
  tileWall(s, tile);
  reseed(808);
  const marks = Array.from({ length: 16 }, () => [rnd() * (BAY - 4), rr(1.5, 3.5), rr(12, 52), rr(0.25, 0.7)]);
  for (let bay = 0; bay < 4; bay++) {
    const bx = bay * BAY;
    s.rect(bx, 0, BAY, 3, { c: rgba(60, 62, 64, 0.55), z: 70 }); // sheet joint
    s.rect(bx, 3, BAY, 2, { c: rgba(255, 255, 255, 0.35), z: 225 });
    for (const [mx, mw, ml, a] of marks) {
      s.grad(s.a, bx + mx, s.h - ml, mw, ml - 4, [[0, 'rgba(140,76,32,0)'], [1, rgba(140, 76, 32, a)]]);
    }
    s.rect(bx, s.h - 5, BAY, 5, { c: rgb(96, 90, 82), z: 170, r: 200, m: 0 });
    for (let i = 0; i < 15; i++) for (const y of [14, s.h - 14]) s.shape(BLOB(bx + i * rib + rib * 0.45, y, 1.8, 1.8), { c: rgb(120, 122, 124), z: 240, r: 80 });
  }
  // roller shutter
  const Y = (m) => s.h - m * ppmY;
  const w = 2.5 * PX, x = BAY + (BAY - w) / 2, y = Y(3.4);
  s.rect(x - 4, y - 22, w + 8, s.h - y + 22, { c: rgb(70, 74, 78), z: 160, r: 110, m: 0 });
  s.rect(x, y - 19, w, 17, { c: rgb(128, 132, 136), z: 215, r: 90, m: 0 });
  s.occlude(x, y - 2, w, 16, 130);
  for (let sy = y; sy < s.h - 3; sy += 8) {
    const hh = Math.min(8, s.h - 3 - sy);
    s.rect(x + 6, sy, w - 12, hh, { c: rgb(150, 154, 156), z: 135, r: 100, m: 0 });
    s.rect(x + 6, sy + 1, w - 12, 2.5, { c: rgb(180, 184, 186), z: 165 });
    s.rect(x + 6, sy + hh - 1.8, w - 12, 1.8, { c: rgb(82, 86, 90), z: 100 });
  }
  s.streaks(x + 6, Y(1.6), w - 12, s.h - Y(1.6) - 6, 22, [70, 60, 46], 0.18);
  for (const px of [x - 1, x + w - 11]) {
    const top = Y(1.1);
    s.rect(px, top, 12, s.h - top, { c: rgb(226, 182, 28), z: 240, r: 110, m: 0 });
    for (let sy = top + 8; sy < s.h - 8; sy += 24) {
      s.shape((c) => { c.moveTo(px, sy + 8); c.lineTo(px + 12, sy); c.lineTo(px + 12, sy + 10); c.lineTo(px, sy + 18); c.closePath(); }, { c: rgb(30, 30, 30) });
    }
    s.grad(s.a, px, top, 12, s.h - top, [[0, 'rgba(255,255,255,0.25)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.35)']], 'source-over', true);
  }
  // personnel door
  const dw = 0.9 * PX, dh = 2.1 * ppmY, dx = 2 * BAY + (BAY - dw) / 2, dy = s.h - dh - 4;
  s.rect(dx - 6, dy - 6, dw + 12, dh + 6, { c: rgb(84, 88, 92), z: 205, r: 100, m: 0 });
  s.rect(dx, dy, dw, dh, { c: rgb(72, 98, 116), z: 130, r: 105, m: 0 });
  s.grad(s.a, dx, dy, dw, dh, [[0, 'rgba(255,255,255,0.08)'], [1, 'rgba(30,20,10,0.3)']]);
  s.rect(dx + dw * 0.78, dy + dh * 0.52, 16, 4, { c: rgb(200, 204, 206), z: 220, r: 60, m: 0 });
  s.rect(dx + 8, dy + dh - 26, dw - 16, 22, { c: rgba(150, 156, 160, 0.6), z: 150, r: 80, m: 0 });
  s.occlude(dx, dy, dw, 12, 160);
  // security lamp
  s.rect(dx + dw / 2 - 11, dy - 26, 22, 12, { c: rgb(190, 196, 200), z: 230, r: 60, m: 0, e: 'rgb(255,214,150)' });
}

function shed(s, ppmY) {
  const Y = (m) => s.h - m * ppmY;
  // garage door
  const w = 2.4 * PX, x = (BAY - w) / 2, y = Y(2.1);
  s.rect(x - 6, y - 7, w + 12, s.h - y + 7, { c: rgb(120, 118, 112), z: 170, r: 200, m: 0 });
  s.rect(x, y, w, s.h - y - 3, { c: rgb(214, 216, 214), z: 128, r: 115, m: 0 });
  for (let gx = x + 3; gx < x + w - 6; gx += w / 11) {
    s.rect(gx, y + 3, 3, s.h - y - 9, { c: rgb(166, 170, 172), z: 96 });
    s.rect(gx + 3, y + 3, 3, s.h - y - 9, { c: rgb(240, 242, 240), z: 165 });
  }
  s.rect(x + w / 2 - 12, Y(1.0), 24, 6, { c: rgb(50, 52, 54), z: 210, r: 80, m: 0 });
  s.grad(s.a, x, s.h - 46, w, 43, [[0, 'rgba(90,80,56,0)'], [1, 'rgba(90,80,56,0.32)']]);
  s.occlude(x, y, w, 14, 150);
  // ledged timber door
  const dw = 0.85 * PX, dh = 2.0 * ppmY, dx = BAY + (BAY - dw) / 2, dy = s.h - dh - 3;
  s.rect(dx - 5, dy - 5, dw + 10, dh + 5, { c: rgb(96, 88, 76), z: 165, r: 200, m: 0 });
  for (let i = 0; i < 6; i++) {
    const bx = dx + (dw * i) / 6;
    s.rect(bx, dy, dw / 6, dh, { c: col([118, 84, 54], rr(-12, 12)), z: 130, r: 200, m: 0 });
    s.rect(bx, dy, 1.5, dh, { c: rgb(50, 34, 22), z: 90 });
    for (let q = 0; q < 6; q++) s.rect(bx + rr(2, dw / 6 - 2), dy + rnd() * dh * 0.5, 1, rr(20, dh * 0.5), { c: rgba(46, 28, 16, 0.4) });
  }
  for (const f of [0.14, 0.82]) {
    s.rect(dx, dy + dh * f, dw, 11, { c: rgb(104, 72, 46), z: 165, r: 200, m: 0 });
    s.rect(dx + 2, dy + dh * f + 3, dw * 0.55, 5, { c: rgb(30, 30, 32), z: 190, r: 110, m: 0 });
  }
  s.rect(dx + dw - 14, dy + dh * 0.5, 7, 16, { c: rgb(30, 30, 32), z: 200, r: 110, m: 0 });
  // four-pane window
  const ww = 0.9 * PX, wh = 0.75 * ppmY, wx = 2 * BAY + (BAY - ww) / 2;
  window_(s, wx, Y(1.1 + 0.75), ww, wh, { lights: [1, 1], bars: [1, 2], frame: [222, 220, 212] });
}

/** Pointed (equilateral) arch opening path; spring = y where the curve starts. */
const lancet = (cx, w, spring, bottom) => (c) => {
  const l = cx - w / 2, r = cx + w / 2;
  c.moveTo(l, bottom); c.lineTo(l, spring);
  c.arc(r, spring, w, Math.PI, (Math.PI * 4) / 3);
  c.arc(l, spring, w, (Math.PI * 5) / 3, Math.PI * 2);
  c.lineTo(r, bottom); c.closePath();
};

function church(s) {
  const H = s.h, ppm = H / 6;
  const tile = new Surf(BAY, H, s.k);
  reseed(1201);
  masonry(tile, BAY, H, 20, 34, 80, 0.14, 0);
  stains(tile, 10, [58, 64, 40], 20, 70, 0.2);
  grain(tile, 13, 9, 6);
  tileWall(s, tile);
  const stone = [184, 180, 166];
  const block = (x, y, w, h) => {
    s.rect(x, y, w, h, { c: rgb(120, 116, 106), z: 150, r: 225, m: 0 });
    s.rect(x + 1.5, y + 1.5, w - 3, h - 3, { c: col(stone, rr(-14, 14)), z: 212, r: 205, m: 0 });
    for (let i = 0; i < (w * h) / 40; i++) {
      s.rect(x + rr(2, w - 3), y + rr(2, h - 3), 1.8, 1.8, { c: rnd() < 0.5 ? rgba(60, 60, 56, 0.4) : rgba(228, 226, 214, 0.35) });
    }
  };
  for (const bay of [0, 2]) {
    const cx = bay * BAY + BAY / 2, w = 1.0 * ppm, bottom = H - 1.2 * ppm, spring = bottom - 3.6 * ppm + w * 0.866;
    // dressed surround with alternating long and short quoins
    let i = 0;
    for (let y = spring; y < bottom; y += 24, i++) {
      const ext = i % 2 ? 36 : 22, hh = Math.min(24, bottom - y);
      block(cx - w / 2 - ext, y, ext, hh); block(cx + w / 2, y, ext, hh);
    }
    s.shape(lancet(cx, w + 40, spring, spring + 2), { c: col(stone, 6), z: 222, r: 205, m: 0 });
    s.a.strokeStyle = rgba(90, 86, 76, 0.8); s.a.lineWidth = 1.5;
    for (let k = -3; k <= 3; k++) {
      s.a.save(); s.a.beginPath(); lancet(cx, w + 40, spring, spring + 2)(s.a); s.a.clip();
      s.a.beginPath(); s.a.moveTo(cx, spring); s.a.lineTo(cx + Math.sin(k * 0.3) * 130, spring - Math.cos(k * 0.3) * 130); s.a.stroke();
      s.a.restore();
    }
    s.shape(lancet(cx, w + 14, spring, bottom), { c: col(stone, -40), z: 150, r: 215, m: 0, ao: 190 });
    s.shape(lancet(cx, w, spring, bottom), { c: rgb(30, 30, 40), z: 56, r: 60, m: 0, ao: 220 });
    // stained glass: leaded abstract quarries
    for (const ctx of [s.a, s.e]) { ctx.save(); ctx.beginPath(); lancet(cx, w, spring, bottom)(ctx); ctx.clip(); }
    const top = spring - w, hues = bay ? [[46, 74, 150], [150, 40, 44], [186, 140, 46], [46, 112, 92], [52, 92, 164]] : [[140, 38, 50], [42, 66, 140], [52, 110, 76], [190, 148, 52], [104, 52, 120]];
    const cw = w / 4, rh = 17;
    const nodes = [];
    for (let r = 0; r <= (bottom - top) / rh + 1; r++) nodes.push(Array.from({ length: 5 }, (_, c) => [cx - w / 2 + c * cw + (c % 4 ? rr(-6, 6) : 0), top + r * rh + rr(-5, 5)]));
    for (let r = 0; r < nodes.length - 1; r++) for (let c = 0; c < 4; c++) {
      const c0 = pick(hues), d = rr(-18, 22);
      const quad = (ctx) => {
        ctx.beginPath(); ctx.moveTo(...nodes[r][c]); ctx.lineTo(...nodes[r][c + 1]);
        ctx.lineTo(...nodes[r + 1][c + 1]); ctx.lineTo(...nodes[r + 1][c]); ctx.closePath();
      };
      for (const [ctx, style] of [[s.a, col([c0[0] * 0.55, c0[1] * 0.55, c0[2] * 0.6], d * 0.4)], [s.e, col([c0[0] * 0.95, c0[1] * 0.9, c0[2] * 0.8], d)]]) {
        ctx.fillStyle = style; quad(ctx); ctx.fill();
        ctx.strokeStyle = 'rgb(16,15,16)'; ctx.lineWidth = 2; ctx.stroke();
      }
    }
    for (const ctx of [s.a, s.e]) {
      // central medallion
      const my = spring + 70;
      ctx.fillStyle = ctx === s.e ? 'rgb(220,180,90)' : 'rgb(130,106,58)';
      ctx.beginPath(); ctx.arc(cx, my, w * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgb(16,15,16)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, my, w * 0.13, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    s.a.save(); s.a.beginPath(); lancet(cx, w, spring, bottom)(s.a); s.a.clip();
    s.a.fillStyle = 'rgba(180,200,220,0.14)';
    s.a.beginPath(); s.a.moveTo(cx - w / 2, bottom - 80); s.a.lineTo(cx + w / 2, spring); s.a.lineTo(cx + w / 2, spring + 50); s.a.lineTo(cx - w / 2, bottom - 30); s.a.fill();
    s.a.restore();
    // stone tracery: mullion, two sub-arches and an oculus
    const tracery = (build) => {
      for (const [ctx, style, lw] of [[s.a, col(stone), 6], [s.z, gray(170), 6], [s.o, rgb(255, 205, 0), 6], [s.e, '#000', 6]]) {
        ctx.strokeStyle = style; ctx.lineWidth = lw; ctx.beginPath(); build(ctx); ctx.stroke();
      }
    };
    const sub = spring + 10;
    tracery((c) => { c.moveTo(cx, sub - 8); c.lineTo(cx, bottom); });
    tracery((c) => lancet(cx - w / 4, w / 2, sub, sub + 4)(c));
    tracery((c) => lancet(cx + w / 4, w / 2, sub, sub + 4)(c));
    tracery((c) => { c.arc(cx, spring - w * 0.34, w * 0.17, 0, Math.PI * 2); });
    for (const f of [0.36, 0.7]) tracery((c) => { c.moveTo(cx - w / 2, sub + (bottom - sub) * f); c.lineTo(cx + w / 2, sub + (bottom - sub) * f); });
    // sloped sill
    sill(s, cx - w / 2 - 24, bottom, w + 48, 18, stone);
  }
  // stepped buttress
  const cx = BAY + BAY / 2;
  const stages = [[H - 2.0 * ppm, H, 92], [H - 3.7 * ppm, H - 2.0 * ppm, 74], [H - 4.9 * ppm, H - 3.7 * ppm, 56]];
  reseed(1301);
  for (const [y0, y1, w] of stages) {
    s.rect(cx + w / 2, y0, 16, y1 - y0, { c: rgba(12, 12, 10, 0.38), r: 230, m: 0, ao: 150 });
    s.rect(cx - w / 2, y0, w, y1 - y0, { c: rgb(116, 112, 102), z: 205, r: 230, m: 0 });
    let i = 0;
    for (let y = y0; y < y1; y += 26, i++) {
      const hh = Math.min(26, y1 - y), split = w * (i % 2 ? 0.62 : 0.38);
      block(cx - w / 2, y, split, hh); block(cx - w / 2 + split, y, w - split, hh);
    }
    s.rect(cx - w / 2, y0, 4, y1 - y0, { c: rgba(255, 252, 235, 0.25), z: 180 });
    s.rect(cx + w / 2 - 5, y0, 5, y1 - y0, { c: rgba(10, 10, 8, 0.4), z: 165 });
    // weathered offset cap
    s.shape((c) => { c.moveTo(cx - w / 2 - 5, y0 + 4); c.lineTo(cx - w / 2 + 6, y0 - 16); c.lineTo(cx + w / 2 - 6, y0 - 16); c.lineTo(cx + w / 2 + 5, y0 + 4); c.closePath(); },
      { c: col(stone, 14), z: 235, r: 200, m: 0 });
    s.rect(cx - w / 2 - 5, y0 + 4, w + 10, 5, { c: col(stone, -55), z: 215, r: 200, m: 0 });
    s.occlude(cx - w / 2, y0 + 9, w, 18, 140);
    s.streaks(cx - w / 2, y0 + 9, w, 60, 8, [56, 62, 38], 0.22);
  }
}

// ---------------------------------------------------------------- foliage card, noise, water
function leafCard(k) {
  const S = Math.round(256 * k), c = makeCanvas(S, S), x = context(c);
  x.setTransform(k, 0, 0, k, 0, 0);
  reseed(4242);
  // short twigs
  x.strokeStyle = 'rgb(86,78,56)';
  for (let i = 0; i < 14; i++) {
    const a = rr(0, 6.3), l = rr(40, 100);
    x.lineWidth = rr(1.5, 3);
    x.beginPath(); x.moveTo(128, 140); x.quadraticCurveTo(128 + Math.cos(a + 0.4) * l * 0.5, 140 + Math.sin(a + 0.4) * l * 0.5, 128 + Math.cos(a) * l, 128 + Math.sin(a) * l); x.stroke();
  }
  const N = 330;
  for (let i = 0; i < N; i++) {
    const a = rr(0, Math.PI * 2), lobe = 0.82 + 0.18 * Math.sin(a * 5 + 1.3);
    const d = Math.sqrt(rnd()) * 108 * lobe;
    const px = 128 + Math.cos(a) * d, py = 128 + Math.sin(a) * d * 0.92;
    const len = rr(9, 15), wid = len * rr(0.45, 0.6), rot = a + rr(-1, 1);
    const top = clamp01((230 - py) / 200), back = i / N;
    const v = 92 + top * 70 + back * 38 + rr(-16, 16);
    const g = [v * rr(0.78, 0.94), v + 22, v * rr(0.48, 0.66)];
    x.save(); x.translate(px, py); x.rotate(rot);
    const leaf = () => {
      x.beginPath(); x.moveTo(-len, 0);
      x.quadraticCurveTo(-len * 0.2, -wid * 1.35, len, 0);
      x.quadraticCurveTo(-len * 0.2, wid * 1.35, -len, 0);
    };
    x.fillStyle = col(g, -16); leaf(); x.fill();
    x.save(); leaf(); x.clip();
    x.fillStyle = col(g, 14); x.fillRect(-len, -wid, len * 2, wid);
    x.restore();
    x.strokeStyle = rgba(232, 244, 176, 0.45); x.lineWidth = 0.8;
    x.beginPath(); x.moveTo(-len, 0); x.lineTo(len * 0.7, 0); x.stroke();
    x.restore();
  }
  const data = x.getImageData(0, 0, S, S).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
  n = n || 1;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) { data[i] = r / n; data[i + 1] = g / n; data[i + 2] = b / n; }
  return new THREE.DataTexture(new Uint8Array(data.buffer), S, S, THREE.RGBAFormat);
}

function noiseCanvas(k) {
  const S = Math.round(256 * k), c = makeCanvas(S, S), x = context(c), img = x.createImageData(S, S);
  const o = [field(256, 8, 11), field(256, 16, 12), field(256, 32, 13), field(256, 64, 14), field(256, 128, 15)];
  const inv = 1 / k;
  for (let y = 0; y < S; y++) for (let px = 0; px < S; px++) {
    const j = ((y * inv) | 0) * 256 + ((px * inv) | 0);
    const v = 127.5 + 150 * (o[0][j] * 0.5 + o[1][j] * 0.26 + o[2][j] * 0.14 + o[3][j] * 0.07 + o[4][j] * 0.04);
    const i = (y * S + px) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

function waterNormalCanvas(k) {
  const S = Math.round(512 * k), h = new Float32Array(S * S);
  reseed(31337);
  const waves = [];
  for (let i = 0; i < 28; i++) {
    const f = 2 + i * 0.8, a = rr(-1.1, 1.1) + (i % 5 === 0 ? 1.6 : 0);
    const fx = Math.round(Math.cos(a) * f), fy = Math.round(Math.sin(a) * f);
    if (fx || fy) waves.push([fx, fy, rnd() * 6.283, 1 / Math.pow(Math.hypot(fx, fy), 1.25)]);
  }
  const total = waves.reduce((a, w) => a + w[3], 0);
  const n1 = field(512, 16, 21), n2 = field(512, 64, 22);
  const sin = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) sin[i] = Math.sin((i / 4096) * Math.PI * 2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const j = ((y / k) | 0) * 512 + ((x / k) | 0);
    const warp = n1[j] * 0.09;
    let v = 0;
    for (const w of waves) {
      const ph = (w[0] * x + w[1] * y) / S + w[2] / 6.283 + warp;
      v += sin[((ph - Math.floor(ph)) * 4096) | 0] * w[3];
    }
    h[y * S + x] = 128 + (v / total) * 210 + n1[j] * 14 + n2[j] * 6;
  }
  return normalFromHeight(h, S, S, 11 * k);
}

// ---------------------------------------------------------------- public API
export function createTextures(renderer, { quality = 'high' } = {}) {
  const k = quality === 'low' ? 0.5 : 1;
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const setup = (t, srgb) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const tex = (canvas, srgb = false) => setup(new THREE.CanvasTexture(canvas), srgb);
  const finish = (s, strength, meta) => {
    const data = s.z.getImageData(0, 0, s.W, s.H).data, h = new Float32Array(s.W * s.H);
    for (let i = 0; i < h.length; i++) h[i] = data[i * 4];
    const set = {
      map: tex(s.ac, true),
      normalMap: tex(normalFromHeight(h, s.W, s.H, strength * s.k)),
      roughnessMap: tex(s.oc),
      ...meta,
    };
    if (s.ec) set.emissiveMap = tex(s.ec, true);
    return set;
  };

  const T = {};
  let i = 0;
  for (const [name, [metres, w, h, strength, draw]] of Object.entries(groundDefs())) {
    reseed(100 + i++ * 37);
    const s = new Surf(w, h, k);
    draw(s);
    T[name] = finish(s, strength, { metres });
  }

  const renderDash = renderTile(k, true), renderSmooth = renderTile(k, false), brick = brickTile(k);
  const block = renderTile(k, false);
  {
    // unpainted blockwork: 450 x 225 mm blocks, 7 per bay, 12 courses in 2.4 m
    reseed(61);
    const bw = BAY / 7, bh = BAY / 12;
    block.rect(0, 0, BAY, BAY, { c: rgba(120, 118, 112, 0.16) });
    for (let j = 0; j < 12; j++) {
      block.rect(0, j * bh, BAY, 2, { c: rgb(176, 174, 168), z: 88, r: 242, ao: 215 });
      for (let q = 0; q < 7; q++) {
        const x = q * bw + (j % 2 ? bw / 2 : 0);
        block.rect(x, j * bh + 2, 2, bh - 2, { c: rgb(176, 174, 168), z: 88, r: 242, ao: 215 });
        block.rect(x + 2, j * bh + 2, bw - 2, bh - 2, { c: rgba(90, 88, 80, rnd() * 0.1) });
      }
    }
  }

  const facade = (name, storey, wall, draw, { strength = 2.2, height = BAY, salt = 1 } = {}) => {
    reseed(5000 + salt * 101);
    const s = new Surf(BAY * 4, height, k, true);
    if (wall) tileWall(s, wall);
    draw(s, height / storey);
    T[name] = finish(s, strength, { bayWidth: 3, storey, bays: 4 });
  };

  facade('houseUpper', 2.7, renderDash, (s, p) => house(s, p, false, false), { salt: 1 });
  facade('houseGround', 2.7, renderDash, (s, p) => house(s, p, true, false), { salt: 2 });
  facade('brickUpper', 2.7, brick, (s, p) => house(s, p, false, true), { salt: 1 });
  facade('brickGround', 2.7, brick, (s, p) => house(s, p, true, true), { salt: 2 });
  // Navan's "stone streets" (Ludlow St, Bridge St, parts of Market Square): exposed rubble limestone with red-brick dressings round the openings
  const rubble = (() => { reseed(77); const s = new Surf(BAY, BAY, k); masonry(s, BAY, BAY, 12, 20, 58, 0.6, 0); s.rect(0, 0, BAY, BAY, { c: rgba(132, 112, 82, 0.2) }); stains(s, 6, [40, 40, 38], 20, 60, 0.12); grain(s, 12, 10, 5); return s; })();
  const brickDressing = (s, x, y, w, h) => {
    const bh = 9.5, n = Math.ceil((h + 24) / bh);
    for (let j = 0; j < n; j++) { const yy = y - 22 + j * bh, ext = j % 2 ? 27 : 15; for (const sx of [-1, 1]) s.rect(sx < 0 ? x - ext : x + w, yy + 0.8, ext, bh - 1.6, { c: col([150, 68, 50], rr(-16, 14)), z: 152, r: 225, m: 0 }); }
    const nb = Math.round((w + 54) / 9), bw = (w + 54) / nb;
    for (let i = 0; i < nb; i++) s.rect(x - 27 + i * bw + 0.8, y - 27, bw - 1.6, 25, { c: col([146, 66, 48], rr(-16, 14)), z: 154, r: 225, m: 0 });
  };
  facade('stoneUpper', 3.0, rubble, (s, p) => {
    const w = 0.95 * PX, h = 1.75 * p, y = s.h - (0.72 + 1.75) * p;
    [{ bars: [2, 2], transom: 0.5, lights: [1], curtain: CURTAINS[3] }, { bars: [2, 2], transom: 0.5, lights: [1], blind: 0.4, lit: 'dim' }, { bars: [2, 2], transom: 0.5, lights: [1], curtain: CURTAINS[2], lit: 'warm' }].forEach((o, bay) => {
      const x = bay * BAY + (BAY - w) / 2; brickDressing(s, x, y, w, h); window_(s, x, y, w, h, { ...o, sillColour: [150, 147, 138] });
    });
  }, { salt: 12, strength: 2.6 });
  facade('stoneGround', 2.7, rubble, (s, p) => house(s, p, true, true), { salt: 13, strength: 2.6 });
  facade('townUpper', 3.0, renderSmooth, (s, p) => {
    sashWindow(s, 0, p, { cols: 3, rows: 2, curtain: CURTAINS[3] });
    sashWindow(s, 1, p, { cols: 2, rows: 1, blind: 0.5, lit: 'dim' });
    sashWindow(s, 2, p, { cols: 2, rows: 1, curtain: CURTAINS[1], lit: 'warm', lamp: true });
  }, { salt: 3 });
  facade('shopGround', 3.3, renderSmooth, shop, { salt: 4 });
  facade('pubGround', 3.3, renderSmooth, pub, { salt: 5 });
  facade('officeUpper', 3.2, renderSmooth, (s, p) => office(s, p, false), { salt: 6 });
  facade('officeGround', 3.2, renderSmooth, (s, p) => office(s, p, true), { salt: 7 });
  facade('apartUpper', 2.8, renderSmooth, apartment, { salt: 8 });
  facade('industrial', 4.0, null, industrial, { strength: 2.0, salt: 9 });
  facade('shedWall', 2.4, block, shed, { salt: 10 });
  facade('churchWall', 6.0, null, church, { strength: 2.6, height: 512, salt: 11 });

  T.waterNormal = { normalMap: tex(waterNormalCanvas(k)) };
  T.noise = { map: tex(noiseCanvas(k)) };
  T.leafCard = { map: setup(leafCard(k), true) };

  noiseCache.clear();
  return T;
}
