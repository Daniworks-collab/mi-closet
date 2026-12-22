/* The fit, standing up. Each flat cut-out is inflated into a soft volume: the further a point is from the
   garment's edge, the further it stands off the page, up to a body's thickness. Front and back sheets share
   the one photo (the back is the front, darkened: nobody photographed the back). Plain WebGL2, no library. */

const VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec2 aUv;
uniform mat4 uProj, uView; uniform mat3 uRot;
out vec2 vUv; out vec3 vN;
void main(){ vUv=aUv; vN=uRot*aNor; gl_Position=uProj*(uView*vec4(aPos,1.)); }`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vN;
uniform sampler2D uTex; uniform float uTint;
out vec4 o;
void main(){
  vec4 t=texture(uTex,vUv);
  float a=clamp((t.a-.5)/max(fwidth(t.a),1e-4)+.5,0.,1.);
  if(a<.004) discard;
  vec3 n=normalize(vN);
  float d=dot(n,normalize(vec3(-.42,.5,.76)));
  float sh=mix(.5,1.1,smoothstep(-.25,1.,d))*mix(.62,1.,smoothstep(0.,.6,abs(n.z)));
  o=vec4(t.rgb*sh*uTint,a);
}`;
const FVS = `#version 300 es
in vec2 aP; uniform mat4 uProj, uView; uniform float uY, uR; out vec2 vP;
void main(){ vP=aP; gl_Position=uProj*(uView*vec4(aP.x*uR*1.6,uY,aP.y*uR*1.6,1.)); }`;
const FFS = `#version 300 es
precision highp float;
in vec2 vP; uniform vec3 uPaper, uInk, uSignal; out vec4 o;
void main(){
  float r=length(vP)*1.6, ang=atan(vP.y,vP.x), w=fwidth(r)*1.3+.002;
  float shadow=.26*exp(-r*r*5.5);
  float ring=1.-smoothstep(0.,w,abs(r-1.));
  float inner=1.-smoothstep(0.,w,abs(r-.86));
  float dash=(1.-smoothstep(0.,w,abs(r-.93)))*step(.5,fract(ang*36./6.2831853));
  float teeth=step(1.,r)*step(r,1.06)*step(.5,fract(ang*72./6.2831853));
  float k=clamp(shadow+.2*(ring+inner)+.16*dash+.1*teeth,0.,1.);
  float mark=(1.-smoothstep(0.,.03,abs(ang-1.5708)))*step(.86,r)*step(r,1.);
  o=vec4(mix(mix(uPaper,uInk,k),uSignal,mark*.9),1.);
}`;

function program(gl, vs, fs) {
  const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2), m = new Float32Array(16); m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m; };
function view(yaw, pitch, cy, dist) {                       // camera on +z looking at the origin; the figure turns about y, the whole stage tips by pitch
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const r = [c, 0, s, sp * s, cp, -sp * c, -cp * s, sp, cp * c], m = new Float32Array(16);
  m[0] = r[0]; m[4] = r[1]; m[8] = r[2]; m[1] = r[3]; m[5] = r[4]; m[9] = r[5]; m[2] = r[6]; m[6] = r[7]; m[10] = r[8];
  m[12] = r[1] * -cy; m[13] = r[4] * -cy; m[14] = r[7] * -cy - dist; m[15] = 1;
  return { m, r3: new Float32Array([r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]]) };
}

/* Inflate one cut-out. Returns interleaved vertices (pos, normal, uv) for a front and a back sheet, and the triangles. */
function inflate(img, it, kind, OV) {
  const NX = kind === "top" ? 116 : 84, NY = Math.max(10, Math.min(190, Math.round(NX * it.h / it.w))), cw = NX + 1, ch = NY + 1, n = cw * ch;
  const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch; const cx = cv.getContext("2d", { willReadFrequently: true }); cx.imageSmoothingQuality = "high"; cx.drawImage(img, 0, 0, cw, ch);
  const A = cx.getImageData(0, 0, cw, ch).data, d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = A[i * 4 + 3] > 120 ? 1e4 : 0;
  const edge = i => Math.max(.08, (A[i * 4 + 3] - 120) / 135);      // how far inside the outline an edge sample sits, in cells: keeps the rim from stepping
  const at = (x, y) => x < 0 || y < 0 || x >= cw || y >= ch ? 0 : d[y * cw + x];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = y * cw + x; if (d[i]) { const e = edge(i); d[i] = Math.min(d[i], at(x - 1, y) + (at(x - 1, y) ? 1 : e), at(x, y - 1) + (at(x, y - 1) ? 1 : e), at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414); } }
  for (let y = ch - 1; y >= 0; y--) for (let x = cw - 1; x >= 0; x--) { const i = y * cw + x; if (d[i]) { const e = edge(i); d[i] = Math.min(d[i], at(x + 1, y) + (at(x + 1, y) ? 1 : e), at(x, y + 1) + (at(x, y + 1) ? 1 : e), at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414); } }
  const Wd = kind === "top" ? .5 / it.bw : .4 / it.ww, Hd = Wd * it.h / it.w, cell = Wd / NX, cellY = Hd / NY;
  const rad = (kind === "top" ? .125 : .092) / cell, R = Math.max(2, Math.round(rad));
  // the half-width of whatever limb a point belongs to: the largest edge distance nearby, so a sleeve stays a thin tube and the body a deep one
  const tmp = new Float32Array(n), half = new Float32Array(n);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let m = 0; for (let k = Math.max(0, x - R); k <= Math.min(cw - 1, x + R); k++) { const v = d[y * cw + k]; if (v > m) m = v; } tmp[y * cw + x] = m; }
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let m = 0; for (let k = Math.max(0, y - R); k <= Math.min(ch - 1, y + R); k++) { const v = tmp[k * cw + x]; if (v > m) m = v; } half[y * cw + x] = Math.min(m, rad); }
  let z = new Float32Array(n);
  for (let i = 0; i < n; i++) { if (!d[i]) continue; const h = Math.max(half[i], 1), u = 1 - Math.min(d[i] / h, 1); z[i] = h * cell * Math.sqrt(1 - u * u); }
  for (let pass = 0; pass < 2; pass++) { const q = new Float32Array(n); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let s = 0, c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= cw || Y >= ch) continue; s += z[Y * cw + X]; c++; } q[y * cw + x] = d[y * cw + x] ? s / c : 0; } z = q; }
  const y0 = kind === "top" ? Hd * (1 - (it.dy || 0)) - OV : OV, bend = .26;
  const V = new Float32Array(n * 2 * 8), zf = new Float32Array(n), zb = new Float32Array(n), X = new Float32Array(cw);
  for (let x = 0; x < cw; x++) X[x] = (x / NX - it.ax) * Wd;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = y * cw + x, b = -bend * X[x] * X[x]; zf[i] = z[i] + b; zb[i] = -z[i] * .82 + b; }
  const nor = (Z, i, x, y, sign, o) => {
    const xl = Math.max(0, x - 1), xr = Math.min(NX, x + 1), yu = Math.max(0, y - 1), yd = Math.min(NY, y + 1);
    const tx = (xr - xl) * cell, tz = Z[y * cw + xr] - Z[y * cw + xl], ty = -(yd - yu) * cellY, uz = Z[yd * cw + x] - Z[yu * cw + x];
    const nx = ty * tz, ny = uz * tx, nz = -ty * tx, l = Math.hypot(nx, ny, nz) || 1;       // cross((0,ty,uz),(tx,0,tz))
    V[o + 3] = sign * nx / l; V[o + 4] = sign * ny / l; V[o + 5] = sign * nz / l;
  };
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x, yy = y0 - y * cellY;
    for (let s = 0; s < 2; s++) { const o = (i + s * n) * 8; V[o] = X[x]; V[o + 1] = yy; V[o + 2] = s ? zb[i] : zf[i]; nor(s ? zb : zf, i, x, y, s ? -1 : 1, o); V[o + 6] = x / NX; V[o + 7] = y / NY; }
  }
  const on = new Uint8Array(n); for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { let f = 0; for (let dy = -1; dy <= 1 && !f; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy)) { f = 1; break; } on[y * cw + x] = f; }
  const If = [], Ib = [];                                    // front sheet first, then the back, so each can be drawn with its own tint
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const a = y * cw + x, b = a + 1, c = a + cw, e = c + 1; if (!(on[a] || on[b] || on[c] || on[e])) continue;
    If.push(a, c, b, b, c, e); Ib.push(a + n, b + n, c + n, b + n, e + n, c + n);
  }
  return { V, I: new Uint32Array([...If, ...Ib]), Wd, Hd, top: y0, bottom: y0 - Hd };
}

export function createFit(canvas, opt) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const still = !!opt.still, OV = opt.OV || .035, paper = [241 / 255, 242 / 255, 238 / 255], ink = [16 / 255, 17 / 255, 19 / 255], signal = [211 / 255, 38 / 255, 29 / 255];
  const P = program(gl, VS, FS), F = program(gl, FVS, FFS);
  const u = n => gl.getUniformLocation(P, n), fu = n => gl.getUniformLocation(F, n);
  const U = { proj: u("uProj"), view: u("uView"), rot: u("uRot"), tex: u("uTex"), tint: u("uTint") }, FU = { proj: fu("uProj"), view: fu("uView"), y: fu("uY"), r: fu("uR"), paper: fu("uPaper"), ink: fu("uInk"), signal: fu("uSignal") };
  const fvao = gl.createVertexArray(); gl.bindVertexArray(fvao); const fb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const fl = gl.getAttribLocation(F, "aP"); gl.enableVertexAttribArray(fl); gl.vertexAttribPointer(fl, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  const cache = new Map();
  function mesh(img, it, kind) {
    const key = it.id + "|" + it.src; if (cache.has(key)) return cache.get(key);
    if (cache.size > 24) { const [k, m] = cache.entries().next().value; gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vb); gl.deleteBuffer(m.ib); gl.deleteTexture(m.tex); cache.delete(k); }
    const g = inflate(img, it, kind, OV), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, g.V, gl.STATIC_DRAW);
    [["aPos", 3, 0], ["aNor", 3, 12], ["aUv", 2, 24]].forEach(([n, s, o]) => { const l = gl.getAttribLocation(P, n); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 32, o); } });
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.I, gl.STATIC_DRAW); gl.bindVertexArray(null);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const m = { vao, vb, ib, tex, count: g.I.length, half: g.I.length / 2, Wd: g.Wd, top: g.top, bottom: g.bottom }; cache.set(key, m); return m;
  }
  let top = null, bot = null, yaw = 0, pitch = 0, vel = 0, run = false, t0 = 0, last = 0, touched = false, drag = null, floorY = 0, mid = 0, tall = 1, wide = 1;
  function resize() { const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } if (still || !run) render(); }
  function render() {
    if (!top || !bot || !canvas.width) return; const W = canvas.width, H = canvas.height, asp = W / H, fov = .5, tf = Math.tan(fov / 2);
    const dist = Math.max((tall / 2) / tf / .68, (wide / 2) / (tf * asp) / .86), proj = persp(fov, asp, .1, dist + 20), v = view(yaw, .13 + pitch, mid, dist);
    gl.viewport(0, 0, W, H); gl.clearColor(paper[0], paper[1], paper[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.useProgram(F); gl.uniformMatrix4fv(FU.proj, false, proj); gl.uniformMatrix4fv(FU.view, false, v.m); gl.uniform1f(FU.y, floorY); gl.uniform1f(FU.r, Math.max(.5, wide * .52));
    gl.uniform3fv(FU.paper, paper); gl.uniform3fv(FU.ink, ink); gl.uniform3fv(FU.signal, signal); gl.bindVertexArray(fvao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.useProgram(P); gl.uniformMatrix4fv(U.proj, false, proj); gl.uniformMatrix4fv(U.view, false, v.m); gl.uniformMatrix3fv(U.rot, false, v.r3); gl.uniform1i(U.tex, 0); gl.activeTexture(gl.TEXTURE0);
    for (const m of [bot, top]) {                             // trousers first, then the top over a cleared depth: the top always hangs outside the waistband, from every side
      gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindVertexArray(m.vao); gl.bindTexture(gl.TEXTURE_2D, m.tex);
      gl.uniform1f(U.tint, 1); gl.drawElements(gl.TRIANGLES, m.half, gl.UNSIGNED_INT, 0);
      gl.uniform1f(U.tint, .7); gl.drawElements(gl.TRIANGLES, m.half, gl.UNSIGNED_INT, m.half * 4);
    }
    gl.bindVertexArray(null);
  }
  function loop(ts) {
    if (!run) return; const dt = Math.min(.05, (ts - last) / 1000 || .016); last = ts; const t = (ts - t0) / 1000;
    if (!touched) { const k = Math.min(1, t / 1.7), e = 1 - Math.pow(1 - k, 3); yaw = -5.2 * (1 - e) + (k >= 1 ? .3 * Math.sin((t - 1.7) * .6) : 0); }
    else if (!drag) { yaw += vel * dt; vel *= Math.exp(-dt * 2.6); pitch += (0 - pitch) * Math.min(1, dt * 3); }
    render(); requestAnimationFrame(loop);
  }
  canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, t: performance.now() }; touched = true; vel = 0; canvas.classList.add("drag"); try { canvas.setPointerCapture(e.pointerId); } catch (_) { } });
  canvas.addEventListener("pointermove", e => {
    if (!drag) return; const now = performance.now(), dx = e.clientX - drag.x, dy = e.clientY - drag.y, k = 3.4 / Math.max(240, canvas.clientWidth * .5);
    yaw += dx * k; pitch = Math.max(-.2, Math.min(.38, pitch + dy * k * .5)); if (now > drag.t) vel = .6 * vel + .4 * (dx * k / ((now - drag.t) / 1000));
    drag.x = e.clientX; drag.y = e.clientY; drag.t = now; if (still || !run) render();
  });
  const up = () => { if (drag && performance.now() - drag.t > 120) vel = 0; drag = null; canvas.classList.remove("drag"); };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); run = false; cache.clear(); });
  return {
    show(T, B, imgT, imgB) {
      top = mesh(imgT, T, "top"); bot = mesh(imgB, B, "bot");
      floorY = bot.bottom - .05; mid = (top.top + floorY) / 2 + .02; tall = top.top - floorY; wide = Math.max(top.Wd, bot.Wd);
      touched = false; vel = 0; pitch = 0; yaw = still ? 0 : -5.2; drag = null;
      const dpr = Math.min(2, window.devicePixelRatio || 1); canvas.width = Math.max(2, Math.round(canvas.clientWidth * dpr)); canvas.height = Math.max(2, Math.round(canvas.clientHeight * dpr));
      if (still) { run = false; render(); } else if (!run) { run = true; t0 = last = performance.now(); requestAnimationFrame(loop); } else t0 = performance.now();
    },
    stop() { run = false; }, resize, render,
    turn(a) { touched = true; yaw = a; render(); }
  };
}
