// Only the server talks to Valve. Keep the publisher key and the ticket out of
// exceptions, logs and responses. Always bind the ticket to our app and audience.
export function steamVerifier({
  keys,
  fetch = globalThis.fetch,
}: {
  keys?: any;
  fetch?: (...args: any[]) => any;
}) {
  return async (ticket: string) => {
    const config = await keys();
    const app = String(config?.STEAM_APP_ID ?? "");
    const key = config?.STEAM_PUBLISHER_KEY;
    if (
      !/^[1-9][0-9]{0,9}$/.test(app) ||
      Number(app) > 4294967295 ||
      typeof key !== "string" ||
      !key.trim()
    )
      throw new Error("Steam unavailable");
    const url = new URL(
      "https://partner.steam-api.com/ISteamUserAuth/AuthenticateUserTicket/v1/",
    );
    url.search = new URLSearchParams({
      key,
      appid: app,
      ticket,
      identity: "throwingwood",
    }).toString();
    const res = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error("Steam unavailable");
    const { response } = await res.json();
    const user = response?.params;
    // An account belongs to the authenticated player, including on shared copies.
    if (
      response?.error ||
      user?.result !== "OK" ||
      typeof user.steamid !== "string" ||
      !/^[1-9][0-9]{16}$/.test(user.steamid)
    )
      return null;
    return user.steamid;
  };
}
