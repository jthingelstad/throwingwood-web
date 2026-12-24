// Update the API first, then publish and verify the site for a full delivery.
// The API targets are throwing-wood-api's and throwing-wood-site-api's
// (Lambda functions) and the site api's Web Function, throwing-wood-web-api
// (tools/web-api-deploy.mjs).
//
//   KUBB_PRODUCTION=true npm run build && npm run deploy
//
// By hand, KUBB_SITE_ONLY=true publishes the pages alone (delivery-plan.mjs deployConfig).
//
// It runs in the GitHub deploy job, as the delivery role, for the current
// head of main; or by hand on Otto as the cloud-engineer identity (the
// first publish, before the repository exists). Either way it refuses a build
// that is not the deploy build.
//
// An old hashed asset stays published, so a page a
// browser still holds keeps loading the client it was built with.
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import {
  CloudFrontClient,
  CreateInvalidationCommand,
  waitUntilInvalidationCompleted,
} from "@aws-sdk/client-cloudfront";
import {
  LambdaClient,
  GetFunctionCommand,
  UpdateFunctionCodeCommand,
  waitUntilFunctionUpdatedV2,
} from "@aws-sdk/client-lambda";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  associationKey,
  deployConfig,
  MARKERS,
  prepareObject,
  publicationOrder,
} from "./delivery-plan.mjs";
import { LambdaWebClient } from "@aws-sdk/client-lambda-web";
import { bundleApi, bundleWebApi } from "./api-bundle.mjs";
import { publishedAs } from "./published.mjs";
import { checkApiHealth, deployWebApi } from "./web-api-deploy.mjs";
import { deliveries as emoteDeliveries, refuseUnpublished } from "./emotes.mjs";
import { bundlePages } from "./pages-bundle.mjs";

const REPOSITORY = "jthingelstad/throwingwood-web";
const LOCAL_ROLE = ":assumed-role/ProjectsCloudEngineer/";
const ci = process.env.GITHUB_ACTIONS === "true";
const config = deployConfig(
  JSON.parse(await fs.readFile("infra/deployment.json", "utf8")),
  { ci, env: process.env },
);
if (!ci && !config.pitchesStack)
  console.log("Pages only: the api stays as it is");
if (
  ci &&
  (process.env.GITHUB_REPOSITORY !== REPOSITORY ||
    process.env.GITHUB_REF !== "refs/heads/main" ||
    !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA || ""))
)
  throw new Error("Only this repository's main branch publishes");
if (!config.distributionId || !config.siteBucket)
  throw new Error(
    "infra/deployment.json is incomplete; run npm run infra:apply first",
  );
const settings = { region: config.region, maxAttempts: 5 };
const identity = await new STSClient(settings).send(
  new GetCallerIdentityCommand({}),
);
if (identity.Account !== config.account)
  throw new Error("Unexpected AWS account");
if (ci) {
  const expectedRole = config.deploymentRoleArn?.split("/").at(-1);
  if (!expectedRole || !identity.Arn.includes(`:assumed-role/${expectedRole}/`))
    throw new Error("Unexpected deployment identity");
} else if (!identity.Arn.includes(LOCAL_ROLE))
  throw new Error(
    "A publish from this machine runs as the cloud-engineer identity",
  );

// The production job is serialized. Recheck after the build, just before
// publication. Once started, finish the API, site and invalidation together.
import { lists, media, validateCatalog } from "./catalog-release.mjs";
const catalogOnly = ci && process.env.DELIVERY_SCOPE === "catalog";
const apiOnly = ci && process.env.DELIVERY_SCOPE === "api";
const revision = apiOnly
  ? { production: true, commit: process.env.GITHUB_SHA }
  : JSON.parse(await fs.readFile("dist/revision.json", "utf8"));
if (!revision.production)
  throw new Error(
    "dist/ is not the deploy build: KUBB_PRODUCTION=true npm run build",
  );
if (ci && revision.commit !== process.env.GITHUB_SHA)
  throw new Error("Build does not match this commit");
async function beginPublication() {
  if (!ci) return;
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/git/ref/heads/main`,
    {
      headers: {
        authorization: `Bearer ${process.env.GH_TOKEN}`,
        accept: "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok) throw new Error("Could not confirm main revision");
  const head = (await response.json()).object.sha;
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error("Invalid main revision");
  if (head !== process.env.GITHUB_SHA) {
    await fs.appendFile(process.env.GITHUB_OUTPUT, "superseded=true\n");
    console.log("Superseded before publication");
    process.exit(0);
  }
}

async function files(folder) {
  const result = [];
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    const name = path.join(folder, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Symlink in publication output: ${name}`);
    if (entry.isDirectory()) result.push(...(await files(name)));
    else result.push(path.relative("dist", name).split(path.sep).join("/"));
  }
  return result;
}

const s3 = new S3Client(settings);
const cdn = new CloudFrontClient(settings);
let uploaded = 0;
let unchanged = 0;
async function upload(key) {
  const object = prepareObject(key, await fs.readFile(path.join("dist", key)));
  try {
    const head = await s3.send(
      new HeadObjectCommand({ Bucket: config.siteBucket, Key: key }),
    );
    if (
      head.Metadata?.sha256 === object.Metadata.sha256 &&
      head.ContentType === object.ContentType &&
      head.CacheControl === object.CacheControl &&
      !head.ContentEncoding
    ) {
      unchanged++;
      return;
    }
  } catch (error) {
    if (error.$metadata?.httpStatusCode !== 404) throw error;
  }
  await s3.send(
    new PutObjectCommand({ Bucket: config.siteBucket, Key: key, ...object }),
  );
  uploaded++;
}

if (!apiOnly) {
  // The emote animations and sounds are published apart from the site (tools/emotes.mjs):
  // a catalog or sound index goes out only once every file it names is in the bucket, or
  // in dist/ to go up with this deploy (a local copy in public/art/emotes/, which git
  // ignores; the deploy job's checkout has none).
  await validateCatalog("dist", async () => {
    const response = await fetch(
      new URL("/art/emotes/catalog.json", config.productionUrl),
      { signal: AbortSignal.timeout(15000) },
    );
    if (!response.ok) throw Error("Could not verify previous catalog");
    return response.json();
  });
  await refuseUnpublished(
    await emoteDeliveries("dist/art/emotes"),
    async (item) => {
      try {
        const bytes = await fs.readFile(
          path.join("dist/art/emotes", item.file),
        );
        if (createHash("sha256").update(bytes).digest("hex") === item.sha256)
          return true;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      try {
        const head = await s3.send(
          new HeadObjectCommand({ Bucket: config.siteBucket, Key: item.key }),
        );
        return head.Metadata?.sha256 === item.sha256;
      } catch (error) {
        if (error.$metadata?.httpStatusCode === 404) return false;
        throw error;
      }
    },
  );
}
await beginPublication();
// The api function's code (throwing-wood-api), when its bundle changed since the last
// deploy (or infra:apply pitches), once the pitches stack runs it ("pitchesStack").
const api = {};
const apiFunctions = config.pitchesStack
  ? [config.pitches?.functionName, config.pitches?.siteFunctionName].filter(
      Boolean,
    )
  : [];
const apiBundle = apiFunctions.length ? await bundleApi() : null;
if (apiFunctions.length) {
  const lambda = new LambdaClient(settings);
  const bundle = apiBundle;
  let uploadedCode = false;
  for (const name of apiFunctions) {
    const live = await lambda.send(
      new GetFunctionCommand({ FunctionName: name }),
    );
    if (live.Configuration.CodeSha256 === bundle.codeSha256) {
      api[name] = "unchanged";
      continue;
    }

    if (!uploadedCode) {
      await s3.send(
        new PutObjectCommand({
          Bucket: config.codeBucket,
          Key: bundle.key,
          Body: bundle.zip,
          ContentType: "application/zip",
        }),
      );
      uploadedCode = true;
    }
    await lambda.send(
      new UpdateFunctionCodeCommand({
        FunctionName: name,
        S3Bucket: config.codeBucket,
        S3Key: bundle.key,
      }),
    );
    await waitUntilFunctionUpdatedV2(
      { client: lambda, maxWaitTime: 300 },
      { FunctionName: name },
    );
    api[name] = `updated to ${bundle.key}`;
  }
}

// The site api's Web Function (throwing-wood-web-api), once the pitches stack runs it:
// a new revision of the new package, the endpoint moved to it (tools/web-api-deploy.mjs).
const webBundle =
  config.pitchesStack && config.pitches?.webFunctionName
    ? await bundleWebApi()
    : null;
if (webBundle) {
  const name = config.pitches.webFunctionName;
  api[name] = await deployWebApi({
    client: new LambdaWebClient(settings),
    bundle: webBundle,
    functionName: name,
    codeBucket: config.codeBucket,
    putCode: (key, zip) =>
      s3.send(
        new PutObjectCommand({
          Bucket: config.codeBucket,
          Key: key,
          Body: zip,
          ContentType: "application/zip",
        }),
      ),
  });
}

// Which api answers /api/* now, asked through both hosts (API.md "GET /api/health"):
// the Web Function's bundle where the site sends /api/* to it, else the site function's.
const answering = config.apiWebFunction ? webBundle : apiBundle;
if (answering) {
  const hosts = [
    new URL(config.productionUrl).host,
    ...(config.playHost ? ["play.throwingwood.com"] : []),
  ];
  api.health = await checkApiHealth({
    hosts,
    expected: { commit: answering.commit, bundle: answering.codeHash },
  });
}

if (apiOnly) {
  console.log(JSON.stringify({ commit: revision.commit, api }));
} else {
  // Assets and scripts first, then pages, then the revision and version
  // markers, so a page never points at a file that is not there yet and no open
  // tab is told of a release before its pages are up.
  const ordered = publicationOrder(await files("dist")).filter(
    (k) => !catalogOnly || media(k) || lists.includes(k),
  );
  // A later deploy without the team variable also withdraws a published association.
  if (!catalogOnly && !ordered.includes(associationKey)) {
    const object = { Bucket: config.siteBucket, Key: associationKey };
    let exists = true;
    try {
      await s3.send(new HeadObjectCommand(object));
    } catch (error) {
      if (error.$metadata?.httpStatusCode !== 404) throw error;
      exists = false;
    }
    if (exists) await s3.send(new DeleteObjectCommand(object));
  }
  for (const group of [
    ordered.filter(
      (k) => !k.endsWith(".html") && !MARKERS.includes(k) && !lists.includes(k),
    ),
    ...lists.map((key) => [key]),
    ordered.filter((k) => k.endsWith(".html")),
    catalogOnly ? [] : MARKERS,
  ]) {
    let next = 0;
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        while (next < group.length) await upload(group[next++]);
      }),
    );
  }

  const invalidation = await cdn.send(
    new CreateInvalidationCommand({
      DistributionId: config.distributionId,
      InvalidationBatch: {
        CallerReference: ci
          ? `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`
          : `local-${Date.now()}`,
        Paths: catalogOnly
          ? { Quantity: 2, Items: ["/art/*", "/badges.json"] }
          : { Quantity: 1, Items: ["/*"] },
      },
    }),
  );
  await waitUntilInvalidationCompleted(
    { client: cdn, maxWaitTime: 900, minDelay: 10 },
    { DistributionId: config.distributionId, Id: invalidation.Invalidation.Id },
  );

  for (const host of ["throwingwood.com", "play.throwingwood.com"])
    for (const key of lists)
      await publishedAs(
        `https://${host}/${key}`,
        await fs.readFile("dist/" + key),
        {
          live: async (url) => {
            const response = await fetch(url, {
              redirect: "error",
              signal: AbortSignal.timeout(30000),
            });
            return {
              response,
              bytes: Buffer.from(await response.arrayBuffer()),
            };
          },
        },
      );
  if (catalogOnly) {
    console.log(
      JSON.stringify({ catalog: revision.commit, uploaded, unchanged, api }),
    );
  } else {
    // The pitch pages function is the site stack's (a web function revision names its
    // package), so a deploy only says when its code has moved on: the delivery role
    // never changes infrastructure, and npm run infra:apply -- site brings it live.
    let pages = "not deployed";
    if (config.pages?.codeKey) {
      const { key } = await bundlePages();
      pages =
        key === config.pages.codeKey
          ? "unchanged"
          : `differs (${key}): npm run infra:apply -- site`;
    }

    const live = async (route) => {
      const response = await fetch(new URL(route, config.productionUrl), {
        signal: AbortSignal.timeout(30000),
      });
      return { response, bytes: Buffer.from(await response.arrayBuffer()) };
    };
    const page = await fs.readFile("dist/pitch/index.html", "utf8");
    // each kind of page's one stylesheet, the hashed name the page itself gives
    const sheet = async (file) => {
      const html = await fs.readFile(path.join("dist", file), "utf8");
      const href = html.match(
        /<link rel="stylesheet" href="(\/assets\/[^"]+\.css)">/,
      )?.[1];
      if (!href) throw new Error(`${file} names no hashed stylesheet`);
      return [href, href.slice(1)];
    };
    const wasm = JSON.parse(
      page.match(/id="kubb-config">(.*?)<\/script>/s)[1],
    ).wasmUrl;
    for (const [route, file] of [
      ["/", "index.html"],
      ["/rules/", "rules/index.html"],
      ["/practice/", "practice/index.html"],
      ["/p/abcd2345", "pitch/index.html"],
      await sheet("index.html"),
      await sheet("pitch/index.html"),
      [wasm, wasm.slice(1)],
      ["/revision.json", "revision.json"],
      ["/version.json", "version.json"],
      ["/names-words.json", "names-words.json"],
      ["/look.json", "look.json"],
      ["/hollers.json", "hollers.json"],
      ["/badges.json", "badges.json"],
      ...(ordered.includes(associationKey)
        ? [["/" + associationKey, associationKey]]
        : []),
    ]) {
      const { response } = await publishedAs(
        route,
        await fs.readFile(path.join("dist", file)),
        { live },
      );
      if (
        file === associationKey &&
        (response.redirected ||
          response.headers.get("content-type") !== "application/json")
      )
        throw new Error("The pitch association must serve JSON directly");
      if (
        route === wasm &&
        response.headers.get("content-type") !== "application/wasm"
      )
        throw new Error(
          `The Lua VM is served as ${response.headers.get("content-type")}`,
        );
    }
    // The deployed release must never be cached, by CloudFront or a browser.
    const version = await live("/version.json");
    if (
      !/no-store/.test(version.response.headers.get("cache-control") || "") ||
      /^Hit/i.test(version.response.headers.get("x-cache") || "")
    )
      throw new Error(
        `version.json is cacheable: ${version.response.headers.get("cache-control")}, ${version.response.headers.get("x-cache")}`,
      );
    const missing = await live("/no-such-page/");
    if (
      missing.response.status !== 404 ||
      !missing.bytes.toString().includes("There is no page at this address")
    )
      throw new Error(
        `The 404 page is not served (${missing.response.status})`,
      );

    console.log(
      JSON.stringify({
        commit: revision.commit,
        uploaded,
        unchanged,
        url: config.productionUrl,
        invalidation: invalidation.Invalidation.Id,
        api,
        pages,
      }),
    );
  }
}
