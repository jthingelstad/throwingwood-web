// The api function's code: backend/api/handler.mjs bundled by esbuild to one ESM file,
// index.mjs (the AWS SDK left out: the Node.js runtime has it, Secrets Manager's client
// included), zipped byte for byte the same every time and on every machine (zipOne
// below), so its hash names the bundle. The file is stored, not deflated: Node's zlib
// deflates the same bytes differently on x86-64 (CI) and arm64 (a Mac), which made CI's
// zip hash differently from a local build's. A stored zip is a function of index.mjs
// alone; Lambda takes it as it is. tools/pages-bundle.mjs and tools/reels-bundle.mjs
// package their own way.
//
//   node tools/api-bundle.mjs   write build/api.zip and print its key
//
// With "pitchesStack": true in infra/deployment.json, tools/infra.mjs uploads it as
// s3://<code bucket>/api/<sha256>.zip (the site stack's code bucket, which keeps its old
// name) and passes ApiCodeKey to the pitches stack (infra/pitches.json);
// tools/deploy.mjs updates throwing-wood-api's code when Lambda's CodeSha256 differs.
//
// The site api's Web Function (throwing-wood-web-api) takes its own package,
// bundleWebApi: backend/api/main.mjs (a Node HTTP server around the same api) as
// index.js with the AWS SDK inside it (the Web Functions runtime carries none) and
// package.json (type: module) beside it, named by a hash of its contents like the
// pages function's (contentHash): api-web/<sha256>.zip.
//
//   node tools/api-bundle.mjs web   write build/api-web.zip and print its key
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { contentHash, zipFiles } from "./pages-bundle.mjs";

export const API_ENTRY = "backend/api/handler.mjs";
export const WEB_API_ENTRY = "backend/api/main.mjs";

// A zip of one stored file with every field fixed: DOS date 1980-01-01, no
// extra fields, Unix mode 0644.
export function zipOne(name, data) {
  const nameBytes = Buffer.from(name, "utf8");
  const stored = Buffer.from(data);
  const crc = zlib.crc32(data);
  const DOS_TIME = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(10, 4); // version needed: 1.0, stored
  local.writeUInt16LE(0x0800, 6); // UTF-8 names
  local.writeUInt16LE(0, 8); // stored
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(stored.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  local.writeUInt16LE(0, 28);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, 2.0
  central.writeUInt16LE(10, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(DOS_TIME, 12);
  central.writeUInt16LE(DOS_DATE, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(stored.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt16LE(0, 30); // extra
  central.writeUInt16LE(0, 32); // comment
  central.writeUInt16LE(0, 34); // disk
  central.writeUInt16LE(0, 36); // internal attributes
  central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  central.writeUInt32LE(0, 42); // local header offset

  const localSize = local.length + nameBytes.length + stored.length;
  const centralSize = central.length + nameBytes.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localSize, 16);
  return Buffer.concat([local, nameBytes, stored, central, nameBytes, end]);
}

// The newest commit that changed any of `files` (and package-lock.json, which pins
// what node_modules gave the bundle), "+dirty" when one of them differs from it, or
// null where git cannot say: outside a repository or in a shallow clone, whose oldest
// commit would claim every file. The api answers it on GET /api/health
// (backend/api/build.mjs). Two builds of the same code on main agree, so a merge that
// leaves the api alone leaves its bundle alone.
export function sourceCommit(files, git = gitCommand) {
  const paths = [
    ...new Set([
      ...files.filter((f) => !f.includes("node_modules/")),
      "package-lock.json",
    ]),
  ].sort();
  try {
    if (git("rev-parse", "--is-shallow-repository") !== "false") return null;
    const commit = git("log", "-1", "--format=%H", "--", ...paths);
    if (!/^[0-9a-f]{40}$/.test(commit)) return null;
    const dirty = git("status", "--porcelain", "--", ...paths);
    return dirty ? `${commit}+dirty` : commit;
  } catch {
    return null;
  }
}
function gitCommand(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

// esbuild twice: once to learn what the bundle is made from, then with its commit.
async function bundled(options) {
  const first = await build({ ...options, metafile: true, write: false });
  const commit = sourceCommit(Object.keys(first.metafile.inputs));
  const result = await build({
    ...options,
    write: false,
    define: { __API_COMMIT__: JSON.stringify(commit) },
  });
  const code = Buffer.from(result.outputFiles[0].contents);
  return {
    code,
    commit,
    codeHash: createHash("sha256").update(code).digest("hex"),
  };
}

export async function bundleApi() {
  const { code, commit, codeHash } = await bundled({
    entryPoints: [API_ENTRY],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    external: ["@aws-sdk/*"],
    minify: false,
    legalComments: "none",
    logLevel: "silent",
  });
  const zip = zipOne("index.mjs", code);
  const hex = createHash("sha256").update(zip).digest("hex");
  return {
    zip,
    key: `api/${hex}.zip`,
    codeSha256: createHash("sha256").update(zip).digest("base64"),
    commit,
    codeHash,
  };
}

// The Web Function's package: { zip, key, commit, codeHash }, the key
// api-web/<content hash>.zip.
export async function bundleWebApi() {
  const { code, commit, codeHash } = await bundled({
    entryPoints: [WEB_API_ENTRY],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    minify: false,
    legalComments: "none",
    logLevel: "silent",
    // the SDK's CommonJS parts ask for require
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
  });
  const entries = [
    { name: "index.js", data: code },
    { name: "package.json", data: Buffer.from('{"type":"module"}\n') },
  ];
  return {
    zip: zipFiles(entries),
    key: `api-web/${contentHash(entries)}.zip`,
    commit,
    codeHash,
  };
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "web"
) {
  const bundle = await bundleWebApi();
  await fs.mkdir("build", { recursive: true });
  await fs.writeFile("build/api-web.zip", bundle.zip);
  console.log(
    `build/api-web.zip ${bundle.zip.length} bytes, key ${bundle.key}, commit ${bundle.commit}, code ${bundle.codeHash}`,
  );
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bundle = await bundleApi();
  await fs.mkdir("build", { recursive: true });
  await fs.writeFile("build/api.zip", bundle.zip);
  console.log(
    `build/api.zip ${bundle.zip.length} bytes, key ${bundle.key}, CodeSha256 ${bundle.codeSha256}, commit ${bundle.commit}, code ${bundle.codeHash}`,
  );
}
