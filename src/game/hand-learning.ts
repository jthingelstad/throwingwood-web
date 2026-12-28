// Anonymous counts for the first 4.1 hand on this installation. Read before
// each write so a second tab sees a decision already made. Keep only the
// milestones, never a player, pitch, throw, or time.
import type { Action } from "../engine/answers.ts";
import { compareMinor, majorMinor } from "../engine/registry.ts";
import { counter } from "../net/counts.ts";
import { prefs } from "./prefs.ts";

const fromHand4 = (version: string) => {
  const mm = majorMinor(version);
  return !!mm && compareMinor(mm, "4.1") >= 0;
};

export function handLearning(
  store: any = prefs,
  count: (...args: any[]) => any = (name) => counter().action(name),
) {
  let memory: Record<string, any> = {};
  const read = () => store.get("handProgress", memory) ?? {};
  const save = (changes: Record<string, any>) => {
    memory = { ...read(), ...changes };
    store.set("handProgress", memory);
  };
  const eligible = (game: Record<string, any>) =>
    !counter().kid &&
    game.hand4 &&
    fromHand4(game.engine?.version) &&
    !game.observing &&
    !game.driver;
  return {
    lesson(game: Record<string, any>, done: boolean) {
      if (!eligible(game) || read().lesson) return;
      save({ lesson: true });
      count(done ? "hand_lesson_done" : "hand_lesson_skip");
    },
    released(game: Record<string, any>, action: Action) {
      if (
        !eligible(game) ||
        game.lesson ||
        game.racing ||
        game.need?.cpu ||
        action?.type !== "throw" ||
        action.cpu ||
        action.scripted ||
        action.how !== "baton"
      )
        return null;
      const seen = read();
      if (seen.hit || seen.throws >= 12) return null;
      const ordinal = (Number.isInteger(seen.throws) ? seen.throws : 0) + 1;
      save({ throws: ordinal });
      if (ordinal === 1) count("hand_started");
      return ordinal;
    },
    landed(ordinal: number | null, result: { down: number; legal: boolean }) {
      if (
        counter().kid ||
        !ordinal ||
        !result?.legal ||
        !(result.down > 0) ||
        read().hit
      )
        return;
      const bin = [1, 3, 6, 12].find((n) => ordinal <= n);
      if (!bin) return;
      save({ hit: true });
      count("hand_hit_" + bin);
    },
    finished(game: Record<string, any>) {
      if (
        !eligible(game) ||
        game.mode !== "match" ||
        !game.localSide ||
        read().finished
      )
        return;
      save({ finished: true });
      count("hand_game_finished");
    },
    levelChanged() {
      count("hand_level_changed");
    },
    letDown(game: Record<string, any>) {
      if (eligible(game) && !game.lesson && !game.racing)
        count("hand_let_down");
    },
  };
}

export const learning = handLearning();
