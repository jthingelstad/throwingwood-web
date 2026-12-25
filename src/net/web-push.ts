// Notifications on the web for Follow a pitch (backend/api/API.md "Watch a pitch"; Jamie,
// 2026-12-19: "I could not see any way in the game to 'follow' a pitch and get a push
// notification when a player comes to the pitch"). The browser's own Web Push: the
// game's service worker (src/sw/service-worker.js) is subscribed with the api's key, the
// subscription goes to PUT account/device as `platform: "web"`, and the worker shows
// what the api sends and opens the pitch when it is tapped.
//
//   const push = webPush({ base: "/api" });
//   await push.enable()  -> "on" | "denied" | "unsupported" | "off" | "failed"
//   await push.disable() -> unsubscribes this browser and takes it off the account
//   push.state()         -> "on" | "denied" | "ask" | "unsupported", without asking
//
// enable() asks for permission only from a tap (FOLLOW), never on its own, and first,
// before any network call, so the browser still counts it as the tap's. "off": the api
// has no key yet (503 push-off), so nothing is subscribed. "unsupported": no service
// worker here (a page off the game's host, or a browser without Web Push; on iPhone and
// iPad, only the game added to the Home Screen has it).
import { apiCall } from "./api.ts";

const env = () => ({
  nav: globalThis.navigator,
  win: globalThis.window ?? globalThis,
});

export function pushSupported({ nav, win }: { nav?: any; win?: any } = env()) {
  return (
    !!nav?.serviceWorker &&
    typeof win?.PushManager === "function" &&
    typeof win?.Notification === "function"
  );
}

// the api's base64url key as the bytes subscribe() takes
function keyBytes(key: Record<string, any>) {
  const b64 = key.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function webPush({
  base = "/api",
  fetch = globalThis.fetch,
  nav = env().nav,
  win = env().win,
  waitMs = 4000,
}: {
  base?: string;
  fetch?: (...args: any[]) => any;
  nav?: any;
  win?: any;
  waitMs?: number;
} = {}) {
  const call = (name: string, opts: any = {}) =>
    apiCall({ base, call: name, fetch, credentials: "same-origin", ...opts });
  const supported = () => pushSupported({ nav, win });

  // the worker that is in charge of this page, or null when none is registered here
  async function registration() {
    const reg = await nav.serviceWorker.getRegistration?.();
    if (!reg) return null;
    return Promise.race([
      nav.serviceWorker.ready,
      new Promise((r) => setTimeout(() => r(null), waitMs)),
    ]);
  }

  async function register(sub: Record<string, any>) {
    const json = sub.toJSON?.() ?? {};
    await call("account/device", {
      method: "PUT",
      body: { platform: "web", token: sub.endpoint, keys: json.keys ?? {} },
    });
  }

  return {
    state() {
      if (!supported()) return "unsupported";
      const p = win.Notification.permission;
      return p === "granted" ? "on" : p === "denied" ? "denied" : "ask";
    },

    async enable() {
      if (!supported()) return "unsupported";
      let permission = win.Notification.permission;
      if (permission === "default")
        try {
          permission = await win.Notification.requestPermission();
        } catch {
          permission = "default";
        }
      if (permission !== "granted") return "denied";
      try {
        const reg = await registration();
        if (!reg?.pushManager) return "unsupported";
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          let key;
          try {
            key = (await call("account/device/web-key")).key;
          } catch (err) {
            if (err?.code === "push-off") return "off";
            throw err;
          }
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyBytes(key),
          });
        }
        // every time: the subscription may be new, or this account's since a sign-in
        await register(sub);
        return "on";
      } catch {
        return "failed";
      }
    },

    // signing out: this browser is no one's to notify any more
    async disable() {
      if (!supported()) return;
      try {
        const reg = await nav.serviceWorker.getRegistration?.();
        const sub = await reg?.pushManager?.getSubscription();
        if (!sub) return;
        await call("account/device", {
          method: "DELETE",
          body: { platform: "web", token: sub.endpoint },
        }).catch(() => {});
        await sub.unsubscribe();
      } catch {
        // nothing to take off
      }
    },
  };
}
