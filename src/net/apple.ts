// Only the public state and nonce go to Apple. A popup keeps the pending
// pitch, TV code or Settings page in the original tab.
export const APPLE_SCRIPT =
  "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
export const APPLE_BUTTON = "https://appleid.cdn-apple.com/appleid/button";
let loading: any;

export function appleSDK() {
  if (!loading)
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timer = setTimeout(failed, 15000);
      function failed() {
        clearTimeout(timer);
        script.remove();
        loading = null;
        reject(new Error("Apple unavailable"));
      }
      script.onload = () => {
        clearTimeout(timer);
        if (!window.AppleID?.auth) return failed();
        resolve(window.AppleID.auth);
      };
      script.onerror = failed;
      script.src = APPLE_SCRIPT;
      script.referrerPolicy = "no-referrer";
      document.head.append(script);
    });
  return loading;
}

// The click must open the popup synchronously. Fetch the challenge and
// library before enabling the button. Drop late replies on close or retry.
export function appleAttempt(
  api: any,
  account: Record<string, any>,
  sdk: (...args: any[]) => any = appleSDK,
) {
  let flow: any,
    auth: any,
    finished = false;
  const intent = account ? "link" : "sign-in";
  const proof = () => ({ state: flow.state, verifier: flow.verifier });
  function cancel() {
    if (finished) return;
    finished = true;
    if (flow) void api.apple("cancel", proof()).catch(() => {});
  }
  function current() {
    if (finished || !flow || Date.now() >= flow.expires)
      throw Object.assign(new Error("Start again"), { code: "expired" });
  }
  return {
    cancel,
    async prepare() {
      flow = await api.apple("challenge", {
        intent,
        ...(account ? { account: account.id } : {}),
      });
      if (finished) {
        void api.apple("cancel", proof()).catch(() => {});
        return;
      }
      auth = await sdk();
      current();
    },
    async authorize() {
      current();
      auth.init({
        clientId: flow.audience,
        redirectURI: flow.redirectUri,
        scope: "email",
        state: flow.state,
        nonce: flow.nonce,
        usePopup: true,
      });
      const result = await auth.signIn();
      current();
      const a = result?.authorization;
      if (!a || a.state !== flow.state || !a.code || !a.id_token)
        throw new Error("Invalid Apple reply");
      const reply = await api.apple("verify", {
        ...proof(),
        code: a.code,
        identityToken: a.id_token,
      });
      if (finished) throw new Error("Cancelled");
      if (account) {
        if (reply.confirm !== true || reply.account !== account.id)
          throw new Error("Player changed");
        return { confirm: true };
      }
      if (reply.account?.id) {
        finished = true;
        return { account: reply.account };
      }
      if (reply.unlinked !== true) throw new Error("Invalid sign-in result");
      return { unlinked: true, canCreate: reply.canCreate === true };
    },
    async confirm() {
      current();
      const reply = await api.apple(account ? "link" : "create", {
        ...proof(),
        ...(account ? { account: account.id } : {}),
      });
      if (finished) throw new Error("Cancelled");
      finished = true;
      if (account ? !reply.linked : !reply.account?.id)
        throw new Error("Invalid confirmation");
      return reply;
    },
  };
}
