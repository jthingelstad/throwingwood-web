// What the browser has that TypeScript's own library does not, and what this site puts on
// `window` itself.
interface Window {
  /** Tests and the review pages read the running game here (docs/CLIENT.md). */
  __kubb: any;
  __arms: any;
  /** Apple's and Cloudflare's sign-in scripts, loaded when a sheet needs them. */
  AppleID: any;
  turnstile: any;
  webkitAudioContext: typeof AudioContext;
}
interface Navigator {
  /** iOS Safari: opened from the Home Screen. */
  standalone?: boolean;
  userAgentData?: any;
}
