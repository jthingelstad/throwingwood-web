// Play Kubb 99 with its three additions (kubb-engine#221: the ramp, the showdown and the
// knockout) against seven computers, on this machine alone:
//
//   node tools/kubb99.mjs [the engine's folder]      PORT=4499 to move it
//
// The additions are in no release yet, so the engine is a checkout of that pull request, by
// default the folder kubb99-engine beside this one. It takes the staged engine's place in a
// local 4.x build (KUBB_STAGED_ENGINE); vendor/ is not touched, and a production build
// refuses it. No account, pitch server or api: the page keeps the game on the device.
// Stop with Control-C.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const GAME =
  "/p/k7m2qx4pz9ab?solo=1&play=1&nohowto=1&variant=speed&game=many";

export async function startKubb99({ engine, port = 0 } = {}) {
  const dir = path.resolve(engine ?? path.join(root, "../kubb99-engine"));
  const rules = path.join(dir, "modes/speed/many.lua");
  if (
    !fs.existsSync(rules) ||
    !fs.readFileSync(rules, "utf8").includes("MANY.EXTRAS")
  )
    throw new Error(
      `${dir} is not an engine with Kubb 99's additions (kubb-engine#221)`,
    );
  process.chdir(root);
  process.env.KUBB_STAGED_ENGINE = dir;
  const { buildSite } = await import("./build.mjs");
  const { startPreview } = await import("./preview.mjs");
  await buildSite({ quiet: true, stage4: true, production: false });
  // a copy of its own, so another build in this folder does not change it
  const served = path.join("build", `kubb99-${process.pid}`);
  fs.cpSync("dist", served, { recursive: true });
  const server = await startPreview({ root: served, port });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close() {
      server.close();
      server.closeAllConnections?.();
      fs.rmSync(served, { recursive: true, force: true });
    },
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { base, close } = await startKubb99({
    engine: process.argv[2] && path.resolve(process.argv[2]),
    port: Number(process.env.PORT || 4499),
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => (close(), process.exit(0)));
  console.log(`Kubb 99: ${base}${GAME}`);
  console.log("Control-C stops it.");
  if (process.platform === "darwin" && !process.env.NO_OPEN)
    execFile("/usr/bin/open", [base + GAME], () => {});
}
