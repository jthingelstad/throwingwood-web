// JSX, one setting for every place that reads it: Preact's automatic runtime
// (docs/CLIENT.md "Preact"). tools/build.mjs bundles .jsx with JSX; Node has no JSX of
// its own (it takes the types off a .ts file by itself, not a .tsx), so the tests run with
// tools/jsx-register.mjs (`node --import`), which turns a .tsx module into JavaScript with esbuild as Node loads it, with the same settings.
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

export const JSX = { jsx: "automatic", jsxImportSource: "preact" };

// A game mode's stylesheet and pictures (src/modes/<id>/), imported by its module: the
// text of a .css, the address of a picture. Node's tests get the same kinds of value.
export const ASSET_LOADERS = {
  ".css": "text",
  ".svg": "file",
  ".png": "file",
  ".webp": "file",
};

export function registerJsx() {
  registerHooks({
    load(url, context, nextLoad) {
      const asset = url.startsWith("file:") && ASSET_LOADERS[path.extname(url)];
      if (asset) {
        const file = fileURLToPath(url);
        const value =
          asset === "text"
            ? fs.readFileSync(file, "utf8")
            : `/assets/${path.basename(file)}`;
        return {
          format: "module",
          source: `export default ${JSON.stringify(value)};`,
          shortCircuit: true,
        };
      }
      const loader = url.startsWith("file:") && /\.(jsx|tsx)$/.exec(url)?.[1];
      if (!loader) return nextLoad(url, context);
      const file = fileURLToPath(url);
      const { code } = transformSync(fs.readFileSync(file, "utf8"), {
        ...JSX,
        loader,
        format: "esm",
        target: "es2022",
        sourcefile: file,
        sourcemap: "inline",
      });
      return { format: "module", source: code, shortCircuit: true };
    },
  });
}
