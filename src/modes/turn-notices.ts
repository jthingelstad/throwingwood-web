// "Your turn" notices (backend/api/API.md "Your turn"): one for each turn a mode's game
// waits on this player, while they are away. The account's switch (`turnNotices`) is for
// all its browsers; this browser must be allowed to show them too (src/net/web-push.ts).
//
//   "on"      they come to this browser
//   "off"     they can: not allowed here yet, or turned off
//   "denied"  this browser was told no, which only its own settings change
//   null      nothing to offer (no mode, or a browser without them)
export function noticesNow(
  account: Record<string, any> | null,
  push: Record<string, any>,
) {
  if (typeof account?.turnNotices !== "boolean") return null;
  const here = push.state();
  if (here === "unsupported") return null;
  if (here === "denied") return "denied";
  return here === "on" && account.turnNotices ? "on" : "off";
}

// Turn them on or off, from a tap: { state, account }, the account as the api answers it,
// or null when it was not changed. The browser is asked first, while the tap still counts.
export async function setNotices(
  on: boolean,
  { push, api, account }: { push?: any; api?: any; account?: any },
) {
  if (on) {
    const here = await push.enable();
    if (here === "denied") return { state: "denied", account: null };
    if (here !== "on") throw new Error(`notices: ${here}`);
  }
  if (account.turnNotices === on)
    return { state: on ? "on" : "off", account: null };
  const next = await api.setTurnNotices(on);
  return { state: noticesNow(next, push), account: next };
}
