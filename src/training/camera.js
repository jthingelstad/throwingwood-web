// The picture behind a training call (docs/TRAINING.md): the spots to stand on and the
// kubbs, seen from above and behind the thrower's line. The engine's own aim camera
// follows the stance, which is what is being asked, so it cannot show the question.
// Pure: metres in the thrower's view frame, CSS px out.
import { project } from "../render/camera.js";

const TILT = (38 * Math.PI) / 180;

// points: [{ x, y }] that must be seen; box: { left, top, right, bottom } in CSS px.
// The camera's pixels are the canvas's own: draw it with FIT.
export const FIT = Object.freeze({ k: 1, ox: 0, oy: 0 });

export function callCamera(points, box) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2;
  const at = { x: mid(xs), y: mid(ys) };
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  const f = Math.max(w, h) * 1.6;
  const s = Math.sin(TILT);
  const c = Math.cos(TILT);
  const make = (d) => ({
    ...{ px: at.x, py: at.y - d * c, pz: d * s },
    ...{ fx: 0, fy: c, fz: -s, rx: 1, ry: 0, rz: 0, ux: 0, uy: s, uz: c },
    ...{ lx: at.x, ly: at.y, lz: 0, cx: 0, cy: 0, f },
  });
  const bounds = (cam) => {
    const seen = points.map((p) => project(cam, p.x, p.y, 0));
    if (seen.some((p) => !p)) return null;
    const sx = seen.map((p) => p[0]);
    const sy = seen.map((p) => p[1]);
    return [Math.min(...sx), Math.max(...sx), Math.min(...sy), Math.max(...sy)];
  };
  for (let d = 4; ; d += 0.25) {
    const cam = make(d);
    const b = bounds(cam);
    if (d < 60 && (!b || b[1] - b[0] > w || b[3] - b[2] > h)) continue;
    cam.cx = (box.left + box.right - b[0] - b[1]) / 2;
    cam.cy = (box.top + box.bottom - b[2] - b[3]) / 2;
    return cam;
  }
}
