// The stylesheets' sources (src/styles/): a sheet with its @imports written in, in
// order. The build writes the legacy /game.css from it (tools/build.mjs buildStyles);
// the tests that read the game's rules read it too.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function styleSource(name) {
  const read = (file) =>
    fs
      .readFileSync(file, "utf8")
      .replace(/^@import "(.+)";\n?/gm, (_, rel) =>
        read(path.join(path.dirname(file), rel)),
      );
  return read(path.join(ROOT, "src/styles", `${name}.css`));
}
