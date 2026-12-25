// Starts the game's error reports (src/net/errors.ts) before anything else in the page
// runs: src/main.ts imports this first, so an error while the game's other modules load
// is caught too. On 127.0.0.1 and localhost nothing is sent and a test reads what would
// have gone in `window.__kubbErrors`. It also starts the breadcrumbs (src/net/crumbs.ts):
// the buttons pressed (their `data-test` id, never their words), the page going to the
// background and back, and the network going and coming.
import { pitchCode, readConfig } from "../site/config.ts";
import { crumb, detail, pageContext } from "./crumbs.ts";
import { ErrorReporter, errorsEnabled, modeOf, platformOf } from "./errors.ts";

// A press on a button or link that the game names in code (`data-test`): its id.
function tapped(event: Record<string, any>) {
  const el = event.target?.closest?.("[data-test]");
  if (el) crumb("tap", el.getAttribute("data-test"));
}

try {
  const config = readConfig();
  const host = location.hostname;
  const testing = host === "127.0.0.1" || host === "localhost";
  const caught = testing ? ((window as any).__kubbErrors = [] as any[]) : null;
  const installed =
    !!globalThis.matchMedia?.("(display-mode: standalone)").matches ||
    navigator.standalone === true;
  new ErrorReporter({
    on: !testing && errorsEnabled(config.errors, host),
    base: config.apiUrl,
    context: {
      version: config.version,
      commit: config.commit,
      engine: config.engine,
      mode: modeOf(config.mode, location.search),
      ...platformOf(navigator.userAgent, navigator.maxTouchPoints ?? 0),
      installed,
      // this page's pitch code, taken out of anything sent (errors.ts errorReport)
      codes: [pitchCode(location.pathname)].filter(Boolean),
    },
    onReport: caught ? (r: any) => caught.push(r) : null,
    detail: () => detail({ base: pageContext(window) }),
  }).listen(window);
  document.addEventListener("click", tapped, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () =>
    crumb("page", document.visibilityState === "hidden" ? "hidden" : "visible"),
  );
  window.addEventListener("online", () => crumb("page", "online"));
  window.addEventListener("offline", () => crumb("page", "offline"));
  window.addEventListener("error", (e) =>
    crumb("error", e?.error?.name || "error"),
  );
  window.addEventListener("unhandledrejection", () =>
    crumb("error", "rejection"),
  );
} catch {
  // a page with no config (or no window) reports nothing
}
