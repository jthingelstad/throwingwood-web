// What the api function keeps in the private games bucket, for good (but below). Nothing in it is
// ever served; tools/games.mjs and tools/reports.mjs pull it.
//
//   games/pitch/<code>/<made>/<n>-<seq>.json.gz   every push of a pitch's start and actions,
//                                                 the signed envelope byte for byte
//                                                 (backend/api/push.ts pushKey)
//   games/dev/pitch/...                           the retired dev Worker's test play, no
//                                                 longer written (2026-12-02); what is
//                                                 left expires 14 days after it was
//                                                 written (infra/pitches.json)
//   games/browser/<yyyy-mm-dd>/<ms>-<random>.json.gz   a match played on one device:
//                                                 { t, game }, as the rooms function kept it;
//                                                 a signed-in player's is deleted with the
//                                                 account (s3GameEraser, below)
//   reports/<yyyy-mm-dd>/<ms>-<random>.json.gz    a player's report: { t, report }, the same
//                                                 (its key is on the account's log row
//                                                 for a signed-in player's match: read
//                                                 back for its score sheet)
//   errors/<yyyy-mm-dd>/<ms>-<random>.json.gz     an error report from a client: { t, error },
//                                                 the scrubbed fields its `client-error`
//                                                 log line carries and nothing more (no
//                                                 name, member id, address, pitch code or
//                                                 user agent), for good, like a report
//                                                 (API.md "An error report")
//   replays/<code>/<made>/<n>.json.gz             a backup of every kept replay, a year
//                                                 (the bucket's lifecycle rule): a pitch's
//                                                 match from its `keep` push, a shared
//                                                 match when its share is kept;
//                                                 { code, made, n, v, hash, replay }, the
//                                                 replay the engine plays (replayText)
//
// The players' names are in them. Nothing names the sender: no address, browser
// string or member id is added here (a push's actions carry the pitch's member ids, as
// the rooms function's records did).

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

export function randomTail(n = 8) {
  let out = "";
  for (const b of randomBytes(n)) out += ALPHABET[b % ALPHABET.length];
  return out;
}

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const stamp = (t: number) => String(t).padStart(13, "0");

export const reportKey = ({
  t,
  tail = randomTail(),
}: {
  t: number;
  tail?: string;
}) => `reports/${dayOf(t)}/${stamp(t)}-${tail}.json.gz`;
export const errorKey = ({
  t,
  tail = randomTail(),
}: {
  t: number;
  tail?: string;
}) => `errors/${dayOf(t)}/${stamp(t)}-${tail}.json.gz`;
export const gameKey = ({
  t,
  tail = randomTail(),
}: {
  t: number;
  tail?: string;
}) => `games/browser/${dayOf(t)}/${stamp(t)}-${tail}.json.gz`;

// `report` and `game` arrive as ASCII JSON text and go in as they are.
export const reportText = ({ t, report }: { t: number; report: string }) =>
  `{"t":${Number(t)},"report":${report}}`;
export const errorText = ({ t, error }: { t: number; error: string }) =>
  `{"t":${Number(t)},"error":${error}}`;
export const gameText = ({ t, game }: { t: number; game: string }) =>
  `{"t":${Number(t)},"game":${game}}`;
// A kept replay's backup: one object a match, so a pitch's rematches each keep theirs.
export const replayKey = ({
  code,
  made,
  n,
}: {
  code: string;
  made: number;
  n: number;
}) =>
  `replays/${code}/${String(made).padStart(13, "0")}/${String(n).padStart(4, "0")}.json.gz`;
// `data` is the replay's JSON text as the table keeps it, put in as it is.
export const replayText = ({
  code,
  made,
  n,
  v,
  hash = null,
  data,
}: {
  code: string;
  made: number;
  n: number;
  v: number;
  hash?: string | null;
  data: string;
}) =>
  `{"code":${JSON.stringify(code)},"made":${Number(made)},"n":${Number(n)},"v":${Number(v)},"hash":${JSON.stringify(hash)},"replay":${data}}`;

const put = (
  client: { send: (...args: any[]) => any },
  bucket: string,
  key: string,
  body: Buffer | string,
  extra: any = {},
) =>
  client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: gzipSync(body),
      ContentType: "application/json",
      ContentEncoding: "gzip",
      ...extra,
    }),
  );

// A push recorded once: S3's conditional write (If-None-Match: *) refuses a second object
// under the same key, so a retried push is "had" and the first copy stays.
export function s3Pushes({ client, bucket }: { client?: any; bucket: string }) {
  return async function recordPush({
    key,
    raw,
  }: {
    key: string;
    raw: Buffer | string;
  }) {
    if (!key.startsWith("games/pitch/"))
      throw new Error(`not a push key: ${key}`);
    try {
      await put(client, bucket, key, raw, { IfNoneMatch: "*" });
      return "kept";
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 412) return "had";
      throw error; // 409 (the same key being written at once) is retried by the pitch
    }
  };
}

export function s3Reports({ client, bucket }: { client?: any; bucket?: any }) {
  return async (entry: any) => {
    const key = reportKey(entry);
    await put(client, bucket, key, reportText(entry));
    return key;
  };
}

export function s3Errors({ client, bucket }: { client?: any; bucket?: any }) {
  return async (entry: any) => {
    const key = errorKey(entry);
    await put(client, bucket, key, errorText(entry));
    return key;
  };
}

export function s3Games({ client, bucket }: { client?: any; bucket?: any }) {
  return async (entry: any) => {
    const key = gameKey(entry);
    await put(client, bucket, key, gameText(entry));
    return key;
  };
}

// A one-device match's recording read back (its score sheet, API.md "A game's score
// sheet"): the text gameText wrote, or null when nothing is under the key. Only keys
// under games/browser/ are read.
export function s3GameReader({
  client,
  bucket,
}: {
  client?: any;
  bucket?: any;
}) {
  return async function readGame(key: unknown) {
    if (typeof key !== "string" || !key.startsWith("games/browser/"))
      return null;
    let out;
    try {
      out = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
    } catch (error) {
      if (
        error?.name === "NoSuchKey" ||
        error?.$metadata?.httpStatusCode === 404
      )
        return null;
      throw error;
    }
    const bytes = Buffer.from(await out.Body.transformToByteArray());
    // kept gzipped (ContentEncoding gzip); S3 hands back the stored bytes
    return (
      bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes
    ).toString("utf8");
  };
}

// A deleted account's one-device recordings taken away (API.md "The newsletter, your
// data, leaving"): only keys under games/browser/, the one prefix the api's role may
// delete. The bucket is versioned, so each delete leaves a delete marker and the old
// version expires 30 days later (infra/pitches.json); nothing here deletes a version.
// A key with nothing under it is not an error. Any key S3 could not delete throws, so
// the account's deletion stops before its rows go and a retry asks again.
export const RECORDING_PREFIX = "games/browser/";
export const isRecording = (key: string | null | undefined) =>
  typeof key === "string" &&
  key.startsWith(RECORDING_PREFIX) &&
  !key.includes("..");

export function s3GameEraser({
  client,
  bucket,
}: {
  client?: any;
  bucket: string;
}) {
  return async function eraseGames(keys: string[]) {
    const mine = [...new Set<string>(keys.filter(isRecording))];
    for (let i = 0; i < mine.length; i += 1000) {
      const out = await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: mine.slice(i, i + 1000).map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      );
      if (out?.Errors?.length)
        throw new Error(
          `${out.Errors.length} recordings not deleted: ${out.Errors[0].Code}`,
        );
    }
    return mine.length;
  };
}

// A replay backed up once a match: a second write of the same key (a `keep` push sent
// again) is refused by S3 and the first copy stays.
export function s3Replays({ client, bucket }: { client?: any; bucket?: any }) {
  return async function backupReplay(entry: any) {
    const key = replayKey(entry);
    try {
      await put(client, bucket, key, replayText(entry), { IfNoneMatch: "*" });
      return "kept";
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 412) return "had";
      throw error;
    }
  };
}

// For the tests: the same keys and texts, kept in `kept` (key -> Buffer or text).
export function memoryRecords() {
  const kept = new Map<any, any>();
  return {
    kept,
    async recordPush({ key, raw }: { key: string; raw: Buffer }) {
      if (kept.has(key)) return "had";
      kept.set(key, Buffer.from(raw));
      return "kept";
    },
    async keepReport(entry: { report: string; t: number }) {
      const key = reportKey(entry);
      kept.set(key, reportText(entry));
      return key;
    },
    async keepError(entry: { error: string; t: number }) {
      const key = errorKey(entry);
      kept.set(key, errorText(entry));
      return key;
    },
    async recordGame(entry: { game: string; t: number }) {
      const key = gameKey(entry);
      kept.set(key, gameText(entry));
      return key;
    },
    async eraseGames(keys: string[]) {
      const mine = [...new Set<string>(keys.filter(isRecording))];
      for (const key of mine) kept.delete(key);
      return mine.length;
    },
    async readGame(key: string) {
      const v = kept.get(key);
      return v == null ? null : String(v);
    },
    async backupReplay(entry: {
      code: string;
      data: string;
      hash?: string | null;
      made: number;
      n: number;
      v: number;
    }) {
      const key = replayKey(entry);
      if (kept.has(key)) return "had";
      kept.set(key, replayText(entry));
      return "kept";
    },
  };
}
