// The player's choice is optional. The device hint is for outgoing notices
// only. Automatic always resolves on the device showing the interface.
import { ApiError } from "./checks.mjs";
import { openGate } from "./social-writes.mjs";

const supported = (value) => ["en", "sv", "de", "es"].includes(value);

export function privateLanguages(row) {
  return {
    ...(supported(row?.language) ? { language: row.language } : {}),
    ...(supported(row?.deviceLanguage)
      ? { deviceLanguage: row.deviceLanguage }
      : {}),
  };
}

// `hint`: the language of the page or app that asked for a sign-in mail, for an address
// whose player has none kept here. One this service does not write in is English.
export async function noticeLanguage(store, id, hint = null) {
  if (!id) return "en";
  const { language, deviceLanguage } = privateLanguages(
    await store.get(`acct#${id}`, "language"),
  );
  return language ?? deviceLanguage ?? (supported(hint) ? hint : "en");
}

// Patch only the fields the caller supplied. An Automatic device may report
// its language while another device is saving an explicit selection.
export async function saveLanguage(store, id, body) {
  const choice = Object.hasOwn(body, "language");
  const device = Object.hasOwn(body, "deviceLanguage");
  if (
    typeof body.account !== "string" ||
    (!choice && !device) ||
    (choice && body.language !== null && !supported(body.language)) ||
    (device && !supported(body.deviceLanguage)) ||
    Object.keys(body).some(
      (k) => !["account", "language", "deviceLanguage"].includes(k),
    )
  )
    throw new ApiError(
      "bad-message",
      "Choose Automatic or a supported language.",
    );
  if (body.account !== id)
    throw new ApiError("account-changed", "The signed-in player changed.");
  const update = {
    pk: `acct#${id}`,
    sk: "language",
    set: privateLanguages(body),
    ...(choice && body.language === null ? { unset: ["language"] } : {}),
  };
  if (!(await store.atomic([openGate(id), update])))
    throw new ApiError("unavailable", "Try again later.");
}
