import { element } from "../ui/preact/bridge.ts";
import { say } from "./hand.ts";
import { learning } from "./hand-learning.ts";
import { prefs } from "./prefs.ts";

function LessonActions({
  retry,
  busy,
  start,
  finish,
}: {
  retry?: any;
  busy?: any;
  start?: any;
  finish?: any;
}) {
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
export function teachHand(game: Record<string, any>, ui: Record<string, any>) {
  return new Promise<void>((resolve) => {
    function finish(done = false) {
      if (!game.lesson || game.phase === "play") return;
      learning.lesson(game, done === true);
      game.cancelSwipe();
      game.timedLast = game.comparison = game.result = null;
      game.lesson = game.updateLesson = game.lessonDone = null;
      game.releaseAll();
      actions.el!.remove();
      actions.unmount();
      prefs.set("handTaught", true);
      game.stop();
      resolve();
    }
    function start(stage: string) {
      game.cancelSwipe();
      game.timedLast = game.comparison = game.result = null;
      game.fumbles = 0;
      game.lesson = stage;
      game.newPractice({ scene: "day", lesson: "field", throw: "easy" });
      game.updateLesson();
    }
    const actions = element(LessonActions, { start, finish });
    ui.append(actions.el);
    let last: any;
    game.updateLesson = () => {
      const busy = game.phase !== "aim" || !!game.modal;
      const retry = game.lesson === "field" && game.fumbles >= 2;
      const state = [retry, busy].join("/");
      if (state === last) return;
      last = state;
      actions.update({ start, finish, busy, retry });
    };
    game.lessonDone = (down: any) => {
      if (game.lesson === "guided") start("field");
      else if (down) finish(true);
    };
    start("guided");
    game.start();
  });
}
