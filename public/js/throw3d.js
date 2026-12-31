// A throw to play with, on the home page and /engine/: kubbs, one baton, and where the
// Kubb Engine puts every piece (the file the build records: tools/throws.mjs), drawn with
// the engine's own pieces (wood3d.js). Pick the kubbs and the throw, throw again, slow the
// hit down, move through it by hand, drag to look from another side. It loads when it
// comes near the screen and throws once by itself, except for someone whose device asks
// for less motion: they see the kubbs standing and throw when they like. Without WebGL or
// this script the section stays hidden and the drawn throw under it says the same.
(() => {
  const root = document.querySelector("[data-throws]");
  if (!root) return;
  const canvas = root.querySelector("canvas");
  const find = (name) => root.querySelector(`[data-throw-${name}]`);
  const status = find("status");
  const line = find("line");
  const again = find("again");
  const slow = find("slow");
  const time = find("time");
  const { mul, perspective, lookAt } = window.wood3d || {};
  const gl =
    window.wood3d &&
    canvas.getContext("webgl", {
      antialias: true,
      alpha: false,
      stencil: true,
    });
  if (!gl) return;

  // ---- the ground: mown grass in one-meter stripes and the line the kubbs stand on
  const GVS = `attribute vec3 p; uniform mat4 mvp; varying vec2 g;
void main(){ g = p.xy; gl_Position = mvp * vec4(p, 1.0); }`;
  const GFS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 g; uniform vec2 at; uniform float line; uniform vec3 sky;
float rnd(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 q){ vec2 i = floor(q); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd(i), rnd(i + vec2(1.0, 0.0)), f.x),
    mix(rnd(i + vec2(0.0, 1.0)), rnd(i + vec2(1.0, 1.0)), f.x), f.y); }
void main(){ float r = length(g - at);
  float near = 1.0 - smoothstep(1.5, 5.0, r);
  float stripe = smoothstep(0.48, 0.52, abs(fract(g.y * 0.5) - 0.5) * 2.0);
  vec3 c = mix(vec3(0.35, 0.53, 0.25), vec3(0.40, 0.58, 0.29), stripe);
  c *= 0.93 + 0.14 * noise(g * 9.0) + 0.10 * near * (noise(g * vec2(160.0, 70.0)) - 0.5);
  float paint = (1.0 - smoothstep(0.022, 0.03, abs(g.y - line))) * step(abs(g.x), 2.5);
  c = mix(c, vec3(0.93, 0.94, 0.88), paint * 0.85);
  gl_FragColor = vec4(mix(c, sky, smoothstep(3.0, 9.0, r)), 1.0); }`;
  const SKY = [0.66, 0.8, 0.86];
  let wood, ground;
  try {
    wood = window.wood3d(gl);
    ground = wood.program(GVS, GFS);
  } catch {
    return;
  }
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-14, -8, 0, 14, -8, 0, -14, 22, 0, 14, 22, 0]),
    gl.STATIC_DRAW,
  );
  root.hidden = false;

  // ---- the throws
  let data = null;
  const pick = { setup: "", way: "normal" };
  let play = null; // the throw shown: the build's record of it
  let now = 0; // seconds since the baton left the hand
  let running = false;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const setup = () => data.setups.find((s) => s.id === pick.setup);
  const length = () => play.frames * data.frameDt;

  // where a piece is at `t`: as it stood until it first moves, then between two frames
  const poseAt = (item, body, t, out) => {
    const k = 1 / data.poseScale;
    if (!body) return item.pose.map((n) => n * k);
    const f = t / data.frameDt - body.start;
    const n = body.poses.length / 7;
    if (f <= 0 && body.start > 0) return item.pose.map((v) => v * k);
    const i = Math.min(n - 1, Math.max(0, Math.floor(f)));
    const j = Math.min(n - 1, i + 1);
    const u = Math.min(1, Math.max(0, f - i));
    const a = body.poses.slice(i * 7, i * 7 + 7);
    const b = body.poses.slice(j * 7, j * 7 + 7);
    // a turn and its negative are the same turn: take the near one
    const same =
      a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
    out = a.map((v, c) => (v + (b[c] * (c > 2 ? same : 1) - v) * u) * k);
    const l = Math.hypot(out[3], out[4], out[5], out[6]) || 1;
    for (let c = 3; c < 7; c++) out[c] /= l;
    return out;
  };
  const matrix = ([x, y, z, w, a, b, c]) =>
    new Float32Array([
      1 - 2 * (b * b + c * c),
      2 * (a * b + w * c),
      2 * (a * c - w * b),
      0,
      2 * (a * b - w * c),
      1 - 2 * (a * a + c * c),
      2 * (b * c + w * a),
      0,
      2 * (a * c + w * b),
      2 * (b * c - w * a),
      1 - 2 * (a * a + b * b),
      0,
      x,
      y,
      z,
      1,
    ]);

  // ---- the camera follows the baton in, then stays on the kubbs; drag turns it
  const cam = { yaw: -0.62, pitch: 0.3, dist: 1.4 };
  const draw = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const pieces = play.items.map((item) => {
      const pose = poseAt(item, play.moves[item.id], now);
      return { kind: item.kind, pose, m: matrix(pose) };
    });
    const flying = pieces.find((pc) => pc.kind === "baton").pose;
    const y = setup().y;
    const away = Math.max(0, now < play.hit ? y - flying[1] : 0);
    const s = Math.min(1, away / 2.2);
    const follow = s * s * (3 - 2 * s);
    const at = [
      0,
      y + 0.1 + (flying[1] - y - 0.1) * follow,
      0.1 + (flying[2] - 0.1) * follow * 0.75,
    ];
    const d = cam.dist * (1 + 0.45 * follow) * Math.max(1, 1.15 / (w / h));
    const eye = [
      at[0] + d * Math.cos(cam.pitch) * Math.cos(cam.yaw),
      at[1] + d * Math.cos(cam.pitch) * Math.sin(cam.yaw),
      Math.max(0.06, at[2] + d * Math.sin(cam.pitch)),
    ];
    const vp = mul(
      perspective(0.62, w / h, 0.05, 40),
      lookAt(eye, at, [0, 0, 1]),
    );
    gl.viewport(0, 0, w, h);
    gl.clearColor(...SKY, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(ground.p);
    gl.uniformMatrix4fv(ground.u.mvp, false, vp);
    gl.uniform2f(ground.u.at, at[0], at[1]);
    gl.uniform1f(ground.u.line, y === 8 ? 8 : 99);
    gl.uniform3fv(ground.u.sky, SKY);
    const p = ground.a("p");
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    wood.shadows(vp, pieces);
    wood.draw(vp, eye, "usa", pieces);
  };

  // ---- time: full speed to just before the hit, then slow when that is on
  let frame = 0;
  let last = 0;
  let inView = false;
  const speed = () =>
    slow.getAttribute("aria-pressed") === "true" &&
    now > play.hit - 0.06 &&
    now < play.hit + 0.6
      ? 0.18
      : 1;
  const tick = (t) => {
    frame = 0;
    if (!play) return;
    if (running) {
      if (last) now += Math.min(0.05, (t - last) / 1000) * speed();
      last = t;
      if (now >= length()) {
        now = length();
        running = false;
      }
      time.value = String(Math.round((now / length()) * 1000));
    }
    draw();
    if (running && inView) frame = requestAnimationFrame(tick);
    else last = 0;
  };
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const go = () => {
    now = 0;
    last = 0;
    running = true;
    redraw();
  };
  const show = () => {
    const t = data.throws[`${pick.setup}-${pick.way}`];
    play = {
      ...t,
      moves: Object.fromEntries(t.bodies.map((b) => [b.id, b])),
    };
    const fell = pick.setup === "king" ? "The king is down" : `${t.down} down`;
    line.textContent = `${fell}. Thrown at ${Math.round(t.speed * 3.6)} km/h (${Math.round(t.speed * 2.237)} mph), and it hits after ${t.hit.toFixed(1)} seconds.`;
    for (const b of root.querySelectorAll("button[data-pick]"))
      b.setAttribute(
        "aria-pressed",
        String(pick[b.dataset.pick] === b.dataset.id),
      );
    now = 0;
    time.value = "0";
  };

  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-pick]");
    if (!b || !data) return;
    pick[b.dataset.pick] = b.dataset.id;
    show();
    go();
  });
  again.addEventListener("click", () => data && go());
  slow.addEventListener("click", () =>
    slow.setAttribute(
      "aria-pressed",
      String(slow.getAttribute("aria-pressed") !== "true"),
    ),
  );
  time.addEventListener("input", () => {
    if (!play) return;
    running = false;
    now = (Number(time.value) / 1000) * length();
    redraw();
  });

  // drag to turn; on a touch screen an up or down swipe still scrolls the page
  // (touch-action: pan-y), sideways turns; two fingers come closer
  const pointers = new Map();
  let pinch = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    pinch = 0;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("pointermove", (e) => {
    const was = pointers.get(e.pointerId);
    if (!was || !play) return;
    if (pointers.size === 1) {
      cam.yaw -= (e.clientX - was[0]) * 0.008;
      cam.pitch = Math.min(
        1.45,
        Math.max(0.04, cam.pitch + (e.clientY - was[1]) * 0.006),
      );
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const span = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch)
        cam.dist = Math.min(4, Math.max(0.7, cam.dist * (pinch / span)));
      pinch = span;
    }
    redraw();
  });
  canvas.addEventListener("keydown", (e) => {
    const turn = { ArrowLeft: -0.15, ArrowRight: 0.15 }[e.key];
    if (turn == null || !play) return;
    e.preventDefault();
    cam.yaw += turn;
    redraw();
  });

  // ---- load when it comes near, throw once it is on the screen
  let asked = false;
  let thrown = false;
  const json = (url) =>
    fetch(url).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  const load = () => {
    asked = true;
    Promise.all([json(root.dataset.throws), json(root.dataset.wood)])
      .then(([throws, pieces]) => {
        wood.load(pieces);
        data = throws;
        pick.setup = data.setups[0].id;
        show();
        status.hidden = true;
        redraw();
        first();
      })
      .catch(() => {
        status.textContent = "The throw did not load.";
      });
  };
  const first = () => {
    if (thrown || !inView || !data || reduce.matches) return;
    thrown = true;
    go();
  };
  new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting && !asked) load();
    },
    { rootMargin: "600px" },
  ).observe(root);
  new IntersectionObserver(
    ([entry]) => {
      inView = entry.isIntersecting;
      if (!inView) return;
      if (play) redraw();
      first();
    },
    { threshold: 0.6 },
  ).observe(canvas);
  new ResizeObserver(() => play && redraw()).observe(canvas);
})();
