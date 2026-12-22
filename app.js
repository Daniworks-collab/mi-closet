import { loadImage, cutout, measure, toBlob, split, join } from "./cut.js";

/* ───────────── the pieces this closet came with ─────────────
   w/h are the cut-out's pixels, bw/ww the share of that width taken by the body (tops) or waistband (bottoms),
   ax where its centre line sits, dy how far the hem sits above the image's lower edge. Added pieces carry the same fields, measured on upload. */
const T0 = [];
const B0 = [];
const DEMO = [...T0.map(x => ({ ...x, k: "top" })), ...B0.map(x => ({ ...x, k: "bot" }))].map(x => ({ ...x, id: x.c, src: "img/" + x.c + ".webp", demo: true }));
const DEMO_ID = new Set(DEMO.map(x => x.id));

const $ = id => document.getElementById(id);
const mod = (a, n) => ((a % n) + n) % n;
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };

/* ───────────── dates ───────────── */
const WD = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"], MO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const pad = (v, k = 2) => String(v).padStart(k, "0");
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const addDays = (d, k) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
const fmt = d => WD[d.getDay()] + " " + d.getDate() + " " + MO[d.getMonth()];
const ISO = /^\d{4}-\d\d-\d\d$/, HEX = /^#[0-9a-f]{6}$/i, UID = /^u-[a-z0-9]{4,12}$/;

/* ───────────── state: this browser first; a signed-in viewer who may write also gets a private copy that follows them ───────────── */
const KEY = "hunting-tooth-v2", OLD = "hunting-tooth-v1";
let S = { v: 2, log: {}, dirty: [], hidden: [], own: [], sound: true, favs: [], cfg: { oc: "", cl: "", dark: false, gears: true, acc: "rojo" } };
const num = (v, a, b, d) => typeof v === "number" && isFinite(v) ? Math.min(b, Math.max(a, v)) : d;
const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
function cleanOwn(a) {
  const out = [], seen = new Set(); if (!Array.isArray(a)) return out;
  for (const x of a.slice(0, 200)) {
    if (!x || typeof x !== "object" || !UID.test(x.id) || seen.has(x.id) || !["top", "bot", "jkt", "shoe", "acc"].includes(x.k)) continue; seen.add(x.id);
    out.push({ id: x.id, k: x.k, c: str(x.c, 8) || "??", n: str(x.n, 60), w: num(x.w, 8, 4000, 600), h: num(x.h, 8, 4000, 600), bw: num(x.bw, .2, 1, .7), ww: num(x.ww, .2, 1, .7), ax: num(x.ax, 0, 1, .5), dy: num(x.dy, 0, .3, 0), tone: HEX.test(x.tone) ? x.tone : "#777777", L: num(x.L, 0, 100, 40), C: num(x.C, 0, 150, 5), earth: !!x.earth, photo: !!x.photo, oc: Array.isArray(x.oc) ? x.oc.filter(o => ["Escuela", "Trabajo", "Gym", "Salir"].includes(o)) : [] });
  }
  return out;
}
const cleanIds = a => Array.isArray(a) ? [...new Set(a.filter(c => typeof c === "string" && c.length <= 16))].slice(0, 400) : [];
const cleanLog = o => { const r = {}; if (o && typeof o === "object") for (const k of Object.keys(o).sort().slice(-400)) { const v = o[k]; if (ISO.test(k) && Array.isArray(v) && v.length === 2 && v.every(s => typeof s === "string" && s.length <= 16)) r[k] = [v[0], v[1]]; } return r; };
const localSave = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } };
try {
  const r = JSON.parse(localStorage.getItem(KEY) || "null");
  if (r && r.v === 2) { S.log = cleanLog(r.log); S.dirty = cleanIds(r.dirty); S.hidden = cleanIds(r.hidden).filter(c => DEMO_ID.has(c)); S.own = cleanOwn(r.own); S.sound = r.sound !== false; if (Array.isArray(r.favs)) S.favs = r.favs.filter(f => f && typeof f.k === "string").slice(0, 100); Object.assign(S.cfg, r.cfg || {}); }
  else {
    const o = JSON.parse(localStorage.getItem(OLD) || "null");       // the first version logged a day number on a fixed 84-day cycle: turn each into the pair it stood for
    if (o && typeof o === "object") {
      const bots = [...B0, null];
      if (o.log && typeof o.log === "object") for (const k of Object.keys(o.log)) { const n = o.log[k]; if (ISO.test(k) && Number.isInteger(n) && n >= 0 && n < 84 && bots[n % 7]) S.log[k] = [T0[n % 12].c, bots[n % 7].c]; }
      S.dirty = cleanIds(o.wash).filter(c => DEMO_ID.has(c)); S.sound = o.sound !== false; localSave();
    }
  }
} catch (e) { }

/* photos of added pieces live in the browser's database, keyed by piece id */
const idb = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => { try { const r = indexedDB.open("hunting-tooth", 1); r.onupgradeneeded = () => r.result.createObjectStore("g"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction("g", mode), q = fn(t.objectStore("g")); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }));
  const lim = q => Promise.race([q, new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 5000))]);      // a frame that may not use the database can leave a request unanswered
  return { get: k => lim(tx("readonly", s => s.get(k))), put: (k, v) => lim(tx("readwrite", s => s.put(v, k))), del: k => lim(tx("readwrite", s => s.delete(k))) };
})();
const urls = new Map(), blobs = new Map(), synced = new Set();
let keeps = true;                                           // false when the browser refuses to store photos
async function loadOwn() {
  await Promise.all(S.own.map(async x => { try { const r = await idb.get(x.id); if (r && r.blob) { blobs.set(x.id, r.blob); urls.set(x.id, URL.createObjectURL(r.blob)); if (r.synced) synced.add(x.id); } } catch (e) { keeps = false; } }));
}

let cloud = null, cloudReady = false, writing = false, again = false, edited = false;
const payload = () => JSON.parse(JSON.stringify({ v: 2, log: S.log, dirty: S.dirty, hidden: S.hidden, own: S.own }));
async function push() {
  if (!cloud || !cloudReady) return; if (writing) { again = true; return; } writing = true;
  try { await cloud.set(payload()); } catch (e) { if (e && e.code === "invalid_argument") { cloud = null; storeNote(); } }
  writing = false; if (again) { again = false; push(); }
}
function save() { edited = true; localSave(); push(); }
async function sendPhoto(id) {
  const meta = S.own.find(x => x.id === id), blob = blobs.get(id); if (!cloud || !cloudReady || !meta || !blob || synced.has(id)) return;
  try { const rec = await split(await loadImage(blob, 720), meta.tone); await cloud.collection("img").doc(id).set(rec); synced.add(id); idb.put(id, { blob, synced: true }).catch(() => { }); } catch (e) { }
}
async function fetchPhoto(id) {
  if (!cloud) return false;
  try { const s = await cloud.collection("img").doc(id).get(); if (!s.exists) return false; const blob = await join(s.data()); blobs.set(id, blob); urls.set(id, URL.createObjectURL(blob)); synced.add(id); idb.put(id, { blob, synced: true }).catch(() => { }); return true; } catch (e) { return false; }
}
function adopt(d) {
  const was = JSON.stringify(payload()), c = { log: cleanLog(d.log), dirty: cleanIds(d.dirty), hidden: cleanIds(d.hidden).filter(x => DEMO_ID.has(x)), own: cleanOwn(d.own) };
  const have = new Set(c.own.map(x => x.id));
  if (!cloudReady && edited) {                             // changes made here before the first answer are kept alongside what was stored
    S.log = cleanLog({ ...c.log, ...S.log }); S.dirty = cleanIds([...c.dirty, ...S.dirty]); S.hidden = cleanIds([...c.hidden, ...S.hidden]); S.own = [...c.own, ...S.own.filter(x => !have.has(x.id))];
  } else {
    const mine = S.own.filter(x => !have.has(x.id) && !synced.has(x.id) && blobs.has(x.id));   // added on this device and not sent yet
    for (const x of S.own) if (!have.has(x.id) && synced.has(x.id)) { idb.del(x.id).catch(() => { }); const u = urls.get(x.id); if (u) URL.revokeObjectURL(u); urls.delete(x.id); blobs.delete(x.id); synced.delete(x.id); }   // removed on another device
    S.log = c.log; S.dirty = c.dirty; S.hidden = c.hidden; S.own = [...c.own, ...mine];
  }
  const now = JSON.stringify(payload());
  if (now !== was) { localSave(); rebuild(); }
  const missing = S.own.filter(x => !urls.has(x.id));
  if (missing.length) Promise.all(missing.map(x => fetchPhoto(x.id))).then(r => { if (r.some(Boolean)) rebuild(); });
  return now !== JSON.stringify({ v: 2, ...c });
}
async function initCloud() {
  try {
    if (!window.claude || !window.claude.use) return;
    const [db, user] = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
    if (!db || !user) return; const uid = await user.id(); if (!uid) return;
    cloud = db.doc("data/users/" + uid + "/state");
    cloud.onSnapshot(snap => {
      let differs = false;
      if (snap.exists && !snap.metadata.hasPendingWrites) { const d = snap.data(); if (d && d.v === 2) differs = adopt(d); }
      if (!snap.metadata.fromCache && !cloudReady) {
        cloudReady = true; storeNote();
        const any = edited || S.own.length || S.dirty.length || S.hidden.length || Object.keys(S.log).length;
        if (snap.exists ? differs : any) push();
        S.own.forEach(x => sendPhoto(x.id));
      }
    }, () => { cloud = null; storeNote(); });
  } catch (e) { cloud = null; }
}
function storeNote() {
  $("store").textContent = cloud && cloudReady ? "Tus prendas y tu registro se guardan en privado en tu cuenta y te siguen a otros dispositivos." : keeps ? "Tus prendas y tu registro se guardan en este navegador. Se quedan en este dispositivo." : "Este navegador no guarda las fotos, así que las prendas que agregues se perderán al recargar.";
}

/* ───────────── the closet and its two wheels ───────────── */
let TOPS = [], BOTS = [];
const BY = new Map();
const Wt = { kind: "top", pos: 0, vel: 0, tgt: 0, n: 0, last: 0, drag: false, spin: null, hold: false, els: [], items: [], ph: null };
const Wb = { kind: "bot", pos: 0, vel: 0, tgt: 0, n: 0, last: 0, drag: false, spin: null, hold: false, els: [], items: [], ph: null };
const curIdx = w => w.n ? mod(w.tgt, w.n) : -1, curItem = w => w.n ? w.items[mod(w.tgt, w.n)] : null;
const near = (d, n) => { d = mod(d, n); return d > n / 2 ? d - n : d; };
const nv = w => Math.max(w.n, 7);                          // a wheel is drawn with at least seven teeth, so a small closet still sits on a wide arc
const isDirty = it => !!it && S.dirty.includes(it.id);
let spinning = false;

const stage = $("stage"), rail = $("rail"), gT = $("gT"), gB = $("gB");
const HANGER = '<svg viewBox="0 0 200 120" aria-hidden="true"><path d="M100 34v-8a11 11 0 1 0-11-11"/><path d="M100 34 18 74a6 6 0 0 0 3 11h158a6 6 0 0 0 3-11Z"/></svg>';
function mkG(it, i, kind) {
  const e = el("div", "g " + kind + (it.photo ? " photo" : "")); e.dataset.k = kind; e.dataset.i = i;
  const im = new Image(); im.alt = ""; im.draggable = false; im.decoding = "async"; im.src = it.src;
  e.append(im, el("span", "tag", it.c), el("span", "stamp", "Sucia")); return e;
}
function mkPh(kind) { const e = el("div", "g free " + kind); e.dataset.k = kind; e.dataset.i = -1; e.innerHTML = HANGER; e.append(el("span", "tag", kind === "top" ? "Sin superiores · agrega uno" : "Sin inferiores · agrega uno")); return e; }
function rebuild(focus) {
  const keep = [curItem(Wt), curItem(Wb)].map(x => x && x.id), was = [curIdx(Wt), curIdx(Wb)];
  const all = [...DEMO.filter(x => !S.hidden.includes(x.id)), ...S.own.filter(x => urls.has(x.id)).map(x => ({ ...x, src: urls.get(x.id) }))];
  TOPS = all.filter(x => x.k === "top"); BOTS = all.filter(x => x.k === "bot");
  BY.clear(); for (const x of DEMO) BY.set(x.id, x); for (const x of S.own) BY.set(x.id, x);
  rail.textContent = "";
  [Wt, Wb].forEach((w, j) => {
    w.items = j ? BOTS : TOPS; w.n = w.items.length; w.els = w.items.map((it, i) => mkG(it, i, w.kind)); w.ph = w.n ? null : mkPh(w.kind);
    rail.append(...w.els); if (w.ph) rail.append(w.ph);
    let i = w.items.findIndex(x => x.id === focus); if (i < 0) i = w.items.findIndex(x => x.id === keep[j]); if (i < 0) i = Math.max(0, Math.min(was[j], w.n - 1));
    w.tgt = w.pos = w.last = i; w.vel = 0; w.spin = null; w.drag = false; if (w.n < 2) w.hold = false;
  });
  spinning = false; buildMap(); buildParts(); layout(); renderAll();
}

const G = { W: 0, H: 0, cx: 0, cy: 0, p: 300, R1: 0, R2: 0, sep: 0, sepT: 0 };
const OV = .035, TOPMAX = .94, BOTMAX = 1.06;
function gearPath(R, N, phase) {
  const m = 2 * R / N, Ra = R + m * .9, Rr = R - m * 1.1, dl = 2 * Math.PI / N; let d = "";
  for (let k = 0; k < N; k++) { const a = phase + k * dl; for (const [r, o] of [[Rr, -.27], [Ra, -.13], [Ra, .13], [Rr, .27]]) { const an = a + o * dl; d += (d ? "L" : "M") + (r * Math.cos(an)).toFixed(1) + " " + (r * Math.sin(an)).toFixed(1); } }
  return d + "Z";
}
function spokes(R, N, r0, r1, phase) { let s = ""; for (let k = 0; k < N; k++) { const a = phase + (k + .5) * 2 * Math.PI / N, c = Math.cos(a), q = Math.sin(a); s += '<line x1="' + (r0 * c).toFixed(1) + '" y1="' + (r0 * q).toFixed(1) + '" x2="' + (r1 * c).toFixed(1) + '" y2="' + (r1 * q).toFixed(1) + '"/>'; } return s; }
const WIDE = 1280;
function layout() {
  const r = stage.getBoundingClientRect(); G.W = r.width; G.H = r.height; if (!G.W) return;
  const wide = G.W >= WIDE, plate = $("plate").getBoundingClientRect();
  const y0 = wide ? 18 : 64, y1 = Math.max(y0 + 200, plate.top - r.top - 10);
  const pW = wide ? Math.min(460, Math.max(250, G.W * .27)) : Math.min(330, G.W * .6);
  G.p = Math.min(pW, (y1 - y0) / (TOPMAX + BOTMAX - 2 * OV - .12));
  const used = (TOPMAX + BOTMAX - 2 * OV - .12) * G.p;
  G.cx = G.W / 2; G.cy = y0 + (y1 - y0 - used) / 2 + (TOPMAX - OV) * G.p;
  const n1 = nv(Wt), n2 = nv(Wb); G.R1 = n1 * G.p / (2 * Math.PI); G.R2 = n2 * G.p / (2 * Math.PI);
  const size = (e, w, h, ox, oy) => { e._w = w; e._h = h; e.style.width = w + "px"; e.style.height = h + "px"; e.style.transformOrigin = ox + "px " + oy + "px"; };
  TOPS.forEach((it, i) => { const w = .5 * G.p / it.bw, h = w * it.h / it.w; size(Wt.els[i], w, h, it.ax * w, h); });
  BOTS.forEach((it, i) => { const w = .4 * G.p / it.ww, h = w * it.h / it.w; size(Wb.els[i], w, h, it.ax * w, 0); });
  if (Wt.ph) size(Wt.ph, .46 * G.p, .276 * G.p, .23 * G.p, .276 * G.p); if (Wb.ph) size(Wb.ph, .46 * G.p, .276 * G.p, .23 * G.p, 0);
  const m1 = 2 * G.R1 / (n1 * 5), m2 = 2 * G.R2 / (n2 * 5);
  gT.innerHTML = '<path class="body" d="' + gearPath(G.R1, n1 * 5, Math.PI / 2) + '"/><circle class="pitch" r="' + G.R1.toFixed(1) + '"/><circle r="' + (G.R1 - m1 * 2.6).toFixed(1) + '"/>' + spokes(G.R1, n1, G.R1 - m1 * 2.6, G.R1 - m1 * 2.6 - G.p * 1.25, Math.PI / 2);
  gB.innerHTML = '<path class="body" d="' + gearPath(G.R2, n2 * 5, -Math.PI / 2 + Math.PI / (n2 * 5)) + '"/><circle class="pitch" r="' + G.R2.toFixed(1) + '"/><circle r="' + (G.R2 - m2 * 2.6).toFixed(1) + '"/><circle r="' + (G.p * .2).toFixed(1) + '"/><circle r="' + (G.p * .05).toFixed(1) + '"/>' + spokes(G.R2, n2, G.R2 - m2 * 2.6, G.p * .2, -Math.PI / 2);
  const pl = $("ptL"), pr = $("ptR"); pl.style.left = (G.cx - .44 * G.p) + "px"; pr.style.left = (G.cx + .44 * G.p) + "px"; pl.style.top = pr.style.top = G.cy + "px";
  draw();
}
function place(w, R, up) {
  const N = nv(w);
  if (w.ph) { const e = w.ph; e.style.visibility = "visible"; e.style.opacity = 1; e.style.transform = "translate(" + (G.cx - e._w / 2).toFixed(1) + "px," + (up ? G.cy - .2 * G.p - e._h : G.cy + .2 * G.p).toFixed(1) + "px)"; return; }
  for (let i = 0; i < w.n; i++) {
    const e = w.els[i]; let d = i - w.pos; d -= w.n * Math.round(d / w.n); const ad = Math.abs(d);
    if (ad > 2.25) { if (e._v !== 0) { e.style.visibility = "hidden"; e._v = 0; } continue; }
    if (e._v !== 1) { e.style.visibility = "visible"; e._v = 1; }
    const th = d * 2 * Math.PI / N, it = w.items[i];
    const x = G.cx + R * Math.sin(th), lift = R * (1 - Math.cos(th));
    const s = 1 - .24 * Math.min(ad, 1) - .08 * Math.min(Math.max(ad - 1, 0), 1);
    let o = ad < 1 ? 1 - .5 * ad : Math.max(0, .5 * (1.9 - ad) / .9);
    if (w.n < 5) o *= Math.max(0, Math.min(1, (w.n / 2 - ad) / .4));       // a piece leaving one side of a small wheel fades before it returns on the other
    const tx = x - it.ax * e._w, ty = up ? G.cy - G.sep - lift + OV * G.p - e._h * (1 - (it.dy || 0)) : G.cy + G.sep + lift - OV * G.p;
    e.style.transform = "translate(" + tx.toFixed(2) + "px," + ty.toFixed(2) + "px) rotate(" + ((up ? -.5 : .4) * th).toFixed(4) + "rad) scale(" + s.toFixed(4) + ")";
    e.style.opacity = o.toFixed(3); e.style.zIndex = (up ? 30 : 20) - Math.round(ad * 4);
    e.style.setProperty("--f", Math.min(1, ad * 3).toFixed(2));
  }
}
function draw() {
  place(Wt, G.R1, true); place(Wb, G.R2, false);
  gT.setAttribute("transform", "translate(" + G.cx.toFixed(1) + " " + (G.cy - G.sep - G.R1).toFixed(1) + ") rotate(" + (Wt.pos * 360 / nv(Wt)).toFixed(3) + ")");
  gB.setAttribute("transform", "translate(" + G.cx.toFixed(1) + " " + (G.cy + G.sep + G.R2).toFixed(1) + ") rotate(" + (-Wb.pos * 360 / nv(Wb)).toFixed(3) + ")");
}

/* ───────────── motion: a spring per wheel, a run-down when spun, a click per tooth ───────────── */
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
let running = false, lastTs = 0, AC = null, lastTick = 0, handled = false;
function unlock() { handled = true; $("hint").classList.add("off"); if (AC || !S.sound) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === "suspended") AC.resume(); } catch (e) { AC = null; } }
function tick(w, land) {
  if (!AC || !S.sound || AC.state !== "running") return; const t = AC.currentTime, hi = w === Wt;
  if (!land) { if (t - lastTick < .026) return; lastTick = t; }
  const o = AC.createOscillator(), f = AC.createBiquadFilter(), g = AC.createGain(), len = land ? .16 : .05;
  o.type = "square"; o.frequency.setValueAtTime(land ? (hi ? 520 : 390) : (hi ? 1900 : 1250), t); o.frequency.exponentialRampToValueAtTime(land ? (hi ? 180 : 130) : (hi ? 700 : 460), t + len * .6);
  f.type = "bandpass"; f.frequency.value = land ? 600 : (hi ? 2400 : 1500); f.Q.value = land ? 1.2 : 3;
  g.gain.setValueAtTime(land ? .11 : .05, t); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  o.connect(f); f.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + len + .01);
}
function frame(ts) {
  const dt = Math.min(.034, (ts - lastTs) / 1000 || .016); lastTs = ts; let live = false, landed = false;
  for (const w of [Wt, Wb]) {
    if (w.drag) live = true;
    else if (w.spin) {
      const u = Math.min(1, (ts - w.spin.t0) / w.spin.dur), e = 1 - Math.pow(1 - u, 4);
      w.pos = w.spin.from + (w.spin.to - w.spin.from) * e; w.vel = 0;
      if (u >= 1) { w.pos = w.tgt; w.spin = null; tick(w, true); landed = true; } live = true;
    }
    else if (still) { w.pos = w.tgt; w.vel = 0; }
    else { const a = 150 * (w.tgt - w.pos) - 20 * w.vel; w.vel += a * dt; w.pos += w.vel * dt; if (Math.abs(w.tgt - w.pos) < .0006 && Math.abs(w.vel) < .004) { w.pos = w.tgt; w.vel = 0; } else live = true; }
    const r = Math.round(w.pos); if (r !== w.last) { w.last = r; tick(w); if (spinning) liveCodes(); }
  }
  const ds = G.sepT - G.sep; if (Math.abs(ds) > .05) { G.sep += ds * Math.min(1, dt * 14); live = true; } else G.sep = G.sepT;
  draw();
  if (spinning && !Wt.spin && !Wb.spin) { spinning = false; G.sepT = 0; renderAll(); live = true; } else if (landed) liveCodes();
  if (live) requestAnimationFrame(frame); else { running = false; rail.classList.remove("moving"); }
}
function kick() { if (!running) { running = true; rail.classList.add("moving"); lastTs = performance.now(); requestAnimationFrame(frame); } }
function changed() { renderAll(); kick(); }
function turn(w, d) { if (w.n > 1 && !spinning) { w.tgt += d; changed(); } }
function gotoTB(t, b) { if (spinning) return; if (t >= 0 && Wt.n) Wt.tgt += near(t - curIdx(Wt), Wt.n); if (b >= 0 && Wb.n) Wb.tgt += near(b - curIdx(Wb), Wb.n); changed(); }
function gotoIds(t, b) { gotoTB(TOPS.findIndex(x => x.id === t), BOTS.findIndex(x => x.id === b)); }

/* Spin: each free wheel runs on and stops on a clean piece picked at random. Nothing is matched. */
function spin() {
  unlock(); if (spinning) return;
  if (!Wt.n || !Wb.n) { toast("Primero agrega un superior y un inferior"); return; }
  if (Wt.hold && Wb.hold) { toast("Las dos ruedas están fijas. Suelta una para girar."); return; }
  const now = performance.now(); let moved = false; const notes = [];
  for (const w of [Wt, Wb]) {
    if (w.hold) continue; const cur = curIdx(w), name = w === Wt ? "superior" : "inferior";
    let pool = []; for (let i = 0; i < w.n; i++) if (i !== cur && !isDirty(w.items[i]) && fits(w.items[i])) pool.push(i);
    if (!pool.length) {
      if ((!isDirty(w.items[cur]) && fits(w.items[cur])) || w.n < 2) { notes.push("No hay otro " + name + " limpio para elegir"); continue; }
      for (let i = 0; i < w.n; i++) if (i !== cur) pool.push(i); notes.push("Ningún " + name + " limpio para esa ocasión");
    }
    let k = mod(pool[Math.floor(Math.random() * pool.length)] - cur, w.n); const least = w === Wt ? 13 : 17; while (k < least) k += w.n;
    w.tgt += k; moved = true;
    if (still) { w.pos = w.tgt; w.last = Math.round(w.pos); } else w.spin = { from: w.pos, to: w.tgt, t0: now, dur: (w === Wt ? 1500 : 2150) + Math.min(700, k * 9) };
  }
  if (notes.length) toast(notes.join(" · "));
  if (!moved) return;
  pickExtras();
  if (still) { renderAll(); draw(); return; }
  spinning = true; G.sepT = Math.max(5, G.p * .022); renderAll(); kick();
}

/* drag a wheel on its own; press a neighbour to bring it to the centre */
let dg = null;
stage.addEventListener("pointerdown", e => {
  if (e.button || spinning) return; const r = stage.getBoundingClientRect();
  dg = { x0: e.clientX, w: e.clientY - r.top < G.cy ? Wt : Wb, moved: false, p0: 0, lx: e.clientX, lt: performance.now(), v: 0, tgt: e.target };
  try { stage.setPointerCapture(e.pointerId); } catch (_) { }
});
stage.addEventListener("pointermove", e => {
  if (!dg || dg.w.n < 2) return; let dx = e.clientX - dg.x0;
  if (!dg.moved) { if (Math.abs(dx) < 6) return; dg.moved = true; dg.p0 = dg.w.pos; dg.x0 = e.clientX; dx = 0; dg.w.drag = true; dg.w.vel = 0; G.sepT = Math.max(6, G.p * .028); stage.classList.add("drag"); unlock(); }
  const now = performance.now(), k = 1 / (G.p * .9);
  if (now > dg.lt) dg.v = .7 * dg.v + .3 * (-(e.clientX - dg.lx) * k / ((now - dg.lt) / 1000));
  dg.lx = e.clientX; dg.lt = now; dg.w.pos = dg.p0 - dx * k; kick();
});
function endDrag(e) {
  if (!dg) return; const d = dg; dg = null; stage.classList.remove("drag");
  if (d.moved) { const w = d.w; w.drag = false; G.sepT = 0; const fl = performance.now() - d.lt < 90 ? Math.max(-2.5, Math.min(2.5, d.v * .16)) : 0; w.tgt = Math.round(w.pos + fl); w.vel = 0; changed(); }
  else if (e.type === "pointerup") {
    unlock(); const g = d.tgt.closest && d.tgt.closest(".g"); if (!g) return;
    const i = +g.dataset.i, w = g.dataset.k === "top" ? Wt : Wb; if (i < 0) { openDlg(w.kind); return; }
    const dl = near(i - curIdx(w), w.n); if (dl) turn(w, dl);
  }
}
stage.addEventListener("pointerup", endDrag); stage.addEventListener("pointercancel", endDrag);
let acc = 0, lastStep = 0, lastWheel = 0;
stage.addEventListener("wheel", e => {
  e.preventDefault(); const now = performance.now(); if (now - lastWheel > 220) acc = 0; lastWheel = now;
  acc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(acc) > 46 && now - lastStep > 115) { unlock(); turn(e.clientY - stage.getBoundingClientRect().top < G.cy ? Wt : Wb, acc > 0 ? 1 : -1); acc = 0; lastStep = now; }
}, { passive: false });
addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key;
  if (k === "Escape") { if (!$("dlg").hidden) closeDlg(); else if (!$("fit").hidden) closeFit(); else sheet(""); return; }
  if (!$("dlg").hidden || !$("fit").hidden) return;
  const tag = e.target && e.target.tagName;
  if (k === "ArrowRight" || k === "ArrowLeft") { unlock(); turn(e.shiftKey ? Wb : Wt, k === "ArrowRight" ? 1 : -1); e.preventDefault(); }
  else if ((k === " " || k === "Spacebar") && tag !== "BUTTON" && tag !== "INPUT") { e.preventDefault(); spin(); }
});

/* ───────────── reading a fit: a description of the two colours, never a verdict ───────────── */
function read(T, B) {
  const r = [], d = T.L - B.L;
  if (T.L < 22 && B.L < 22 && T.C < 9 && B.C < 9) r.push("Todo oscuro");
  else if (d > 26) r.push("Claro sobre oscuro"); else if (d < -26) r.push("Oscuro sobre claro");
  else if (Math.abs(d) < 9) r.push("Tono sobre tono"); else r.push("Poco contraste");
  if (T.earth && B.earth) r.push("tierra sobre tierra"); else if (T.C > 40) r.push("el color manda"); else if (B.denim) r.push("mezclilla");
  if (T.pat && B.pat) r.push(T.pat + " con " + B.pat); else if (T.pat || B.pat) r.push(T.pat || B.pat);
  return r.join(" · ");
}
const counts = () => { const per = {}, pair = {}; for (const k in S.log) { const [t, b] = S.log[k]; per[t] = (per[t] || 0) + 1; per[b] = (per[b] || 0) + 1; pair[t + "|" + b] = (pair[t + "|" + b] || 0) + 1; } return { per, pair }; };
const codeOf = id => { const x = BY.get(id); return x ? x.c : "ya no está"; };
const full = it => it.n ? it.n + (it.m ? " · " + it.m : "") : ({ top: "Superior", bot: "Inferior", jkt: "Chamarra", shoe: "Tenis", acc: "Accesorio" })[it.k];

/* ───────────── panels ───────────── */
const mapEl = $("map"); let cells = [], rowLabels = [], headEls = [];
function buildMap() {
  mapEl.textContent = ""; cells = []; rowLabels = []; headEls = [];
  const NT = TOPS.length, NB = BOTS.length;
  mapEl.classList.toggle("dense", NB > 7); mapEl.classList.toggle("tall", NT > 16);
  if (!NT || !NB) { mapEl.style.gridTemplateColumns = "1fr"; mapEl.append(el("p", "legend", "Agrega al menos un superior y un inferior para llenar el mapa.")); return; }
  mapEl.style.gridTemplateColumns = "44px repeat(" + NB + ",minmax(" + (NB > 7 ? 14 : 20) + "px,1fr))";
  mapEl.append(el("span"));
  BOTS.forEach(b => { const h = el("span", "h"); h.append(el("b", null, b.c), el("i")); h.style.setProperty("--b", b.tone); h.title = b.c + " · " + full(b); mapEl.append(h); headEls.push(h); });
  TOPS.forEach((t, ti) => {
    const r = el("span", "r", t.c); r.title = t.c + " · " + full(t); mapEl.append(r); rowLabels.push(r); cells.push([]);
    BOTS.forEach((b, bi) => { const c = el("button", "c"); c.type = "button"; c.dataset.t = ti; c.dataset.b = bi; c.style.setProperty("--a", t.tone); c.style.setProperty("--b", b.tone); c.title = t.c + " × " + b.c; c.setAttribute("aria-label", c.title); mapEl.append(c); cells[ti].push(c); });
  });
}
mapEl.addEventListener("click", e => { const c = e.target.closest(".c"); if (c) { unlock(); gotoTB(+c.dataset.t, +c.dataset.b); } });

const partsEl = $("parts"); let partRows = {};
function buildParts() {
  partsEl.textContent = ""; partRows = {};
  const sec = (title, items, kind) => {
    partsEl.append(el("h3", null, title));
    items.forEach((it, i) => {
      const li = el("li"), b = el("button", "pr"); b.type = "button"; b.dataset.k = kind; b.dataset.i = i;
      const im = new Image(); im.alt = ""; im.loading = "lazy"; im.src = it.src;
      const pw = el("span", "pw"); b.append(im, el("span", "pc", it.c), el("span", "pn", full(it)), pw);
      const w = el("button", "tg dty", "Sucia"); w.type = "button"; w.dataset.id = it.id;
      const x = el("button", "rm", "×"); x.type = "button"; x.dataset.id = it.id; x.setAttribute("aria-label", "Quitar " + it.c + " del clóset"); x.title = "Quitar del clóset";
      li.append(b, w, x); if (!it.demo) li.append(ocChips(it)); partsEl.append(li); partRows[it.id] = { li, pw, w };
    });
  };
  sec("Rueda de arriba · " + TOPS.length + (TOPS.length === 1 ? " superior" : " superiores"), TOPS, "top"); for (const c in CATS) if (extrasOf(c).length) sec(CATS[c] + " · " + extrasOf(c).length, extrasOf(c).map(x => ({ ...x, src: urls.get(x.id) })), c); sec("Rueda de abajo · " + BOTS.length + (BOTS.length === 1 ? " inferior" : " inferiores"), BOTS, "bot");
  setText($("tParts"), "Clóset · " + (TOPS.length + BOTS.length + Object.keys(CATS).reduce((n, c) => n + extrasOf(c).length, 0)));
  const sm = $("samples"); sm.textContent = "";
  const shown = DEMO.filter(x => !S.hidden.includes(x.id)).length, link = (t, fn) => { const b = el("button", "lnk", t); b.type = "button"; b.onclick = fn; return b; };
  if (shown) sm.append("Quita con × lo que no sea tuyo, o ", link("borra las " + shown + " prendas de ejemplo", () => { S.hidden = DEMO.map(x => x.id); S.dirty = S.dirty.filter(c => !DEMO_ID.has(c)); save(); rebuild(); toast("Listo. Agrega las tuyas desde una foto."); }), ".");
  if (S.hidden.length) { if (shown) sm.append(" "); sm.append(link("Recuperar las " + S.hidden.length + " quitadas", () => { S.hidden = []; save(); rebuild(); }), "."); }
  storeNote();
}
let askT = 0;
partsEl.addEventListener("click", e => {
  const x = e.target.closest(".rm");
  if (x) {
    if (!x.classList.contains("ask")) { partsEl.querySelectorAll(".rm.ask").forEach(o => { o.classList.remove("ask"); o.textContent = "×"; }); x.classList.add("ask"); x.textContent = "¿Quitar?"; clearTimeout(askT); askT = setTimeout(() => { x.classList.remove("ask"); x.textContent = "×"; }, 3500); return; }
    clearTimeout(askT); removePiece(x.dataset.id); return;
  }
  const w = e.target.closest(".tg"); if (w) { toggleDirty(w.dataset.id); return; }
  const b = e.target.closest(".pr"); if (b) { unlock(); if (CATS[b.dataset.k]) { pick[b.dataset.k] = extrasOf(b.dataset.k)[+b.dataset.i].id; renderAll(); sheet(""); return; } const wh = b.dataset.k === "top" ? Wt : Wb, dl = near(+b.dataset.i - curIdx(wh), wh.n); if (dl) turn(wh, dl); }
});
const weekEl = $("week");
weekEl.addEventListener("click", e => { const b = e.target.closest("button"); if (b && b.dataset.t) { unlock(); gotoIds(b.dataset.t, b.dataset.b); } });

function codesInto(node, a, b) { node.textContent = ""; node.append(a, el("i", null, "×"), b); }
function liveCodes() { const a = Wt.n ? Wt.items[mod(Math.round(Wt.pos), Wt.n)] : null, b = Wb.n ? Wb.items[mod(Math.round(Wb.pos), Wb.n)] : null; codesInto($("pCodes"), a ? a.c : "—", b ? b.c : "—"); }
function renderAll() {
  const now = new Date(), key = ymd(now), T = curItem(Wt), B = curItem(Wb), { per, pair } = counts(), today = S.log[key], NT = TOPS.length, NB = BOTS.length;
  const wornNow = !!(today && T && B && today[0] === T.id && today[1] === B.id);
  // plate
  if (spinning) liveCodes(); else codesInto($("pCodes"), T ? T.c : "—", B ? B.c : "—");
  setText($("pRead"), spinning ? "Girando…" : T && B ? read(T, B) : "Agrega un superior y un inferior para empezar");
  const nm = (node, it, empty) => { node.textContent = ""; if (!it) { node.textContent = empty; return; } node.append(el("b", null, it.c), full(it)); };
  nm($("pTop"), spinning && !Wt.hold ? null : T, spinning ? "…" : "Sin superiores"); nm($("pBot"), spinning && !Wb.hold ? null : B, spinning ? "…" : "Sin inferiores");
  const tg = (b, on, a, z, off) => { b.setAttribute("aria-pressed", on); setText(b, on ? z : a); b.disabled = off; };
  tg($("hTop"), Wt.hold, "Fijar", "Fija", Wt.n < 2 || spinning); tg($("hBot"), Wb.hold, "Fijar", "Fija", Wb.n < 2 || spinning);
  tg($("wTop"), isDirty(T), "Ensuciar", "Sucia ✓", !T || spinning); tg($("wBot"), isDirty(B), "Ensuciar", "Sucia ✓", !B || spinning);
  const bw = $("bWear"); bw.disabled = !T || !B || spinning; bw.setAttribute("aria-pressed", wornNow); setText(bw, wornNow ? "Usado hoy ✓" : "Usar hoy");
  $("b3d").disabled = $("bMe").disabled = !T || !B || spinning; $("bSpin").disabled = spinning;
  // log
  const cleanT = TOPS.filter(x => !isDirty(x)).length, cleanB = BOTS.filter(x => !isDirty(x)).length, nd = NT + NB - cleanT - cleanB;
  let wornFits = 0; for (const t of TOPS) for (const b of BOTS) if (pair[t.id + "|" + b.id]) wornFits++;
  setText($("cDate"), fmt(now) + " " + now.getFullYear()); setText($("cNum"), String(cleanT * cleanB)); setText($("cOf"), "/" + NT * NB); setText($("mNum"), String(cleanT * cleanB));
  const rel = $("cRel"); rel.textContent = ""; if (nd) rel.append(el("b", null, nd + (nd === 1 ? " prenda sucia" : " prendas sucias")), " · "); rel.append(wornFits + (wornFits === 1 ? " outfit usado" : " outfits usados"));
  const ct = $("cToday"); ct.textContent = "";
  if (today) {
    const a = BY.get(today[0]), b = BY.get(today[1]), ch = el("i", "chip"); ch.style.setProperty("--a", a ? a.tone : "#999"); ch.style.setProperty("--b", b ? b.tone : "#999");
    const go = el("button", null, codeOf(today[0]) + " × " + codeOf(today[1])); go.type = "button"; go.style.fontWeight = 600; go.onclick = () => { unlock(); gotoIds(today[0], today[1]); };
    const un = el("button", "lnk", "Quitar"); un.type = "button"; un.onclick = () => { delete S.log[key]; save(); renderAll(); toast("Quitado de hoy"); };
    ct.append(ch, go, un);
  } else ct.append(el("span", "none", "Sin registro. Gira y toca Usar hoy."));
  weekEl.textContent = "";
  for (let j = 0; j < 7; j++) {
    const d = addDays(now, -j), v = S.log[ymd(d)], li = el("li"), bt = el("button"); bt.type = "button";
    bt.append(el("span", "wd", j === 0 ? "Hoy" : WD[d.getDay()] + " " + d.getDate()));
    if (v) {
      const a = BY.get(v[0]), b = BY.get(v[1]), ch = el("i", "chip"); ch.style.setProperty("--a", a ? a.tone : "#999"); ch.style.setProperty("--b", b ? b.tone : "#999");
      bt.append(ch, el("span", "cd", codeOf(v[0]) + " × " + codeOf(v[1]))); bt.dataset.t = v[0]; bt.dataset.b = v[1];
      li.className = (j === 0 ? "now " : "") + (T && B && v[0] === T.id && v[1] === B.id ? "on" : "");
    } else { bt.append(el("span", "cd", "—")); bt.disabled = true; li.className = (j === 0 ? "now " : "") + "none"; }
    li.append(bt); weekEl.append(li);
  }
  // map
  const ti = curIdx(Wt), bi = curIdx(Wb);
  for (let t = 0; t < cells.length; t++) for (let b = 0; b < cells[t].length; b++) {
    const c = cells[t][b], tt = TOPS[t], bb = BOTS[b], cnt = pair[tt.id + "|" + bb.id] || 0, cls = "c" + (t === ti && b === bi && !spinning ? " cur" : "") + (today && today[0] === tt.id && today[1] === bb.id ? " today" : "") + (cnt ? " worn" : "") + (isDirty(tt) || isDirty(bb) ? " dirty" : "");
    if (c.className !== cls) c.className = cls;
    const tip = tt.c + " × " + bb.c + (cnt ? " · usado " + cnt + (cnt === 1 ? " vez" : " veces") : "") + (isDirty(tt) || isDirty(bb) ? " · sucio" : ""); if (c.title !== tip) { c.title = tip; c.setAttribute("aria-label", tip); }
  }
  rowLabels.forEach((r, i) => r.classList.toggle("on", i === ti && !spinning)); headEls.forEach((h, i) => h.classList.toggle("on", i === bi && !spinning));
  const ms = $("mStat"); ms.textContent = ""; ms.append(el("b", null, String(wornFits)), " de " + NT * NB + " outfits usados");
  // closet list, wheel tags, header
  for (const it of [...TOPS, ...BOTS]) { const r = partRows[it.id]; if (!r) continue; const w = isDirty(it); r.li.className = (w ? "dirty " : "") + (it === T || it === B ? "on" : ""); setText(r.pw, "×" + (per[it.id] || 0)); r.w.setAttribute("aria-pressed", w); }
  for (const w of [Wt, Wb]) w.els.forEach((e, i) => { e.classList.toggle("dirty", isDirty(w.items[i])); e.classList.toggle("held", w.hold && i === curIdx(w) && !spinning); });
  const lb = $("laundry"), dn = S.dirty.filter(c => BY.has(c)).length; setText(lb, "Ropa lavada (" + dn + ")"); lb.disabled = !dn;
  const f = $("formula"); f.textContent = ""; f.append(NT + (NT === 1 ? " superior × " : " superiores × ") + NB + (NB === 1 ? " inferior = " : " inferiores = ") + NT * NB + (NT * NB === 1 ? " outfit · " : " outfits · "), el("em", null, "gira para elegir"));
  if (!$("fit").hidden) renderFit();
  mejorasRender();
}

/* ───────────── actions ───────────── */
let toastT = 0;
function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2800); }
function toggleDirty(id) { if (!id) return; const i = S.dirty.indexOf(id); if (i < 0) S.dirty.push(id); else S.dirty.splice(i, 1); save(); renderAll(); }
function removePiece(id) {
  const it = BY.get(id); if (!it) return;
  if (it.demo) S.hidden.push(id);
  else {
    S.own = S.own.filter(x => x.id !== id); idb.del(id).catch(() => { }); const u = urls.get(id); if (u) URL.revokeObjectURL(u); urls.delete(id); blobs.delete(id);
    if (cloud && synced.has(id)) cloud.collection("img").doc(id).delete().catch(() => { }); synced.delete(id);
  }
  S.dirty = S.dirty.filter(c => c !== id); save(); rebuild(); toast(it.c + " se quitó del clóset");
}
$("hTop").onclick = () => { Wt.hold = !Wt.hold; renderAll(); }; $("hBot").onclick = () => { Wb.hold = !Wb.hold; renderAll(); };
$("wTop").onclick = () => { const T = curItem(Wt); if (T) toggleDirty(T.id); }; $("wBot").onclick = () => { const B = curItem(Wb); if (B) toggleDirty(B.id); };
$("laundry").onclick = () => { const k = S.dirty.filter(c => BY.has(c)).length; S.dirty = []; save(); renderAll(); toast(k + (k === 1 ? " prenda limpia" : " prendas limpias") + " de vuelta en las ruedas"); };
$("bSpin").onclick = spin;
$("bWear").onclick = () => {
  unlock(); const T = curItem(Wt), B = curItem(Wb); if (!T || !B || spinning) return; const key = ymd(new Date()), v = S.log[key];
  if (!(v && v[0] === T.id && v[1] === B.id)) { S.log[key] = [T.id, B.id]; save(); renderAll(); toast("Registrado el " + fmt(new Date()) + ": " + T.c + " × " + B.c); }
  openFit();
};
$("b3d").onclick = () => { unlock(); openFit(); };
const sndShow = () => { for (const b of [$("snd"), $("snd2")]) { b.setAttribute("aria-pressed", S.sound); b.textContent = S.sound ? "Con sonido" : "Sin sonido"; } };
$("snd").onclick = $("snd2").onclick = () => { S.sound = !S.sound; localSave(); sndShow(); if (S.sound) { unlock(); tick(Wt); } };
sndShow();
function tab(which) { const m = which === "map"; $("tMap").setAttribute("aria-selected", m); $("tParts").setAttribute("aria-selected", !m); $("pMap").hidden = !m; $("pParts").hidden = m; }
$("tMap").onclick = () => tab("map"); $("tParts").onclick = () => tab("parts");
function sheet(name) {
  if (name) document.body.dataset.sheet = name; else delete document.body.dataset.sheet;
  document.querySelectorAll("#nav button").forEach(b => b.setAttribute("aria-pressed", b.dataset.sheet === name));
  if (name === "map") tab("map"); if (name === "parts") tab("parts");
}
$("nav").addEventListener("click", e => { const b = e.target.closest("button"); if (b) sheet(document.body.dataset.sheet === b.dataset.sheet ? "" : b.dataset.sheet); });
$("scrim").onclick = () => sheet("");
if (matchMedia("(pointer:coarse)").matches) $("hint").textContent = "Gira o desliza una rueda";

/* ───────────── adding a piece from a photo ───────────── */
const D = { queue: [], src: null, res: null, raf: 0, added: 0, busy: false };
const kindOf = () => document.querySelector('#dlgF input[name=kind]:checked').value, keepOf = () => document.querySelector('#dlgF input[name=cut]:checked').value === "keep";
function nextCode(kind) { const used = new Set([...BY.values()].map(x => x.c)), pre = { top: "TP-", bot: "BT-", jkt: "CH-", shoe: "TN-", acc: "AC-" }[kind]; let n = (kind === "top" ? TOPS : kind === "bot" ? BOTS : extrasOf(kind)).length + 1; while (used.has(pre + pad(n))) n++; return pre + pad(n); }
function dMsg(t, warn) { const m = $("dMsg"); m.textContent = t || ""; m.classList.toggle("warn", !!warn); }
function clearPhoto(msg) {
  D.src = D.res = null; $("drop").classList.add("empty"); $("prev").hidden = true; $("dropT").textContent = "Elige fotos o suéltalas aquí";
  $("dAdd").disabled = true; $("dSkip").hidden = true; $("nm").value = ""; $("cd").value = ""; $("tol").value = 50; $("tolRow").hidden = false;
  document.querySelector('#dlgF input[name=cut][value=cut]').checked = true; dMsg(msg || "");
}
function openDlg(kind) { sheet(""); D.queue = []; D.added = 0; clearPhoto(); if (kind) document.querySelector('#dlgF input[name=kind][value=' + kind + ']').checked = true; $("dlg").hidden = false; }
function closeDlg() { $("dlg").hidden = true; D.queue = []; D.src = D.res = null; }
function compute(first) {
  if (!D.src) return; const keep = keepOf(); D.res = cutout(D.src, { tol: +$("tol").value, keep });
  const c = D.res.canvas, pv = $("prev"); pv.width = c.width; pv.height = c.height; pv.getContext("2d").drawImage(c, 0, 0); pv.hidden = false;
  if (first && !CATS[kindOf()]) { const k = c.height / c.width > 1.22 ? "bot" : "top"; document.querySelector('#dlgF input[name=kind][value=' + k + ']').checked = true; $("cd").value = nextCode(k); }
    else if (first) $("cd").value = nextCode(kindOf());
  $("tolRow").hidden = keep || D.res.mode === "alpha";
  dMsg(D.res.note || (D.res.mode === "alpha" ? "Ya viene recortada, entra tal cual." : D.queue.length ? D.queue.length + (D.queue.length === 1 ? " foto más" : " fotos más") + " después de esta." : ""), !!D.res.note);
  $("drop").classList.remove("empty"); $("dropT").textContent = "Toca para cambiar la foto"; $("dAdd").disabled = false; $("dSkip").hidden = !D.queue.length;
}
async function nextPhoto() {
  const f = D.queue.shift();
  if (!f) { clearPhoto(D.added ? D.added + (D.added === 1 ? " prenda agregada." : " prendas agregadas.") + " Elige más o cierra." : ""); return; }
  clearPhoto("Leyendo la foto…");
  try { D.src = await loadImage(f); } catch (e) { clearPhoto(); dMsg("No se pudo leer el archivo como foto. Sirven JPG, PNG y WebP.", true); if (D.queue.length) setTimeout(nextPhoto, 900); return; }
  compute(true);
}
function takeFiles(list) { const fs = [...list].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)); if (!fs.length) { dMsg("Esos archivos no son fotos.", true); return; } D.queue.push(...fs); nextPhoto(); }
$("file").addEventListener("change", e => { takeFiles(e.target.files); e.target.value = ""; });
const drop = $("drop");
drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); }); drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer && e.dataTransfer.files) takeFiles(e.dataTransfer.files); });
$("tol").addEventListener("input", () => { cancelAnimationFrame(D.raf); D.raf = requestAnimationFrame(() => compute(false)); });
$("dlgF").addEventListener("change", e => { if (e.target.name === "cut") compute(false); if (e.target.name === "kind" && /^(TP|BT|CH|TN|AC)-\d+$/.test($("cd").value)) $("cd").value = nextCode(kindOf()); });
$("dlgF").addEventListener("submit", async e => {
  e.preventDefault(); if (!D.res || D.busy) return; D.busy = true; $("dAdd").disabled = true;
  try {
    const kind = kindOf(), m = measure(D.res.canvas, kind === "bot" ? "bot" : "top", D.res.mode), id = "u-" + (Math.random().toString(36) + "00000000").slice(2, 10);
    const code = $("cd").value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 8) || nextCode(kind), name = $("nm").value.trim().slice(0, 60);
    const blob = await toBlob(D.res.canvas);
    blobs.set(id, blob); urls.set(id, URL.createObjectURL(blob)); S.own.push({ id, k: kind, c: code, n: name, ...m });
    try { await idb.put(id, { blob, synced: false }); } catch (err) { keeps = false; }
    save(); rebuild(id); D.added++; sendPhoto(id); toast(code + " agregada a tu clóset");
    await nextPhoto();
  } catch (err) { dMsg("No se pudo guardar la prenda. Prueba con una foto más chica.", true); $("dAdd").disabled = false; }
  D.busy = false;
});
$("dSkip").onclick = nextPhoto; $("dClose").onclick = closeDlg;
$("dlg").addEventListener("pointerdown", e => { if (e.target === $("dlg")) closeDlg(); });
$("add").onclick = () => openDlg(); $("addRow").onclick = () => openDlg();

/* ───────────── the fit, standing up ───────────── */
let fitMod = null, fitApi = null, fitNow = null;
const imgs = new Map();
function imgOf(it) {
  if (!imgs.has(it.src)) imgs.set(it.src, new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = it.src; }));
  return imgs.get(it.src);
}
function renderFit() {
  if (!fitNow) return; const T = BY.get(fitNow.t), B = BY.get(fitNow.b); if (!T || !B) { closeFit(); return; }
  const now = new Date(), v = S.log[ymd(now)], logged = !!(v && v[0] === T.id && v[1] === B.id), k = $("fKick"); k.textContent = "";
  if (logged) k.append(el("b", null, "Outfit de hoy"), " · " + fmt(now)); else k.append("Vista previa · sin registrar");
  codesInto($("fCodes"), T.c, B.c); setText($("fRead"), read(T, B)); setText($("fNames"), full(T) + " / " + full(B));
  const both = isDirty(T) && isDirty(B), fd = $("fDirty"); fd.disabled = both; setText(fd, both ? "Ambas sucias ✓" : "Ensuciar ambas");
  $("fUndo").hidden = !logged; $("fWear").hidden = logged;
}
async function openFit() {
  const T = curItem(Wt), B = curItem(Wb); if (!T || !B) return; sheet(""); const me = fitNow = { t: T.id, b: B.id };
  $("fit").hidden = false; $("fitFlat").hidden = true; renderFit();
  try { fitMod = fitMod || await import("./fit.js"); fitApi = fitApi || fitMod.createFit($("fitC"), { still, OV }); } catch (e) { fitApi = null; }
  const [a, b] = await Promise.all([imgOf(T), imgOf(B)]); if (fitNow !== me) return;
  if (fitApi && a && b) { $("fitC").hidden = false; $("fHint").hidden = false; fitApi.show(T, B, a, b); }
  else {                                                   // no 3D here: lay the two pieces flat, one over the other
    $("fitC").hidden = true; $("fHint").hidden = true; const box = $("fitFlat"), r = $("fit").getBoundingClientRect(), wT = .5 / T.bw, wB = .4 / B.ww, hT = wT * T.h / T.w, hB = wB * B.h / B.w;
    const U = Math.min((r.width - 40) / Math.max(wT, wB), (r.height - 190) / (hT + hB)); box.textContent = ""; box.hidden = false;
    if (a) { const i = a.cloneNode(); i.alt = ""; i.style.width = wT * U + "px"; i.style.position = "relative"; i.style.zIndex = 2; box.append(i); }
    if (b) { const i = b.cloneNode(); i.alt = ""; i.style.width = wB * U + "px"; i.style.marginTop = -(2 * OV + (T.dy || 0) * hT) * U + "px"; box.append(i); }
  }
}
function closeFit() { $("fit").hidden = true; fitNow = null; if (fitApi) fitApi.stop(); }
$("fDone").onclick = closeFit;
$("fWear").onclick = () => { if (!fitNow) return; S.log[ymd(new Date())] = [fitNow.t, fitNow.b]; save(); renderAll(); toast("Registrado el " + fmt(new Date())); };
$("fUndo").onclick = () => { delete S.log[ymd(new Date())]; save(); renderAll(); toast("Quitado de hoy"); };
$("fDirty").onclick = () => { if (!fitNow) return; for (const id of [fitNow.t, fitNow.b]) if (!S.dirty.includes(id)) S.dirty.push(id); save(); renderAll(); toast("Las dos quedaron como sucias"); };


/* ───────────── mejoras: extras, ocasión, clima, favoritos y diseño ───────────── */
const CATS = { jkt: "Chamarras", shoe: "Tenis", acc: "Accesorios" };
const OCS = ["Escuela", "Trabajo", "Gym", "Salir"];
const pick = { jkt: null, shoe: null, acc: null };
const extrasOf = k => S.own.filter(x => x.k === k && urls.has(x.id));
const fits = it => !S.cfg.oc || !it.oc || !it.oc.length || it.oc.includes(S.cfg.oc);
const usable = k => extrasOf(k).filter(x => fits(x) && !isDirty(x));
const rnd = a => a[Math.floor(Math.random() * a.length)];
function pickExtras() {
  for (const k in CATS) { const p = (k === "jkt" && S.cfg.cl === "calor") ? [] : usable(k); const o = p.filter(x => x.id !== pick[k]); pick[k] = p.length ? rnd(o.length ? o : p).id : null; }
}
function cycle(k) { const ids = [null, ...extrasOf(k).map(x => x.id)]; pick[k] = ids[(ids.indexOf(pick[k]) + 1) % ids.length]; renderAll(); }
const curPicks = () => Object.values(pick).filter(id => id && BY.has(id));
const favKey = () => { const T = curItem(Wt), B = curItem(Wb); return T && B ? T.id + "|" + B.id : ""; };
function score(t, b) {
  let s = Math.min(Math.abs(t.L - b.L), 45) / 45;                       // contraste de claro y oscuro
  s += (t.C < 12 || b.C < 12) ? 1 : (t.earth && b.earth ? .7 : 0);      // al menos una pieza neutra
  if (S.cfg.cl === "calor") s += (t.L + b.L) / 200; if (S.cfg.cl === "frio") s += (200 - t.L - b.L) / 200;
  return s + Math.random() * .5;
}
function suggest() {
  unlock(); if (spinning) return;
  const ok = x => fits(x) && !isDirty(x), tops = TOPS.filter(ok), bots = BOTS.filter(ok);
  if (!tops.length || !bots.length) { toast("Faltan prendas limpias para esa ocasión"); return; }
  const cur = favKey(), all = [];
  for (const t of tops) for (const b of bots) all.push({ t, b, s: score(t, b) - (t.id + "|" + b.id === cur ? 9 : 0) });
  all.sort((a, b) => b.s - a.s); pickExtras(); gotoIds(all[0].t.id, all[0].b.id); renderAll(); toast("Sugerencia: " + all[0].t.c + " × " + all[0].b.c);
}
function toggleFav() {
  const k = favKey(); if (!k) return; const i = S.favs.findIndex(f => f.k === k);
  if (i < 0) S.favs.unshift({ k, x: curPicks() }); else S.favs.splice(i, 1); save(); renderAll();
}
function mejorasRender() {
  const k = favKey(), on = S.favs.some(f => f.k === k), fb = $("bFav");
  fb.textContent = on ? "♥ Favorito" : "♡ Favorito"; fb.setAttribute("aria-pressed", on); fb.disabled = !k || spinning; $("bSug").disabled = spinning;
  const row = $("pExtra"); row.textContent = "";
  for (const c in CATS) {
    if (!extrasOf(c).length) continue; if (pick[c] && !urls.has(pick[c])) pick[c] = null;
    const b = el("button", "xb"), it = pick[c] && BY.get(pick[c]); b.type = "button"; b.onclick = () => cycle(c);
    if (it) { const im = new Image(); im.alt = it.n || it.c; im.src = urls.get(it.id); b.append(im); }
    b.append(el("span", null, it ? it.c : "Sin " + CATS[c].toLowerCase())); row.append(b);
  }
  const fl = $("favs"); fl.textContent = "";
  for (const f of S.favs) {
    const [t, b] = f.k.split("|"); if (!BY.has(t) || !BY.has(b)) continue;
    const go = el("button", "lnk", "♥ " + [t, b, ...(f.x || [])].filter(i => BY.has(i)).map(codeOf).join(" × ")); go.type = "button";
    go.onclick = () => { unlock(); for (const c in pick) pick[c] = (f.x || []).find(i => BY.get(i) && BY.get(i).k === c) || null; gotoIds(t, b); renderAll(); sheet(""); };
    const li = el("li"); li.append(go); fl.append(li);
  }
  if (!fl.children.length) fl.append(el("li", null, "Aún no tienes favoritos."));
  const top = $("most"); top.textContent = ""; const { per } = counts();
  Object.entries(per).filter(([id]) => BY.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([id, n]) => top.append(el("li", null, codeOf(id) + " · " + (BY.get(id).n || "sin nombre") + " · " + n + (n === 1 ? " vez" : " veces"))));
  if (!top.children.length) top.append(el("li", null, "Usa outfits para ver tu ranking."));
}
function ocChips(it) {
  const d = el("div", "ocs");
  OCS.forEach(o => { const b = el("button", "tg", o); b.type = "button"; b.setAttribute("aria-pressed", !!(it.oc && it.oc.includes(o)));
    b.onclick = e => { e.stopPropagation(); const m = S.own.find(x => x.id === it.id); if (!m) return; m.oc = m.oc || []; m.oc = m.oc.includes(o) ? m.oc.filter(v => v !== o) : [...m.oc, o]; save(); rebuild(); };
    d.append(b); });
  return d;
}
function applyLook() {
  const h = document.documentElement; h.classList.toggle("dark", S.cfg.dark); h.classList.toggle("nogears", !S.cfg.gears); h.dataset.acc = S.cfg.acc;
  $("cDark").textContent = S.cfg.dark ? "Modo oscuro: sí" : "Modo oscuro: no"; $("cGears").textContent = S.cfg.gears ? "Engranes: sí" : "Engranes: no"; $("cAcc").value = S.cfg.acc;
  const m = document.querySelector("meta[name=theme-color]"); if (m) m.content = S.cfg.dark ? "#1c1d20" : "#f1f2ee";
}
function initMejoras() {
  $("oc").value = S.cfg.oc; $("cl").value = S.cfg.cl;
  $("oc").onchange = e => { S.cfg.oc = e.target.value; localSave(); pickExtras(); renderAll(); };
  $("cl").onchange = e => { S.cfg.cl = e.target.value; localSave(); pickExtras(); renderAll(); };
  $("bSug").onclick = suggest; $("bFav").onclick = toggleFav;
  $("cDark").onclick = () => { S.cfg.dark = !S.cfg.dark; localSave(); applyLook(); };
  $("cGears").onclick = () => { S.cfg.gears = !S.cfg.gears; localSave(); applyLook(); };
  $("cAcc").onchange = e => { S.cfg.acc = e.target.value; localSave(); applyLook(); };
  applyLook();
}

/* ───────────── en mí: la ropa sobre una foto propia de cuerpo completo ───────────── */
const ME = { url: null, ratio: .5, sel: "top", ids: {} };
const SPOT = { top: { x: .5, y: .19, w: .3 }, bot: { x: .5, y: .47, w: .24 }, jkt: { x: .5, y: .18, w: .34 }, shoe: { x: .5, y: .9, w: .3 } };
const spot = k => ({ ...SPOT[k], ...((S.cfg.body || {})[k] || {}) });
const setSpot = (k, v) => { S.cfg.body = S.cfg.body || {}; S.cfg.body[k] = { ...spot(k), ...v }; };
const bodyShare = it => it.k === "top" || it.k === "jkt" ? it.bw : it.k === "bot" ? it.ww : 1;
async function meSet(blob) {
  if (ME.url) URL.revokeObjectURL(ME.url); ME.url = URL.createObjectURL(blob);
  const im = new Image(); im.src = ME.url; await im.decode(); ME.ratio = im.naturalWidth / im.naturalHeight; $("meImg").src = ME.url;
}
async function openMe() {
  const T = curItem(Wt), B = curItem(Wb); if (!T || !B || spinning) return; unlock(); sheet(""); closeFit();
  ME.ids = { bot: B.id, top: T.id }; if (pick.jkt) ME.ids.jkt = pick.jkt; if (pick.shoe) ME.ids.shoe = pick.shoe;
  if (!ME.ids[ME.sel]) ME.sel = "top"; $("me").hidden = false;
  if (!ME.url) { try { const r = await idb.get("me"); if (r && r.blob) await meSet(r.blob); } catch (e) { } }
  meDraw();
}
function meDraw() {
  const has = !!ME.url; $("meAsk").hidden = has; $("meBox").hidden = !has; $("meCtl").hidden = !has; $("meDel").hidden = !has;
  if (!has) return;
  const tabs = $("meTabs"); tabs.textContent = "";
  for (const [k, label] of [["top", "Superior"], ["bot", "Inferior"], ["jkt", "Chamarra"], ["shoe", "Tenis"]]) {
    if (!ME.ids[k]) continue; const b = el("button", null, label); b.type = "button"; b.setAttribute("aria-pressed", ME.sel === k); b.onclick = () => { ME.sel = k; meDraw(); }; tabs.append(b);
  }
  const a = $("meArea").getBoundingClientRect(), box = $("meBox"), W = Math.min(a.width, a.height * ME.ratio), H = W / ME.ratio;
  box.style.width = W + "px"; box.style.height = H + "px";
  const layers = $("meLayers"); layers.textContent = "";
  for (const k of ["bot", "top", "jkt", "shoe"]) {
    const id = ME.ids[k], it = id && BY.get(id); if (!it || !urls.has(id)) continue;
    const p = spot(k), im = new Image(), w = p.w / bodyShare(it) * W; im.src = urls.get(id); im.alt = it.n || it.c; im.draggable = false;
    const ax = k === "shoe" ? .5 : it.ax;
    Object.assign(im.style, { width: w + "px", left: (p.x * W - ax * w) + "px", top: (p.y * H) + "px" });
    layers.append(im);
  }
  $("meSize").value = Math.round(spot(ME.sel).w * 100);
}
function initMe() {
  $("bMe").onclick = openMe; $("meClose").onclick = () => { $("me").hidden = true; };
  $("meFile").onchange = async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try { const blob = await toBlob(await loadImage(f, 1400), "image/jpeg", .86); await meSet(blob); try { await idb.put("me", { blob }); } catch (err) { toast("La foto no se pudo guardar"); } meDraw(); }
    catch (err) { toast("No se pudo leer la foto"); }
  };
  $("meDel").onclick = () => { idb.del("me").catch(() => { }); URL.revokeObjectURL(ME.url); ME.url = null; meDraw(); };
  $("meSize").oninput = e => { setSpot(ME.sel, { w: e.target.value / 100 }); localSave(); meDraw(); };
  let dr = null; const box = $("meBox");
  box.onpointerdown = e => { const p = spot(ME.sel); dr = { x: e.clientX, y: e.clientY, p }; box.setPointerCapture(e.pointerId); };
  box.onpointermove = e => { if (!dr) return; const r = box.getBoundingClientRect(); setSpot(ME.sel, { x: dr.p.x + (e.clientX - dr.x) / r.width, y: dr.p.y + (e.clientY - dr.y) / r.height }); meDraw(); };
  box.onpointerup = box.onpointercancel = () => { if (dr) localSave(); dr = null; };
  addEventListener("resize", () => { if (!$("me").hidden) meDraw(); });
}

/* ───────────── start ───────────── */
initMe();
initMejoras();
rebuild();
if (!still) { Wt.pos -= 2.4; Wb.pos -= 2.4; }
kick();
new ResizeObserver(() => { layout(); if (fitApi && !$("fit").hidden) fitApi.resize(); }).observe(stage);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
let dayKey = ymd(new Date());
setInterval(() => { const k = ymd(new Date()); if (k !== dayKey) { dayKey = k; renderAll(); } }, 60000);
loadOwn().then(() => { if (S.own.some(x => urls.has(x.id))) rebuild(); storeNote(); initCloud(); });
