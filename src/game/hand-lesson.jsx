import { element } from "../ui/preact/bridge.js";
import { say } from "./hand.js";
import { prefs } from "./prefs.js";

function LessonActions({ retry, busy, start, finish }) {
  return (
    <div class="hand-lesson" hidden={busy}>
      {retry && (
        <button type="button" onClick={() => start("guided")}>
          {say("again")}
        </button>
      )}
      <button type="button" data-test="hand-skip" onClick={finish}>
        {say("skip")}
      </button>
    </div>
  );
}

// Before the game exists. No timer, network turn, saved match or shared
// pitch can be advanced by a lesson throw.
export function teachHand(game, ui) {
  return new Promise((resolve) => {
    function finish() {
      if (!game.lesson || game.phase === "play") return;
      game.cancelSwipe();
      game.timedLast = game.comparison = game.result = null;
      game.lesson = game.updateLesson = game.lessonDone = null;
      game.releaseAll();
      actions.el.remove();
      actions.unmount();
      prefs.set("handTaught", true);
      game.stop();
      resolve();
    }
    function start(stage) {
      game.cancelSwipe();
      game.timedLast = game.comparison = game.result = null;
      game.fumbles = 0;
      game.lesson = stage;
      game.newPractice({ scene: "day", lesson: "field", throw: "easy" });
      game.updateLesson();
    }
    const actions = element(LessonActions, { start, finish });
    ui.append(actions.el);
    let last;
    game.updateLesson = () => {
      const busy = game.phase !== "aim" || !!game.modal;
      const retry = game.lesson === "field" && game.fumbles >= 2;
      const state = [retry, busy].join("/");
      if (state === last) return;
      last = state;
      actions.update({ start, finish, busy, retry });
    };
    game.lessonDone = (down) => {
      if (game.lesson === "guided") start("field");
      else if (down) finish();
    };
    start("guided");
    game.start();
  });
}
