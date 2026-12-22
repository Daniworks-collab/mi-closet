/* Cut a garment out of a photo, in the browser, with no model to download.
   The background is learned from the photo's border, then flooded inward from the edges until the colour changes.
   Works on a plain floor, bed or wall; a dark piece on a dark sofa will not separate, and the caller is told. */

const LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LUT[i] = c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); }
const fl = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
function lab(r, g, b, o, i) {
  const R = LUT[r], G = LUT[g], B = LUT[b];
  const fx = fl((.4124 * R + .3576 * G + .1805 * B) / .95047), fy = fl(.2126 * R + .7152 * G + .0722 * B), fz = fl((.0193 * R + .1192 * G + .9505 * B) / 1.08883);
  o[i] = 116 * fy - 16; o[i + 1] = 500 * (fx - fy); o[i + 2] = 200 * (fy - fz);
}
export function labHex(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200, g = t => t > .206893 ? t * t * t : (t - 16 / 116) / 7.787;
  const X = g(fx) * .95047, Y = g(fy), Z = g(fz) * 1.08883;
  const lin = [3.2406 * X - 1.5372 * Y - .4986 * Z, -.9689 * X + 1.8758 * Y + .0415 * Z, .0557 * X - .204 * Y + 1.057 * Z];
  return "#" + lin.map(v => { v = Math.max(0, Math.min(1, v)); v = v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055; return Math.round(v * 255).toString(16).padStart(2, "0"); }).join("");
}
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const ctx2 = c => c.getContext("2d", { willReadFrequently: true });
const median = a => { a.sort(); return a.length ? a[a.length >> 1] : 0; };

/* A photo file as a canvas no larger than `max` on its long side, turned the way the camera held it. */
export async function loadImage(file, max = 720) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) {
    src = await new Promise((res, rej) => { const im = new Image(), u = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("decode")); }; im.src = u; });
  }
  const W = src.width || src.naturalWidth, H = src.height || src.naturalHeight;
  if (!W || !H) throw new Error("decode");
  const s = Math.min(1, max / Math.max(W, H)), c = mk(Math.max(8, Math.round(W * s)), Math.max(8, Math.round(H * s))), x = ctx2(c);
  x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close();
  return c;
}

function kmeans(P, n, k) {
  const C = new Float32Array(k * 3), cnt = new Int32Array(k), as = new Uint8Array(n);
  let m0 = 0, m1 = 0, m2 = 0; for (let i = 0; i < n; i++) { m0 += P[i * 3]; m1 += P[i * 3 + 1]; m2 += P[i * 3 + 2]; }
  C[0] = m0 / n; C[1] = m1 / n; C[2] = m2 / n;
  const dmin = new Float32Array(n).fill(1e9);
  for (let c = 1; c < k; c++) {                         // farthest-point start, so a second floor or a wall gets its own centre
    let best = 0, bi = 0;
    for (let i = 0; i < n; i++) { const a = P[i * 3] - C[c * 3 - 3], b = P[i * 3 + 1] - C[c * 3 - 2], d = P[i * 3 + 2] - C[c * 3 - 1], q = a * a + b * b + d * d; if (q < dmin[i]) dmin[i] = q; if (dmin[i] > best) { best = dmin[i]; bi = i; } }
    C[c * 3] = P[bi * 3]; C[c * 3 + 1] = P[bi * 3 + 1]; C[c * 3 + 2] = P[bi * 3 + 2];
  }
  for (let it = 0; it < 7; it++) {
    const S = new Float32Array(k * 3); cnt.fill(0);
    for (let i = 0; i < n; i++) { let bq = 1e9, bc = 0; for (let c = 0; c < k; c++) { const a = P[i * 3] - C[c * 3], b = P[i * 3 + 1] - C[c * 3 + 1], d = P[i * 3 + 2] - C[c * 3 + 2], q = a * a + b * b + d * d; if (q < bq) { bq = q; bc = c; } } as[i] = bc; cnt[bc]++; S[bc * 3] += P[i * 3]; S[bc * 3 + 1] += P[i * 3 + 1]; S[bc * 3 + 2] += P[i * 3 + 2]; }
    for (let c = 0; c < k; c++) if (cnt[c]) { C[c * 3] = S[c * 3] / cnt[c]; C[c * 3 + 1] = S[c * 3 + 1] / cnt[c]; C[c * 3 + 2] = S[c * 3 + 2] / cnt[c]; }
  }
  return { C, cnt };
}

function largest(M, w, h) {                               // keep the biggest 4-connected blob
  const lab_ = new Int32Array(w * h), st = new Int32Array(w * h); let best = 0, bl = 0, cur = 0;
  for (let i = 0; i < w * h; i++) {
    if (!M[i] || lab_[i]) continue; cur++; let n = 0, sp = 0; st[sp++] = i; lab_[i] = cur;
    while (sp) { const p = st[--sp], x = p % w; n++;
      if (x > 0 && M[p - 1] && !lab_[p - 1]) { lab_[p - 1] = cur; st[sp++] = p - 1; }
      if (x < w - 1 && M[p + 1] && !lab_[p + 1]) { lab_[p + 1] = cur; st[sp++] = p + 1; }
      if (p >= w && M[p - w] && !lab_[p - w]) { lab_[p - w] = cur; st[sp++] = p - w; }
      if (p < w * h - w && M[p + w] && !lab_[p + w]) { lab_[p + w] = cur; st[sp++] = p + w; } }
    if (n > best) { best = n; bl = cur; }
  }
  for (let i = 0; i < w * h; i++) M[i] = lab_[i] === bl && bl ? 1 : 0;
  return best;
}
function morph(M, w, h, grow) {                           // 3×3 dilate (grow) or erode
  const O = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = grow ? 0 : 1;
    for (let dy = -1; dy <= 1 && (grow ? !v : v); dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy, q = X >= 0 && Y >= 0 && X < w && Y < h ? M[Y * w + X] : 0;
      if (grow ? q : !q) { v = grow ? 1 : 0; break; }
    }
    O[y * w + x] = v;
  }
  return O;
}

/* src: canvas from loadImage. tol 0..100, 50 = automatic. keep: leave the photo whole.
   Returns {canvas, mode: "cut" | "alpha" | "photo", note}. */
export function cutout(src, { tol = 50, keep = false } = {}) {
  const W = src.width, H = src.height, full = ctx2(src).getImageData(0, 0, W, H), px = full.data;
  const whole = note => { const c = mk(W, H); ctx2(c).putImageData(full, 0, 0); return { canvas: c, mode: "photo", note: note || "" }; };
  const crop = (A, mode) => {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (A[y * W + x] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < x0 + 8 || y1 < y0 + 8) return whole("No quedó nada al recortar, así que se conserva la foto completa.");
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(W - 1, x1 + 2); y1 = Math.min(H - 1, y1 + 2);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1, c = mk(cw, ch), out = ctx2(c).createImageData(cw, ch), o = out.data;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = ((y + y0) * W + x + x0) * 4, d = (y * cw + x) * 4; o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2]; o[d + 3] = A[(y + y0) * W + x + x0]; }
    ctx2(c).putImageData(out, 0, 0); return { canvas: c, mode, note: "" };
  };
  if (keep) return whole("");
  let tr = 0, tn = 0; for (let i = 3; i < px.length; i += 28) { tn++; if (px[i] < 200) tr++; }
  if (tr / tn > .03) { const A = new Uint8ClampedArray(W * H); for (let i = 0; i < W * H; i++) A[i] = px[i * 4 + 3]; return crop(A, "alpha"); }

  // work small: the shape is found at about 300 px and snapped to the full photo afterwards
  const s = Math.min(1, 300 / Math.max(W, H)), w = Math.max(8, Math.round(W * s)), h = Math.max(8, Math.round(H * s));
  const sc = mk(w, h), sx = ctx2(sc); sx.imageSmoothingQuality = "high"; sx.drawImage(src, 0, 0, w, h);
  const sd = sx.getImageData(0, 0, w, h).data, raw = new Float32Array(w * h * 3), Lb = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) lab(sd[i * 4], sd[i * 4 + 1], sd[i * 4 + 2], raw, i * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {   // soften weave and grain
    let a = 0, b = 0, c = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 3; a += raw[j]; b += raw[j + 1]; c += raw[j + 2]; n++; }
    const i = (y * w + x) * 3; Lb[i] = a / n; Lb[i + 1] = b / n; Lb[i + 2] = c / n;
  }
  const N = w * h, K = 4;
  const dist = (C, c, L, a, b) => { const dl = (C[c * 3] - L) * .6, da = C[c * 3 + 1] - a, db = C[c * 3 + 2] - b; return Math.sqrt(dl * dl + da * da + db * db); };
  const pick = idx => { const P = new Float32Array(idx.length * 3); for (let i = 0; i < idx.length; i++) { P[i * 3] = Lb[idx[i] * 3]; P[i * 3 + 1] = Lb[idx[i] * 3 + 1]; P[i * 3 + 2] = Lb[idx[i] * 3 + 2]; } return P; };
  const model = (idx, k, minShare) => { const P = pick(idx), { C, cnt } = kmeans(P, idx.length, k), keep = []; for (let c = 0; c < k; c++) if (cnt[c] / idx.length >= minShare) keep.push(c); return { C, keep, cnt, n: idx.length }; };
  const near = (M, i) => { let q = 1e9; for (const c of M.keep) { const d = dist(M.C, c, Lb[i * 3], Lb[i * 3 + 1], Lb[i * 3 + 2]); if (d < q) q = d; } return q; };
  // flood inward from the photo's edges through every pixel `pass` lets through; what is left is the piece
  const carve = pass => {
    const seen = new Uint8Array(N), st = new Int32Array(N); let sp = 0;
    const push = i => { if (!seen[i] && pass(i)) { seen[i] = 1; st[sp++] = i; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (sp) { const p = st[--sp], x = p % w; if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (p >= w) push(p - w); if (p < N - w) push(p + w); }
    let M = new Uint8Array(N); for (let i = 0; i < N; i++) M[i] = seen[i] ? 0 : 1;
    M = morph(M, w, h, false); const area = largest(M, w, h); M = morph(M, w, h, true);
    return { M, frac: area / N };
  };
  // first guess: background is what the border shows, the piece is what the middle shows
  const m = Math.max(2, Math.round(.035 * Math.min(w, h))), bi = [], ci = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (x < m || y < m || x >= w - m || y >= h - m) bi.push(y * w + x); else if (x > w * .36 && x < w * .64 && y > h * .3 && y < h * .7) ci.push(y * w + x); }
  let FG = model(ci, 3, .12), BG = model(bi, K, .1);
  BG.keep = BG.keep.filter(c => { let q = 1e9; for (const f of FG.keep) { const d = dist(BG.C, c, FG.C[f * 3], FG.C[f * 3 + 1], FG.C[f * 3 + 2]); if (d < q) q = d; } return q > 7 || BG.cnt[c] / BG.n > .5; });
  if (!BG.keep.length) return whole("La prenda y el fondo tienen colores muy parecidos, así que se conserva la foto completa. Funciona mejor un piso o sábana lisa.");
  const lean = Math.pow(2, (tol - 50) / 34);
  let r = carve(i => { const b = near(BG, i); return b < 30 * lean && b < near(FG, i) * lean; });
  // second look: relearn both from the first cut, so cuffs, stripes and a second floor are judged by what they turned out to be
  if (r.frac > .03 && r.frac < .97) {
    const inner = morph(morph(r.M, w, h, false), w, h, false), outer = morph(morph(r.M, w, h, true), w, h, true), fi = [], oi = [];
    for (let i = 0; i < N; i++) { if (inner[i]) fi.push(i); else if (!outer[i]) oi.push(i); }
    if (fi.length > 60 && oi.length > 60) {
      FG = model(fi, 4, .04); BG = model(oi, 5, .03);
      r = carve(i => near(BG, i) < near(FG, i) * lean);
    }
  }
  const M = r.M, frac = r.frac;
  if (frac > .93) return whole("La prenda y el fondo tienen colores muy parecidos, así que se conserva la foto completa. Funciona mejor un piso o sábana lisa.");
  if (frac < .03) return whole("Nada resaltó del fondo, así que se conserva la foto completa.");

  // back to full size: scale the mask up, then let each edge pixel's own colour decide which side it is on
  const mc = mk(w, h), mx = ctx2(mc), mi = mx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { mi.data[i * 4] = mi.data[i * 4 + 1] = mi.data[i * 4 + 2] = 255; mi.data[i * 4 + 3] = M[i] ? 255 : 0; }
  mx.putImageData(mi, 0, 0);
  const uc = mk(W, H), ux = ctx2(uc); ux.imageSmoothingQuality = "high"; ux.drawImage(mc, 0, 0, W, H);
  const ua = ux.getImageData(0, 0, W, H).data, A = new Uint8ClampedArray(W * H), t3 = new Float32Array(3);
  for (let i = 0; i < W * H; i++) {
    const a = ua[i * 4 + 3];
    if (a < 12) A[i] = 0; else if (a > 243) A[i] = 255;
    else {
      lab(px[i * 4], px[i * 4 + 1], px[i * 4 + 2], t3, 0);
      let qb = 1e9, qf = 1e9;
      for (const c of BG.keep) { const d = dist(BG.C, c, t3[0], t3[1], t3[2]); if (d < qb) qb = d; }
      for (const c of FG.keep) { const d = dist(FG.C, c, t3[0], t3[1], t3[2]); if (d < qf) qf = d; }
      const own = Math.max(0, Math.min(1, .5 + (qb - qf * lean) / 7)), nearIn = Math.max(0, Math.min(1, (a - 12) / 96));
      A[i] = Math.round(255 * Math.max(own * nearIn, (a - 150) / 105));
    }
  }
  return crop(A, "cut");
}

/* What the wheels and the colour map need to know about a cut-out: its tone, where its body or waistband sits, how wide that is. */
export function measure(canvas, kind, mode) {
  const s = Math.min(1, 220 / canvas.width), w = Math.max(4, Math.round(canvas.width * s)), h = Math.max(4, Math.round(canvas.height * s));
  const c = mk(w, h), x = ctx2(c); x.imageSmoothingQuality = "high"; x.drawImage(canvas, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, on = i => d[i * 4 + 3] > 128, t = new Float32Array(3), ch = [[], [], []];
  const whole = mode === "photo";
  const x0 = whole ? Math.round(w * .3) : 0, x1 = whole ? Math.round(w * .7) : w, y0 = whole ? Math.round(h * .3) : 0, y1 = whole ? Math.round(h * .7) : h;
  for (let y = y0; y < y1; y += 2) for (let X = x0; X < x1; X += 2) { const i = y * w + X; if (!on(i)) continue; lab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], t, 0); ch[0].push(t[0]); ch[1].push(t[1]); ch[2].push(t[2]); }
  const L = median(Float32Array.from(ch[0])), a = median(Float32Array.from(ch[1])), b = median(Float32Array.from(ch[2])), C = Math.hypot(a, b), hue = Math.atan2(b, a) * 180 / Math.PI;
  const out = { w: canvas.width, h: canvas.height, tone: labHex(L, a, b), L: Math.round(L), C: Math.round(C), earth: C >= 8 && C <= 42 && L < 56 && hue > 30 && hue < 100, photo: whole, bw: .78, ww: .8, ax: .5, dy: 0 };
  if (whole) return out;
  const run = y => { let bs = 0, bl = 0, cs = -1; for (let X = 0; X <= w; X++) { const f = X < w && on(y * w + X); if (f && cs < 0) cs = X; if (!f && cs >= 0) { if (X - cs > bl) { bl = X - cs; bs = cs; } cs = -1; } } return [bs, bl]; };
  const band = kind === "top" ? [.8, .93] : [.02, .09], ws = [], cs = [];
  for (let y = Math.floor(h * band[0]); y <= Math.min(h - 1, Math.ceil(h * band[1])); y++) { const [s0, l] = run(y); if (l > 2) { ws.push(l / w); cs.push((s0 + l / 2) / w); } }
  if (ws.length) {
    const width = median(Float32Array.from(ws)), ax = Math.max(.2, Math.min(.8, median(Float32Array.from(cs))));
    out.ax = ax;
    if (kind === "top") { out.bw = Math.max(.38, Math.min(.92, width)); const X = Math.round(ax * (w - 1)); let yh = h - 1; while (yh > 0 && !on(yh * w + X)) yh--; out.dy = Math.max(0, Math.min(.15, 1 - (yh + 1) / h)); }
    else out.ww = Math.max(.3, Math.min(.95, width));
  }
  return out;
}

export const toBlob = (canvas, type = "image/webp", q = .86) => new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error("encode")), type, q));
const readURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const loadURL = u => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("decode")); im.src = u; });

/* A cut-out as two small pieces every browser can write: the colour as a JPEG and the shape as a grey PNG. Together they stay under the size one synced record may hold. */
export async function split(canvas, tone) {
  for (const sc of [1, .8, .62, .48]) {
    const w = Math.max(8, Math.round(canvas.width * sc)), h = Math.max(8, Math.round(canvas.height * sc));
    const rc = mk(w, h), rx = ctx2(rc); rx.fillStyle = tone || "#777"; rx.fillRect(0, 0, w, h); rx.imageSmoothingQuality = "high"; rx.drawImage(canvas, 0, 0, w, h);
    const tc = mk(w, h), tx = ctx2(tc); tx.imageSmoothingQuality = "high"; tx.drawImage(canvas, 0, 0, w, h);
    const td = tx.getImageData(0, 0, w, h), q = td.data; for (let i = 0; i < q.length; i += 4) { q[i] = q[i + 1] = q[i + 2] = q[i + 3]; q[i + 3] = 255; } tx.putImageData(td, 0, 0);
    const rgb = await readURL(await toBlob(rc, "image/jpeg", .8)), a = await readURL(await toBlob(tc, "image/png"));
    if (rgb.length + a.length < 228000) return { rgb, a };
  }
  throw new Error("too large");
}
export async function join(rec) {
  if (!rec || typeof rec.rgb !== "string" || typeof rec.a !== "string" || !rec.rgb.startsWith("data:image/jpeg;base64,") || !rec.a.startsWith("data:image/png;base64,")) throw new Error("bad record");
  const [im, am] = await Promise.all([loadURL(rec.rgb), loadURL(rec.a)]), w = im.naturalWidth, h = im.naturalHeight;
  const c = mk(w, h), x = ctx2(c); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, w, h), ac = mk(w, h), ax = ctx2(ac); ax.drawImage(am, 0, 0, w, h);
  const m = ax.getImageData(0, 0, w, h).data; for (let i = 0; i < m.length; i += 4) d.data[i + 3] = m[i];
  x.putImageData(d, 0, 0); return toBlob(c);
}
