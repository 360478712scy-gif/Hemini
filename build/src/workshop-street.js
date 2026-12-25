// 工坊的背景：一座流线型的大店，层层货架上摆的就是工坊里这些作品。
// 场景是用 Blender 搭好渲染出来的一张图（脚本在 工坊素材/场景.py），尺寸都知道，所以能按透视还原成一条真有纵深的走廊：
// 镜头可以往里走、往两边看。翻到下面看货时，背景跟着失焦退到后面去。
// 没有显卡加速、或者显卡中途被重置，就退回成一张不动的画。
const heminiStreet = (() => {
  const VS = '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  // V 消失点在屏幕上的位置，S 画的半宽是多少像素，C 镜头挪了多少，A 镜头转了多少，B 失焦，F 景深，D 明暗，L 白天
  const FS = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D T; uniform vec2 R, V, A; uniform vec3 C; uniform float S, B, D, F, L;
// 尺寸和搭场景的脚本一致，都以“走廊半宽”为一：地面在眼睛下面 .381，顶在上面 .8095，走廊长 10.7
const float FLOOR = .381, ROOF = .8095, END = 10.7;
vec3 see(vec2 u, float B) {
  vec2 s = (exp2(B) - 1.) * vec2(.8 / 1920., .8 / 1080.); vec3 c = textureLod(T, u, B).rgb * 2.; float w = 2.;
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.399963, r = sqrt(float(i) + .8) * .74; c += textureLod(T, u + vec2(cos(a), sin(a)) * r * s, B).rgb; w += 1.; }
  return c / w;
}
void main() {
  vec2 q = (vec2(gl_FragCoord.x, R.y - gl_FragCoord.y) - V) / S; vec3 d = vec3(q, 1.);
  d.xz = vec2(d.x * cos(A.x) + d.z * sin(A.x), d.z * cos(A.x) - d.x * sin(A.x)); d.yz = vec2(d.y * cos(A.y) + d.z * sin(A.y), d.z * cos(A.y) - d.y * sin(A.y));
  float sx = d.x < 0. ? -1. : 1., z = (sx - C.x) / (abs(d.x) < 1e-4 ? 1e-4 * sx : d.x); if (d.y > 1e-4) z = min(z, (FLOOR - C.y) / d.y); if (d.y < -1e-4) z = min(z, (-ROOF - C.y) / d.y);
  vec3 P = C + d * z; if (P.z > END) P = C + d * (60. - C.z) / d.z;
  float near = max(P.z, .3); vec2 u = vec2(.5 + .5 * P.x / near, .40 + .88889 * P.y / near); // 对焦在展台那么远的地方，更近和更远的都软一点
  float o1 = 1. / near - .5; vec3 c = see(u, B + F * (o1 > 0. ? o1 * 1.9 : -o1));
  // 画的下沿再往近处就没有了：接成同样颜色的地面
  c = mix(c, mix(vec3(.150, .155, .158), vec3(.790, .800, .808), L), smoothstep(.90, 1.02, u.y)); c = mix(c, vec3(.875, .925, .965), smoothstep(.8, 3.6, B) * .42 * L); o = vec4(c * D, 1.);
}`;
  // 每样东西自己追自己的目标，快慢不一样
  const PACE = { f: 5, x: 5, y: 5, s: 5, cx: 5, cy: 5, cz: 2.6, ax: 5, ay: 5, b: 6.5, d: 6 };
  function create(cv, { src, day, calm, fail, ready: tell }) {
    let gl = null, prog, U = {}, dead = false, raf = 0, last = 0, ready = false, up = false, wait1 = 0, came = 0, w = 0, h = 0, px = 0, py = 0; const now = { f: 0, x: .5, y: .4, s: .7, cx: 0, cy: 0, cz: 0, ax: 0, ay: 0, b: 0, d: 1 }, to = { ...now };
    const still = { aim() { }, point() { }, enter() { }, leave() { }, size() { }, end() { } };      // 画不了时放静止的图，该有的动作一个也不能少
    const flat = why => { if (dead) return; dead = true; W.cancelAnimationFrame(raf); fail?.(why); };
    try { gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true }); const e = gl?.getExtension('WEBGL_debug_renderer_info'); if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(String(gl?.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))) gl = null; } catch { }      /* 处理器冒充的显卡（虚拟机、远程桌面）当没有 */
    if (!gl) { flat('没有 WebGL2'); return still; }
    cv.addEventListener('webglcontextlost', () => flat('显卡被重置了'));
    const make = (k, s) => { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); return x; }, par = gl.getExtension('KHR_parallel_shader_compile');
    try {
      prog = gl.createProgram(); gl.attachShader(prog, make(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    } catch (e) { flat(e.message); return still; }
    const built = () => { if (par && !gl.getProgramParameter(prog, par.COMPLETION_STATUS_KHR)) return false; if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { flat(gl.getProgramInfoLog(prog) || '着色器没有编译成功'); return false; } gl.useProgram(prog); const a = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); for (const n of ['R', 'V', 'A', 'C', 'S', 'B', 'D', 'F', 'L']) U[n] = gl.getUniformLocation(prog, n); gl.uniform1f(U.L, day ? 1 : 0); return true; };
    const img = new W.Image(); img.src = src; img.decode().then(() => {
      if (dead) return; gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      ready = true; size(); wake();
    }, () => flat('画没有读出来'));
    function size() { if (dead) return; const W_ = cv.clientWidth || W.innerWidth, H_ = cv.clientHeight || W.innerHeight, k = Math.min(1, 1400 / W_); w = cv.width = Math.round(W_ * k); h = cv.height = Math.round(H_ * k); gl.viewport(0, 0, w, h); wake(); }
    function frame(ts) {
      raf = 0; if (dead || !ready) return; if (!up) { if (!built()) { if (!dead) raf = W.requestAnimationFrame(frame); return; } up = true; wait1 = 1; if (came && ts - came < 320) start(); } const dt = Math.min(.05, (ts - (last || ts - 16)) / 1000); last = ts; let far = 0;
      for (const k in now) { const e = to[k] - now[k]; if (calm()) now[k] = to[k]; else { now[k] += e * (1 - Math.exp(-dt * PACE[k])); far = Math.max(far, Math.abs(e)); } }
      gl.uniform2f(U.R, w, h); gl.uniform2f(U.V, now.x * w, now.y * h); gl.uniform1f(U.S, now.s * w); gl.uniform3f(U.C, now.cx, now.cy, now.cz); gl.uniform2f(U.A, now.ax, now.ay); gl.uniform1f(U.B, now.b); gl.uniform1f(U.D, now.d); gl.uniform1f(U.F, now.f); gl.drawArrays(gl.TRIANGLES, 0, 3); if (wait1) { wait1 = 0; tell?.(); }
      // 停稳了就不画，不占显卡
      if (far > .0012) raf = W.requestAnimationFrame(frame); else last = 0;
    }
    const start = () => { now.cz = -1.5; now.ay = .05; now.d = to.d * .5; }, wake = () => { if (!dead && !raf) raf = W.requestAnimationFrame(frame); }, lean = () => { to.cx = (to.ox || 0) + px * .05; to.cy = (to.oy || 0) + py * .018; to.ax = px * .022; to.ay = py * .008; };
    return {
      // 看向哪儿。jump 直接到位，不走过去
      aim(o, jump) { if (dead) return; Object.assign(to, o); lean(); delete now.ox; if (jump) for (const k in now) now[k] = to[k]; wake(); },
      point(x, y) { px = x; py = y; lean(); wake(); }, size,
      // 走进来：从街口一直走到柜台前
      enter() { if (up) start(); else came = W.performance.now(); wake(); }, leave() { to.cz = -1.2; wake(); },
      end() { if (dead) return; dead = true; W.cancelAnimationFrame(raf); try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { } }
    };
  }
  return { create };
})();
