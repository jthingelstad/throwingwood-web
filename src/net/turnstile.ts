// Cloudflare Turnstile on the sign-in sheet (src/ui/account.ts): its script is loaded
// only when the sheet opens, once a page, from the one origin the CSP allows for it
// (src/site/csp.ts, TURNSTILE_ORIGIN in src/site/site.ts). The site key is the page's
// config.turnstile.sitekey: the real one in the deploy build, Cloudflare's always-pass
// test key everywhere else (tools/build.mjs). The token goes to the api's
// account/start, which checks it with Cloudflare (backend/api/API.md "Accounts").
//
//   const w = await mountTurnstile(el, { sitekey, script, onToken, onLost })
//   w.reset()   a fresh check (after a refused send)
//   w.remove()  takes the widget away
let loading: any = null;

export function loadTurnstile(script: any, doc: any = globalThis.document) {
  if ((globalThis as any).turnstile)
    return Promise.resolve((globalThis as any).turnstile);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const tag = doc.createElement("script");
    tag.src = script;
    tag.async = true;
    tag.onload = () =>
      (globalThis as any).turnstile
        ? resolve((globalThis as any).turnstile)
        : reject(new Error("Turnstile did not start"));
    tag.onerror = () => {
      loading = null;
      tag.remove();
      reject(new Error("Turnstile did not load"));
    };
    doc.head.append(tag);
  });
  return loading;
}

export async function mountTurnstile(
  el: any,
  {
    sitekey,
    script,
    onToken,
    onLost = null,
    load = loadTurnstile,
  }: {
    sitekey?: any;
    script?: any;
    onToken?: any;
    onLost?: any;
    load?: (...args: any[]) => any;
  },
) {
  const ts = await load(script);
  const id = ts.render(el, {
    sitekey,
    action: "signin",
    appearance: "always",
    callback: (token: any) => onToken(token),
    "expired-callback": () => onLost?.(),
    "error-callback": () => {
      onLost?.();
      // a failed check is shown in the widget itself; nothing more to say
      return true;
    },
  });
  return {
    reset() {
      try {
        ts.reset(id);
      } catch {
        /* the widget has gone */
      }
      onLost?.();
    },
    remove() {
      try {
        ts.remove(id);
      } catch {
        /* the widget has gone */
      }
    },
  };
}
