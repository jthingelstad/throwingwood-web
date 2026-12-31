// /engine/'s pieces in 3D: each kubb set's kubb, king and baton as the engine models
// them, from the file the build writes (tools/pieces.mjs: `wood.piece` and `wood.sets`
// of the newest carried engine), drawn by wood3d.js. Drag to turn,
// pinch or scroll to come closer. It turns by itself only while in view, and never for
// someone whose device asks for less motion. Without WebGL or this script the section
// keeps its words and its picture's fallback text.
(() => {
  const root = document.querySelector("[data-pieces]");
  if (!root) return;
  const canvas = root.querySelector("canvas");
  const status = root.querySelector("[data-pieces-status]");
  const chips = root.querySelector("[data-pieces-sets]");
  const views = root.querySelector("[data-pieces-views]");
  const gl =
    canvas.getContext("webgl", { antialias: true, alpha: false }) || null;
  const say = (text) => {
    if (status) {
      status.textContent = text;
      status.hidden = !text;
    }
  };
  if (!gl) {
    say("This browser cannot draw the pieces in 3D.");
    return;
  }

  // ---- the ground (the wood's own drawing is wood3d.js's, which /engine/'s throw shares)
  const GVS = `attribute vec3 p; uniform mat4 mvp; varying vec2 g;
void main(){ g = p.xy; gl_Position = mvp * vec4(p, 1.0); }`;
  const GFS = `precision mediump float; varying vec2 g;
uniform vec3 near; uniform vec3 far; uniform vec4 blobs[17]; uniform int count;
void main(){ float r = length(g); vec3 c = mix(near, far, smoothstep(0.2, 1.6, r));
  float shade = 0.0;
  for (int i = 0; i < 17; i++) { if (i >= count) break; vec4 b = blobs[i];
    vec2 q = (g - b.xy) / b.zw; shade = max(shade, 1.0 - smoothstep(0.35, 1.0, length(q))); }
  c *= 1.0 - 0.42 * shade;
  gl_FragColor = vec4(c, 1.0); }`;

  let wood, ground;
  try {
    wood = window.wood3d(gl);
    ground = wood.program(GVS, GFS);
  } catch {
    say("This browser cannot draw the pieces in 3D.");
    return;
  }

  const { mul, perspective, lookAt } = window.wood3d;
  // a piece's place: turned `yaw` about the vertical, lying (its long axis along x) or
  // standing, raised `lift`, at (x, y)
  const placeAt = (x, y, lift, yaw, lying) => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // lying: the engine's long axis (z) along x
    const r = lying
      ? [0, 0, -1, 0, 1, 0, 1, 0, 0]
      : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const m = new Float32Array(16);
    for (let col = 0; col < 3; col++) {
      const vx = r[col * 3];
      const vy = r[col * 3 + 1];
      m[col * 4] = c * vx - s * vy;
      m[col * 4 + 1] = s * vx + c * vy;
      m[col * 4 + 2] = r[col * 3 + 2];
    }
    m[12] = x;
    m[13] = y;
    m[14] = lift;
    m[15] = 1;
    return m;
  };

  // ---- the engine's pieces
  let data = null;
  // what is on the ground: the three pieces side by side, or a whole set as it comes
  // out of its bag (ten kubbs, the king, six batons)
  const state = { set: "usa", view: "three" };
  const layout = () => {
    const sz = data.sizes;
    const out = [];
    const stand = (kind, x, y, yaw = 0) =>
      out.push({ kind, m: placeAt(x, y, sz[kind].h / 2, yaw, false), x, y });
    const lie = (kind, x, y, yaw = 0) =>
      out.push({
        kind,
        m: placeAt(
          x,
          y,
          kind === "baton" ? sz.baton.r : sz[kind].w / 2,
          yaw,
          true,
        ),
        x,
        y,
        lying: true,
        yaw,
      });
    if (state.view === "three") {
      stand("kubb", -0.15, 0, 0.3);
      stand("king", 0, 0, 0.15);
      lie("baton", 0.17, 0.02, Math.PI / 2 - 0.25);
    } else {
      for (let i = 0; i < 10; i++)
        stand(
          "kubb",
          ((i % 5) - 2) * 0.11,
          i < 5 ? -0.26 : 0.26,
          0.2 * (i % 3),
        );
      stand("king", 0, 0, 0.2);
      for (let i = 0; i < 6; i++) lie("baton", 0.42, (i - 2.5) * 0.07, 0);
    }
    return out;
  };

  // ---- the camera: it orbits the middle; drag turns it, pinch or scroll moves it
  const cam = { yaw: -0.9, pitch: 0.42, dist: 0.85 };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let inView = false;
  let touched = 0; // when the viewer last turned it (ms): it waits before turning itself

  const draw = () => {
    if (!data) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.62, 0.78, 0.84, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    const far = state.view === "set" ? 1.55 : 1;
    const at = [
      state.view === "set" ? 0.08 : 0,
      0,
      state.view === "set" ? 0.04 : 0.1,
    ];
    // a tall, narrow stage (a phone) stands further back to keep the pieces in
    const d = cam.dist * far * Math.max(1, 1.1 / (w / h));
    const eye = [
      at[0] + d * Math.cos(cam.pitch) * Math.cos(cam.yaw),
      at[1] + d * Math.cos(cam.pitch) * Math.sin(cam.yaw),
      at[2] + d * Math.sin(cam.pitch),
    ];
    const vp = mul(
      perspective(0.6, w / h, 0.02, 20),
      lookAt(eye, at, [0, 0, 1]),
    );
    const pieces = layout();

    // the ground, with a soft shade under each piece
    gl.useProgram(ground.p);
    gl.uniformMatrix4fv(ground.u.mvp, false, vp);
    gl.uniform3f(ground.u.near, 0.37, 0.64, 0.24);
    gl.uniform3f(ground.u.far, 0.62, 0.78, 0.84);
    const blobs = new Float32Array(17 * 4);
    pieces.slice(0, 17).forEach((pc, i) => {
      const sz = data.sizes[pc.kind];
      const half = pc.kind === "baton" ? sz.length / 2 : sz.w / 2;
      const thin = pc.kind === "baton" ? sz.r : sz.w / 2;
      // the shade lies a little away from the sun, longer for the tall king
      const reach = pc.kind === "king" ? 0.05 : 0.025;
      const along = pc.lying && Math.abs(Math.cos(pc.yaw)) < 0.5;
      blobs.set(
        [
          pc.x + reach * 0.6,
          pc.y + reach * 0.8,
          (pc.lying && !along ? half : thin) * 1.7 + reach,
          (pc.lying && along ? half : thin) * 1.7 + reach,
        ],
        i * 4,
      );
    });
    gl.uniform4fv(ground.u.blobs, blobs);
    gl.uniform1i(ground.u.count, Math.min(17, pieces.length));
    const gp = ground.a("p");
    gl.bindBuffer(gl.ARRAY_BUFFER, groundQuad);
    gl.enableVertexAttribArray(gp);
    gl.vertexAttribPointer(gp, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(gp);

    wood.draw(vp, eye, state.set, pieces);
  };

  const groundQuad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, groundQuad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-4, -4, 0, 4, -4, 0, -4, 4, 0, 4, 4, 0]),
    gl.STATIC_DRAW,
  );

  let frame = 0;
  let last = 0;
  let wake = 0; // the timer that starts the turning again after a pause
  const tick = (t) => {
    frame = 0;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    const turning = inView && !reduce.matches && t - touched > 2500;
    if (turning) cam.yaw += dt * 0.25;
    draw();
    if (turning) frame = requestAnimationFrame(tick);
    else {
      last = 0;
      // paused by a touch, a key or the wheel: wake when the pause is over
      if (inView && !reduce.matches && !pointers.size) {
        clearTimeout(wake);
        wake = setTimeout(redraw, Math.max(0, 2500 - (t - touched)) + 50);
      }
    }
  };
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  // drag to turn, two fingers or the wheel to come closer; on a touch screen an up or
  // down swipe still scrolls the page (touch-action: pan-y), sideways turns
  const pointers = new Map();
  let pinch = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    touched = performance.now();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    pinch = 0;
    touched = performance.now();
    redraw();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("pointermove", (e) => {
    const was = pointers.get(e.pointerId);
    if (!was) return;
    touched = performance.now();
    if (pointers.size === 1) {
      cam.yaw -= (e.clientX - was[0]) * 0.008;
      cam.pitch = Math.min(
        1.3,
        Math.max(0.08, cam.pitch + (e.clientY - was[1]) * 0.006),
      );
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const span = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch)
        cam.dist = Math.min(2.4, Math.max(0.3, cam.dist * (pinch / span)));
      pinch = span;
    }
    redraw();
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      touched = performance.now();
      cam.dist = Math.min(
        2.4,
        Math.max(0.3, cam.dist * Math.exp(e.deltaY * 0.001)),
      );
      redraw();
    },
    { passive: false },
  );
  // the keyboard turns it too
  canvas.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -0.15, ArrowRight: 0.15 }[e.key];
    if (step == null) return;
    e.preventDefault();
    touched = performance.now();
    cam.yaw += step;
    redraw();
  });

  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) redraw();
  }).observe(canvas);
  reduce.addEventListener("change", redraw);
  new ResizeObserver(redraw).observe(canvas);

  const press = (box, attr, value) => {
    for (const b of box.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(b.dataset[attr] === value));
  };
  chips.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-set]");
    if (!b) return;
    state.set = b.dataset.set;
    press(chips, "set", state.set);
    redraw();
  });
  views?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (!b) return;
    state.view = b.dataset.view;
    press(views, "view", state.view);
    redraw();
  });

  fetch(root.dataset.pieces)
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((j) => {
      data = j;
      if (!data.paints[state.set]) state.set = data.sets[0].id;
      press(chips, "set", state.set);
      wood.load(data);
      say("");
      redraw();
    })
    .catch(() => say("The pieces did not load."));
})();
