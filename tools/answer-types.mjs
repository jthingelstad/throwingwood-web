// Real answers held to their types by the compiler (docs/TYPES.md "Answers"): each is
// written out as a constant of its type in a file of its own folder outside the
// repository, and tsc reads them. A fresh literal is checked both ways, so a field the
// type does not name is an error like one that is missing.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// compileAnswers("/…/api-answers.ts", "ApiAnswers", [{ key, value, about }]) -> the
// problems, one line each: [] when every value is an `ApiAnswers[key]`.
export function compileAnswers(typesFile, type, answers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-answers-"));
  try {
    const lines = [
      `import type { ${type} } from ${JSON.stringify(typesFile)};`,
    ];
    const at = [null];
    answers.forEach(({ key, value, about }, i) => {
      lines.push(
        `export const a${i}: ${type}[${JSON.stringify(key)}] = ${JSON.stringify(value)};`,
      );
      at.push(`${key} (${about})`);
    });
    const file = path.join(dir, "answers.ts");
    fs.writeFileSync(file, lines.join("\n") + "\n");
    fs.writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strictNullChecks: true,
          noEmit: true,
          skipLibCheck: true,
          module: "esnext",
          moduleResolution: "bundler",
          target: "esnext",
          allowImportingTsExtensions: true,
          types: [],
        },
        files: ["answers.ts"],
      }),
    );
    const out = spawnSync(
      path.join(ROOT, "node_modules/.bin/tsc"),
      ["-p", dir, "--pretty", "false"],
      { encoding: "utf8", maxBuffer: 1 << 26 },
    );
    if (out.error) throw out.error;
    const problems = [];
    for (const line of out.stdout.split("\n")) {
      const m = /answers\.ts\((\d+),\d+\): error (.*)$/.exec(line);
      if (m) problems.push(`${at[m[1] - 1]}: ${m[2]}`);
      else if (/error TS/.test(line)) problems.push(line);
      else if (/^\s/.test(line) && problems.length)
        problems[problems.length - 1] += line.trimEnd();
    }
    if (out.status !== 0 && !problems.length)
      problems.push(out.stdout || out.stderr || `tsc exited ${out.status}`);
    return problems;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
