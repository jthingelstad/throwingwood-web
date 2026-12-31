// The engine's wood in 3D, for the viewers on /engine/ and the home page (pieces.js,
// throw3d.js): plain WebGL, no library. Each piece is one mesh from the file the build
// writes (tools/pieces.mjs), its paint (a base colour with flat areas over it) a picture
// on its surface, lit by a low sun and the sky.
//
//   const wood = wood3d(gl);                  // throws when the browser cannot
//   wood.load(data);                          // the build's pieces file
//   wood.draw(vp, eye, set, [{ kind, m }]);   // m: the piece's place, column major
//   wood.shadows(vp, [{ kind, m }]);          // cast on the ground at z = 0 (needs a stencil)
(() => {
  // ---- small matrix helpers (column major, as WebGL reads them)
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
        o[i * 4 + j] = s;
      }
    return o;
  };
  const perspective = (fovy, aspect, near, far) => {
    const f = 1 / Math.tan(fovy / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect,
      0,
      0,
      0,
      0,
      f,
      0,
      0,
      0,
      0,
      (far + near) * nf,
      -1,
      0,
      0,
      2 * far * near * nf,
      0,
    ]);
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lookAt = (eye, at, up) => {
    const z = unit(sub(eye, at));
    const x = unit(cross(up, z));
    const y = cross(z, x);
    return new Float32Array([
      x[0],
      y[0],
      z[0],
      0,
      x[1],
      y[1],
      z[1],
      0,
      x[2],
      y[2],
      z[2],
      0,
      -dot(x, eye),
      -dot(y, eye),
      -dot(z, eye),
      1,
    ]);
  };
  const SUN = unit([0.55, 0.75, 1.1]);
  const VS = `attribute vec3 p; attribute vec3 n; attribute vec2 uv;
uniform mat4 mvp; uniform mat4 model;
varying vec3 vn; varying vec2 vuv; varying vec3 vp;
void main(){ vec4 w = model * vec4(p, 1.0); vp = w.xyz;
  vn = mat3(model) * n; vuv = uv; gl_Position = mvp * w; }`;
  const FS = `precision mediump float;
varying vec3 vn; varying vec2 vuv; varying vec3 vp;
uniform sampler2D tex; uniform vec3 sun; uniform vec3 eye; uniform float lit; uniform float rough;
void main(){ vec3 c = texture2D(tex, vuv).rgb; c = pow(c, vec3(2.2));
  vec3 n = normalize(vn); float d = max(dot(n, sun), 0.0);
  float sky = 0.5 + 0.5 * n.z;
  vec3 h = normalize(sun + normalize(eye - vp));
  float s = pow(max(dot(n, h), 0.0), 40.0) * (1.0 - rough) * 0.6;
  vec3 light = vec3(1.0, 0.95, 0.86) * d * 0.95 + mix(vec3(0.20, 0.24, 0.16), vec3(0.42, 0.44, 0.46), sky);
  vec3 col = mix(c, c * light + s, lit);
  gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0); }`;
  // the same mesh pressed flat on the ground along the sun's rays
  const SVS = `attribute vec3 p; uniform mat4 mvp; uniform mat4 model; uniform vec3 sun;
void main(){ vec4 w = model * vec4(p, 1.0); float h = max(w.z, 0.0);
  gl_Position = mvp * vec4(w.xy - sun.xy * (h / sun.z), 0.0, 1.0); }`;
  const SFS = `precision mediump float; uniform float dark;
void main(){ gl_FragColor = vec4(0.02, 0.06, 0.02, dark); }`;

  const wood3d = (gl) => {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const program = (vs, fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, "");
        u[name] = gl.getUniformLocation(p, name);
      }
      return { p, u, a: (name) => gl.getAttribLocation(p, name) };
    };
    const wood = program(VS, FS);
    let flat = null;
    let data = null;
    const meshes = {};
    const hex = (n) => `#${n.toString(16).padStart(6, "0")}`;
    const upload = (kind) => {
      const m = data.meshes[kind];
      const buf = (arr, target, Type) => {
        const b = gl.createBuffer();
        gl.bindBuffer(target, b);
        gl.bufferData(target, new Type(arr), gl.STATIC_DRAW);
        return b;
      };
      // the triangles grouped by part (0 sides, 1 top, 2 foot), each part drawn with its
      // own picture
      const byPart = [[], [], []];
      for (let t = 0; t < m.parts.length; t++)
        byPart[m.parts[t]].push(
          m.indices[3 * t],
          m.indices[3 * t + 1],
          m.indices[3 * t + 2],
        );
      const ranges = [];
      const all = [];
      byPart.forEach((list, part) => {
        if (!list.length) return;
        ranges.push({ part, start: all.length, count: list.length });
        all.push(...list);
      });
      meshes[kind] = {
        p: buf(m.positions, gl.ARRAY_BUFFER, Float32Array),
        n: buf(m.normals, gl.ARRAY_BUFFER, Float32Array),
        uv: buf(m.uvs, gl.ARRAY_BUFFER, Float32Array),
        i: buf(all, gl.ELEMENT_ARRAY_BUFFER, Uint16Array),
        ranges,
      };
    };
    // one part's picture: its base colour, then each area [u0, u1, v0, v1, rgb] over it
    const textures = new Map();
    const picture = (part, tall) => {
      const key = JSON.stringify(part) + tall;
      if (textures.has(key)) return textures.get(key);
      const w = 512;
      const h = Math.min(1024, Math.max(64, Math.round(w * tall)));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.fillStyle = hex(part.base);
      g.fillRect(0, 0, w, h);
      for (const [u0, u1, v0, v1, rgb] of part.rects) {
        g.fillStyle = hex(rgb);
        g.fillRect(u0 * w, (1 - v1) * h, (u1 - u0) * w, (v1 - v0) * h);
      }
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      textures.set(key, t);
      return t;
    };

    const attribute = (buf, loc, size) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    const draw = (vp, eye, set, pieces) => {
      gl.useProgram(wood.p);
      gl.uniform3fv(wood.u.sun, SUN);
      gl.uniform3fv(wood.u.eye, eye);
      gl.uniformMatrix4fv(wood.u.mvp, false, vp);
      for (const pc of pieces) {
        const mesh = meshes[pc.kind];
        const paint = data.paints[set][pc.kind];
        const sz = data.sizes[pc.kind];
        gl.uniformMatrix4fv(wood.u.model, false, pc.m);
        gl.uniform1f(wood.u.lit, paint.light === "unlit" ? 0 : 1);
        gl.uniform1f(wood.u.rough, paint.roughness ?? 0.75);
        attribute(mesh.p, wood.a("p"), 3);
        attribute(mesh.n, wood.a("n"), 3);
        attribute(mesh.uv, wood.a("uv"), 2);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.i);
        const round = pc.kind === "baton" ? 2 * Math.PI * sz.r : 4 * sz.w;
        const tall = pc.kind === "baton" ? sz.length : sz.h;
        for (const r of mesh.ranges) {
          const part =
            r.part === 0
              ? paint.sides
              : (r.part === 1 ? paint.top : paint.foot) || paint.sides;
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(
            gl.TEXTURE_2D,
            picture(part, r.part ? 1 : tall / round),
          );
          gl.uniform1i(wood.u.tex, 0);
          gl.drawElements(
            gl.TRIANGLES,
            r.count,
            gl.UNSIGNED_SHORT,
            r.start * 2,
          );
        }
      }
    };
    // each spot on the ground is darkened once, however many pieces stand over it
    const shadows = (vp, pieces, dark = 0.34) => {
      flat ||= program(SVS, SFS);
      gl.useProgram(flat.p);
      gl.uniformMatrix4fv(flat.u.mvp, false, vp);
      gl.uniform3fv(flat.u.sun, SUN);
      gl.uniform1f(flat.u.dark, dark);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      for (const pc of pieces) {
        const mesh = meshes[pc.kind];
        gl.uniformMatrix4fv(flat.u.model, false, pc.m);
        attribute(mesh.p, flat.a("p"), 3);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.i);
        const last = mesh.ranges[mesh.ranges.length - 1];
        gl.drawElements(
          gl.TRIANGLES,
          last.start + last.count,
          gl.UNSIGNED_SHORT,
          0,
        );
      }
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
    };
    return {
      program,
      draw,
      shadows,
      load(j) {
        data = j;
        for (const kind of Object.keys(data.meshes)) upload(kind);
      },
    };
  };
  Object.assign(wood3d, { mul, perspective, lookAt, unit });
  window.wood3d = wood3d;
})();
