// Training on the practice page (docs/TRAINING.md): /practice/?training=1, linked from
// nowhere until it opens to players. The engine (4.1.2's `training` feature) holds the
// drills, the marking, the evidence and the reasons; this asks for a drill, shows what
// need().training says and sends the answers back. The throw is practice's own.
import { projectView } from "../render/camera.js";
import { element } from "../ui/preact/bridge.js";
import { callCamera, FIT } from "./camera.js";
import { Bar, Call, End, Picker } from "./cards.jsx";
import { bothOf } from "./words.js";

export const takesTraining = (engine) => !!engine?.has("training");

export function startTraining(game, cards, ui) {
  const { drills } = game.engine.call("training.list", {});
  let step = "real";
  let watching = []; // the answers still to be watched
  let call = null; // the spots over the pitch
  let bar = null;

  const drop = (v) => {
    v?.el.remove();
    v?.unmount();
    return null;
  };
  const clear = () => {
    call = drop(call);
    bar = drop(bar);
  };
  const show = (Component, props) => {
    const v = element(Component, props);
    cards.show(v.el, game, { onClose: () => v.unmount() });
    return v;
  };
  const setBar = (text) => {
    if (bar) return bar.update({ text, drills: pick });
    bar = element(Bar, { text, drills: pick });
    ui.append(bar.el);
  };

  function pick() {
    watching = [];
    clear();
    // the picker stands over an open pitch, not over a question
    game.whenStill(() => {
      game.newPractice({ scene: "day" });
      clear();
      const props = () => ({
        drills,
        step,
        start: (id) => start(id, step),
        setStep: (s) => {
          step = s;
          view.update(props());
        },
      });
      const view = show(Picker, props());
    });
  }

  function start(id, at) {
    step = at;
    cards.close();
    clear();
    game.newPractice({ training: { id, step } });
  }

  const next = (id) => {
    const i = drills.findIndex((d) => d.id === id);
    start(drills[(i + 1) % drills.length].id, step);
  };

  function watch() {
    const choice = watching.shift();
    const t = game.need.training;
    setBar(`From: ${t.choices.find((c) => c.id === choice).name}`);
    game.applyOwn({ type: "training", act: "watch", choice });
  }

  function over(t) {
    if (watching.length) return watch();
    clear();
    show(End, {
      t,
      steps: drills.find((d) => d.id === t.id).steps,
      again: (s) => start(t.id, s),
      next: () => next(t.id),
      drills: () => {
        cards.close();
        pick();
      },
      watch: () => {
        cards.close();
        watching = bothOf(t);
        watch();
      },
    });
  }

  // The camera for a call, and the spots' places in it. drawStill asks each frame.
  let seen = "";
  game.stillCamera = (n) => {
    const t = n.training;
    if (n.kind !== "training" || t?.phase !== "call") return null;
    const { W, H } = game;
    const kubbs = game.items.filter((i) => i.kind === "kubb");
    // a phone on its side has the question at the left, else it is above
    const short = H < 520;
    const cam = callCamera(
      [...t.choices, ...kubbs],
      short
        ? { left: 330, right: W - 64, top: 56, bottom: H - 76 }
        : { left: 64, right: W - 64, top: H * 0.34, bottom: H - 130 },
    );
    const key = [t.id, t.step, W, H].join();
    if (!call || key !== seen) {
      seen = key;
      const spots = t.choices.map((c) => {
        const [left, top] = projectView({ fit: FIT }, cam, c.x, c.y, 0);
        return { ...c, left, top };
      });
      const props = {
        t,
        spots,
        drills: pick,
        call: (choice) =>
          game.applyOwn({ type: "training", act: "call", choice }),
      };
      if (call) call.update(props);
      else {
        call = element(Call, props);
        // under every card and sheet, for the keys as for the eye
        ui.prepend(call.el);
      }
    }
    return { camera: cam, fit: FIT };
  };

  game.onNeed = (n) => {
    const t = n?.training;
    if (!t) return;
    if (t.phase !== "call") call = drop(call);
    if (t.phase === "over") over(t);
    else if (t.phase === "throw")
      setBar(
        t.throws > 1
          ? `Baton ${t.n + 1} of ${t.throws}, ${t.score} down`
          : t.choices.find((c) => c.id === t.choice).name,
      );
  };
  game.setHeader("practice");
  cards.root.dataset.mode = "practice";
  pick();
}
