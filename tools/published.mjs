// The check after a deploy that an address answers with the build's own bytes
// (tools/deploy.mjs).

// A page the CDN keeps for a while (`s-maxage`, 60 seconds: tools/delivery-plan.mjs) may
// come back as its old copy just after the invalidation, so an answer that differs is asked
// for again for this long. Anything else has to be right the first time.
export const SHARED_TRIES = 10;
export const SHARED_EVERY_MS = 10_000;

const shared = (response) =>
  response.ok &&
  /\bs-maxage=[1-9]/.test(response.headers.get("cache-control") ?? "");

// live(route) answers { response, bytes }; so does this, once the bytes are `expected`.
export async function publishedAs(
  route,
  expected,
  {
    live,
    tries = SHARED_TRIES,
    everyMs = SHARED_EVERY_MS,
    wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  },
) {
  for (let i = 1; ; i++) {
    const { response, bytes } = await live(route);
    if (response.ok && bytes.equals(expected)) return { response, bytes };
    if (i >= tries || !shared(response))
      throw new Error(`Published bytes differ: ${route} (${response.status})`);
    await wait(everyMs);
  }
}
