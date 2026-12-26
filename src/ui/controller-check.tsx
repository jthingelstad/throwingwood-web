import { phrase } from "../game/translate.ts";
import { element } from "./preact/bridge.ts";
import { latencyCheck } from "../game/latency.ts";
import { prefs } from "../game/prefs.ts";
import { drawThrowHand, handTune } from "../render/throw-hand.ts";

// The meter, the pad and the check share one clock and one animation loop.
// A check started in Settings covers the sheet that opened it until dismissed.
export const CHECK_LABEL = "Check the controller";
let open: any = null;
let saved = prefs.get("controllerLag");
let offered = prefs.get("controllerOffered", false);
export const controllerLag = () =>
  Number.isFinite(saved) && saved >= 0 && saved <= 250 ? saved : 0;
export const checking = () => !!open;

function Check({
  stage,
  result,
  start,
  close,
  tap,
}: {
  stage?: any;
  result?: any;
  start?: any;
  close?: any;
  tap?: any;
}) {
  return (
    <div class="scrim pad-check">
      <div
        class="card"
        role="dialog"
        aria-modal="true"
        aria-label={phrase(CHECK_LABEL)}
      >
        <h2 class="display">{phrase(CHECK_LABEL)}</h2>
        {stage === "measure" ? (
          <>
            <div class="check-meter">
              <canvas width="520" height="520" aria-hidden="true" />
              <output />
            </div>
            <div class="row">
              <button class="btn quiet" onClick={close}>
                {phrase("BACK")}
              </button>
              <button
                class="btn go"
                data-default
                onPointerDown={(e) => tap(e.timeStamp)}
                onClick={(e) => {
                  if (!e.detail) tap(e.timeStamp);
                }}
              >
                {phrase("RELEASE")}
              </button>
            </div>
          </>
        ) : (
          <>
            {stage === "result" && (
              <p role="status">
                {result ? (
                  <>
                    <b>{Math.round(result.correction)} ms</b>
                    {result.wide && phrase(" · Uneven taps")}
                  </>
                ) : (
                  phrase("Too few taps")
                )}
              </p>
            )}
            <div class="row">
              {stage === "offer" ? (
                <>
                  <button class="btn quiet" onClick={close}>
                    {phrase("SKIP")}
                  </button>
                  <button class="btn go" data-default onClick={start}>
                    {phrase("CHECK")}
                  </button>
                </>
              ) : (
                <>
                  <button class="btn quiet" onClick={start}>
                    {phrase("TRY AGAIN")}
                  </button>
                  <button class="btn go" data-default onClick={close}>
                    {phrase("DONE")}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function offerCheck(game: Record<string, any>) {
  if (offered || saved != null) return false;
  offered = true;
  prefs.set("controllerOffered", true);
  game.modal++;
  showCheck(() => {
    game.modal--;
  });
  return true;
}

export function showCheck(onDismiss: any = null) {
  if (open) return;
  const opener = document.activeElement as HTMLElement;
  let check: any = null,
    view: any;
  function close() {
    view.el.remove();
    view.unmount();
    open = null;
    onDismiss?.();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }
  function draw(stage: string, result?: any) {
    const props = { stage, result, start, close, tap: check?.click };
    if (view) view.update(props);
    else {
      view = element(Check, props);
      document.getElementById("ui")!.append(view.el);
    }
    view.el.querySelector("[data-default]").focus();
  }
  function start() {
    check = latencyCheck(performance.now());
    draw("measure");
  }
  function frame() {
    if (!check) return;
    const { arm, pass, clicks, done } = check.at(performance.now());
    if (done) {
      const result = check.result();
      if (result) {
        saved = result.correction;
        prefs.set("controllerLag", saved);
      }
      check = null;
      draw("result", result);
      return;
    }
    const meter = view.el.querySelector("canvas");
    const ctx = meter.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 260, 260);
    const { tip, gap, band } = handTune;
    drawThrowHand(
      ctx,
      { x: 130, y: 130, k: 124 / (tip + gap + band) },
      {
        phase: "swinging",
        arm: arm ?? -60,
        releaseLo: 58,
        releaseHi: 62,
        live: true,
      },
    );
    const status = view.el.querySelector("output");
    const text = `${pass + 1} / 8 · ${clicks} ${phrase(clicks === 1 ? "tap" : "taps")}`;
    if (status.textContent !== text) status.textContent = text;
  }
  open = { frame, close, tap: (t: any) => check?.click(t) };
  if (onDismiss) draw("offer");
  else start();
}

export const checkFrame = () => open?.frame();
export const backFromCheck = () => open?.close();
export const checkTap = (t: number) => open?.tap(t);
