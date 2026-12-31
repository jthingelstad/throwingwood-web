// The throws the home page and /engine/ play in 3D (public/js/throw3d.js; Jamie,
// 2026-12-31: "showing a baton hitting Kubbs and falling down and such"): kubbs set out
// on the practice pitch and one baton thrown at them. The engine new games are played on
// (vendor/engine-served/) says where every piece is, sixty times a second. It is recorded
// at build time, so the page always shows the engine people play. The launches below were
// picked from many tries for what falls; what each one does is the engine's answer.
//
//   const data = await throwsData();
//   // { engine, frameDt, setups: [{ id, name, y }], ways: [{ id, name }],
//   //   throws: { "<setup>-<way>": { speed, hit, down, flag, items, bodies } } }
import { Engine } from "../src/engine/index.ts";
import { bundleLua, servedEngine } from "./lua-bundle.mjs";

const kubb = (id, x, y, turn = 0) => ({
  id,
  kind: "kubb",
  team: "B",
  x,
  y,
  z: 0.075,
  qw: Math.cos(turn / 2),
  qx: 0,
  qy: 0,
  qz: Math.sin(turn / 2),
  toppled: false,
  standing: true,
});

const WAYS = [
  { id: "low", name: "Low and hard" },
  { id: "normal", name: "Normal" },
  { id: "high", name: "High and soft" },
];

// each launch: [degrees up, meters a second, turning (radians a second)]
const SETUPS = [
  {
    id: "group",
    name: "A tight group",
    y: 5.1,
    pieces: [
      kubb("k1", 0, 5),
      kubb("k2", 0.085, 5.04, 0.2),
      kubb("k3", -0.085, 5.05, -0.15),
      kubb("k4", 0.04, 5.13, 0.4),
      kubb("k5", -0.05, 5.15, 0.1),
      kubb("k6", 0, 5.24, -0.2),
    ],
    launch: { low: [12, 9.16, 9], normal: [25, 7.44, 7], high: [45, 6.91, 8] },
  },
  {
    id: "pair",
    name: "Two kubbs",
    y: 6,
    pieces: [kubb("k1", -0.045, 6, 0.12), kubb("k2", 0.045, 6.01, -0.08)],
    launch: { low: [12, 10.36, 7], normal: [25, 8.22, 9], high: [45, 7.49, 7] },
  },
  {
    id: "one",
    name: "One kubb",
    y: 8,
    pieces: [kubb("k1", 0, 8, 0.1)],
    launch: { low: [12, 11.56, 7], normal: [25, 9.6, 11], high: [45, 8.92, 6] },
  },
  {
    id: "king",
    name: "The king",
    y: 4,
    pieces: [{ ...kubb("king", 0, 4), kind: "king", team: undefined, z: 0.15 }],
    launch: { low: [12, 7.71, 9], normal: [25, 6.69, 7], high: [45, 6.09, 8] },
  },
];

const POSE = 1e4; // a tenth of a millimeter

// What the page names before the file has loaded.
export const THROW_CHOICES = {
  setups: SETUPS.map(({ id, name }) => ({ id, name })),
  ways: WAYS,
};

export async function throwsData(sources = bundleLua(servedEngine()?.dir)) {
  const engine = await Engine.create({ sources });
  try {
    const out = {
      engine: engine.version,
      poseScale: POSE,
      setups: SETUPS.map(({ id, name, y }) => ({ id, name, y })),
      ways: WAYS,
      throws: {},
    };
    for (const setup of SETUPS)
      for (const { id: way } of WAYS) {
        const [loft, speed, tumble] = setup.launch[way];
        engine.call("restorePractice", {
          checkpoint: JSON.stringify({
            items: setup.pieces,
            surface: "grass",
            set: "usa",
            level: "pro",
            drill: false,
            drillSeq: 0,
            baton: 0,
            throws: 0,
          }),
        });
        const { recording: r } = engine.call("apply", {
          type: "throw",
          seq: 0,
          how: "baton",
          scripted: true,
          launch: { loft, speed, tumble, swivel: 0, tilt: 0 },
          stance: { x: 0, y: 0 },
          target: { x: 0, y: setup.y },
        });
        out.frameDt = r.frameDt;
        out.throws[`${setup.id}-${way}`] = {
          speed,
          hit: Number(r.timeline.firstHit.t.toFixed(3)),
          down: r.result.down,
          frames: r.frames,
          items: r.items
            .filter((i) => i.kind !== "stake")
            .map(({ id, kind, x, y, z, qw, qx, qy, qz }) => ({
              id,
              kind,
              pose: [x, y, z, qw, qx, qy, qz].map((n) => Math.round(n * POSE)),
            })),
          bodies: r.bodies.map(({ id, start, poses }) => ({
            id,
            start,
            poses: poses.map((n) => Math.round((n / r.poseScale) * POSE)),
          })),
        };
      }
    return out;
  } finally {
    engine.close();
  }
}
