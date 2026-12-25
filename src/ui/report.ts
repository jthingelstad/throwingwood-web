// The feedback card (MENU, SEND FEEDBACK; docs/CLIENT.md "Reports"): first a choice, "A
// throw looked wrong" (two answers, what happened and what should have happened) or
// "Something else" (one box, anything at all; Jamie, 2026-11-19), either with a picture
// of the pitch to paint on where it happened (src/ui/paint.ts), sent
// with the game as it stood when the card opened (src/net/report.ts). While it is open the game is modal, as under the menu: no
// input reaches the pitch and a throw being aimed here waits, but a throw already playing
// back, the computer's turn and an unattended match (watching the computer) go on. The
// rest of the root is inert until it closes, so a card shown under it takes no focus.
import { phrase, sentence, wordRows, wordTable } from "../game/translate.ts";
import { keyNamed } from "../game/inputs.ts";
import { h, button, clear } from "./dom.ts";
import {
  REPORT_LIMITS,
  captureReport,
  captureSettings,
  reportMessage,
  reportReady,
  sendReport,
} from "../net/report.ts";
import { PaintPad } from "./paint.ts";
import { counter } from "../net/counts.ts";

export const REPORT_SENTENCE =
  "This sends what you typed with this game as it stands (its options, names and throws), so the throw can be played again and tested. It is kept privately and not published.";
export const FEEDBACK_SENTENCE =
  "This sends what you typed with this game as it stands (its options, names and throws). It is kept privately and not published.";

const KINDS = wordRows([
  ["throw", "A throw looked wrong"],
  ["feedback", "Something else"],
]);

// from Settings, under the language ("Does a translation sound wrong? Tell us.")
export const TRANSLATION_SENTENCE =
  "This sends what you typed, your language and the game's version. It is kept privately and not published.";

const FAILURES = wordTable({
  "too-many": "Too many sent at once. Try again in a moment.",
  "too-big": "That is too long to send.",
  timeout: "The server did not answer.",
  closed: "The server could not be reached.",
  unavailable: "Feedback cannot be sent from here.",
});

// opts: { game, mode, config, pitch?, translation?, url, send? (for tests) }
// translation: asks only about the words, and says which language was on. From Settings
// outside a match there is no `game`.
export function openReport(root: any, opts: Record<string, any>) {
  const { translation = false } = opts;
  const game = opts.game ?? { modal: 0 };
  const state = opts.game
    ? captureReport({
        game,
        mode: opts.mode,
        config: opts.config,
        pitch: opts.pitch ?? null,
      })
    : captureSettings({ config: opts.config });
  const send = opts.send ?? sendReport;
  game.modal++;
  const field = (label: Record<string, any>, test: string) => {
    const el = h("textarea.report-text", {
      maxlength: REPORT_LIMITS.chars,
      rows: 3,
      spellcheck: "true",
      "data-test": test,
    });
    return [h("label.report-field", h("span.opt-label", label), el), el];
  };
  const [happenedRow, happened] = field(
    phrase("What happened?"),
    "report-happened",
  );
  const [shouldRow, should] = field(
    phrase("What should have happened?"),
    "report-should",
  );
  const feedback = h("textarea.report-text", {
    id: "report-feedback-text",
    maxlength: REPORT_LIMITS.feedbackChars,
    rows: 4,
    spellcheck: "true",
    ...(translation ? {} : { "aria-describedby": "report-feedback-hint" }),
    "data-test": "report-text",
  });
  const feedbackRow = h(
    "div.report-field",
    h(
      "label.opt-label",
      { for: "report-feedback-text" },
      translation
        ? phrase("Which words are wrong, and what would you say instead?")
        : phrase("What would you like to tell us?"),
    ),
    translation
      ? null
      : h(
          "p.report-hint",
          { id: "report-feedback-hint" },
          phrase(
            "A problem, an idea, something you liked or did not. Anything.",
          ),
        ),
    feedback,
  );
  const status = h("p.report-status", {
    role: "status",
    "data-test": "report-status",
  });
  const actions = h("div.row");
  // the picture to paint on, in both kinds, whenever there is a pitch to show
  const pad =
    !translation && state.pickPieces?.length
      ? new PaintPad(state.pickPieces)
      : null;
  const note = h("p.report-note");
  const throwPart = h(
    "div.report-part",
    { "data-kind": "throw" },
    happenedRow,
    shouldRow,
  );
  const feedbackPart = h(
    "div.report-part",
    { "data-kind": "feedback" },
    feedbackRow,
  );
  // A throw to report: the throw kind first; otherwise anything else.
  let kind = state.lastThrow && !translation ? "throw" : "feedback";
  const radios = KINDS.map(([value, label]) => {
    const input = h("input.report-kind-input", {
      type: "radio",
      name: "report-kind",
      value,
      "data-test": `report-kind-${value}`,
      onchange: () => input.checked && show(value),
    });
    input.checked = value === kind;
    return [input, h("label.seg-btn.report-kind-btn", input, label)];
  });
  const kinds = h(
    "fieldset.report-kind.seg",
    h("legend.visually-hidden", phrase("What is it about?")),
    radios.map(([, label]) => label),
  );
  const show = (k: string) => {
    kind = k;
    throwPart.hidden = k !== "throw";
    feedbackPart.hidden = k !== "feedback";
    note.textContent =
      k === "throw"
        ? phrase(REPORT_SENTENCE)
        : opts.game
          ? phrase(FEEDBACK_SENTENCE)
          : phrase(TRANSLATION_SENTENCE);
    body.dataset.kind = k;
    status.textContent = "";
  };
  const firstField = () => (kind === "throw" ? happened : feedback);
  const typing = [happened, should, feedback];
  const body = h(
    "div.card.report",
    {
      "data-test": "report-card",
      role: "dialog",
      "aria-label": phrase("Send feedback"),
    },
    h("h2.display", phrase("Send feedback")),
    translation ? null : kinds,
    throwPart,
    feedbackPart,
    pad?.el,
    note,
    status,
    actions,
  );
  show(kind);
  // where the keyboard was (MENU), to go back to when the card closes
  const opener = document.activeElement as HTMLElement;
  const scrim = h("div.scrim.report-scrim", body);
  let closed = false;
  let sending = false;
  const esc = (e: any) => {
    if (!keyNamed("back", e)) return;
    // Settings under it listens for the same key
    e.stopImmediatePropagation();
    if (!sending) close();
  };
  function close() {
    if (closed) return;
    closed = true;
    scrim.remove();
    pad?.destroy();
    for (const el of quieted) el.inert = false;
    window.removeEventListener("keydown", esc, true);
    game.modal = Math.max(0, game.modal - 1);
    if (opener && opener !== document.body && opener.isConnected)
      opener.focus({ preventScroll: true });
  }
  const editing = () => {
    clear(actions);
    actions.append(
      button(phrase("SEND"), go, "go", {
        "data-default": true,
        "data-test": "report-send",
      }),
      button(phrase("CANCEL"), close, "", { "data-test": "report-cancel" }),
    );
  };
  const lock = (on: boolean) => {
    if (pad) pad.disabled = on;
    kinds.disabled = on;
    for (const el of typing) el.disabled = on;
  };
  async function go() {
    const paint = pad?.value() ?? null;
    const answers =
      kind === "throw"
        ? { kind, happened: happened.value, should: should.value, paint }
        : { kind, text: feedback.value, paint };
    if (!reportReady(answers)) {
      status.textContent =
        kind === "throw"
          ? phrase("Write what happened, or what should have happened.")
          : phrase("Write what you would like to tell us.");
      firstField().focus();
      return;
    }
    sending = true;
    lock(true);
    clear(actions);
    status.textContent = phrase("Sending...");
    try {
      await send({
        url: opts.url,
        message: reportMessage(state, answers),
      });
      status.textContent = phrase("Sent, thank you.");
      counter().action("feedback_sent");
      body.dataset.sent = "1";
      clear(actions);
      actions.append(
        button(phrase(opts.game ? "BACK TO THE PITCH" : "DONE"), close, "go", {
          "data-default": true,
          "data-test": "report-done",
        }),
      );
    } catch (err) {
      status.textContent = sentence`${kind === "throw" ? phrase("The report") : phrase("Your feedback")} was not sent. ${FAILURES[err?.code] ?? phrase("Try again in a moment.")}`;
      lock(false);
      editing();
    } finally {
      sending = false;
    }
  }
  editing();
  root.append(scrim);
  // Everything else under the root is inert while the card is open: a card that appears
  // under it (the winner card of a watch match) can take neither focus nor a key.
  const quieted = [...root.children].filter((el) => el !== scrim && !el.inert);
  for (const el of quieted) el.inert = true;
  window.addEventListener("keydown", esc, true);
  pad?.fit();
  requestAnimationFrame(() => {
    pad?.fit();
    firstField().focus({ preventScroll: true });
  });
  return { close, state };
}
