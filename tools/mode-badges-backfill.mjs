// The game modes' badges for the games checked before there were any (backend/api/API.md
// "Mode badges"). Their facts have been kept since December 21, 2026, so this counts every
// account that has a mode again from what is there. Two things, for each account:
//
//   1. a race won on a pitch against another player takes its `margin`, from the two
//      players' own kept times (a check since then writes it itself)
//   2. its mode badges are counted and kept, as after any checked game
//
// Only the badges marked `live` in src/badges/mode-badges.json are looked at. (Opening the
// Badges tab counts an account the same way: this is for who has not opened it, for the
// margins, and to see beforehand what the games so far bring.)
//
// It pays nothing and touches no balance, no badge of Kubb's and no game's result.
//
//   node tools/mode-badges-backfill.mjs            a dry run: reads the accounts table,
//                                                  writes nothing, and says what would change
//   node tools/mode-badges-backfill.mjs --write    writes it
//
// Counts are worked out, never added to, so running it again changes nothing. Players are
// numbered in what it prints, never named. Run as the cloud-engineer identity. A dry run only
// reads, so it can be run before the api with the badges is live; --write is for after.
//
// The pure part (backfillModeBadges) is tested in tests/api/mode-badges.test.mjs.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  MODE_BADGES,
  createModeBadges,
  gameOfRow,
  liveBadges,
} from "../backend/api/mode-badges.mjs";
import { withMargin } from "../backend/api/mode-games.mjs";
import { listModes } from "../backend/api/modes-flag.mjs";

// The races of an account that lack their margin, by row key: their facts with it.
async function margins(store, id) {
  const out = {};
  for (const row of await store.query(`acct#${id}`, "mode-game#")) {
    const game = gameOfRow(row);
    if (!game?.people.length || row.home || game.facts.margin !== undefined)
      continue;
    const rivals = await Promise.all(
      game.people.map((other) => store.get(`acct#${other}`, row.sk)),
    );
    const facts = withMargin(
      game.facts,
      rivals.map((r) => r?.facts),
    );
    if (facts !== game.facts) out[row.sk] = facts;
  }
  return out;
}

// Answers { players, margins, changes, failed }: `changes` how many badge rows were
// written, or on a dry run would be.
export async function backfillModeBadges({
  store,
  now = Date.now,
  write = false,
  log = () => {},
  rules = liveBadges(MODE_BADGES),
}) {
  const badges = createModeBadges({ store, now, rules });
  // (a race's margin is looked for only once a badge players have asks for it)
  const wantsMargin = rules.badges.some((b) => b.count.where?.margin);
  const counts = { players: 0, margins: 0, changes: 0, failed: 0 };
  for (const { id } of await listModes(store)) {
    const who = `player ${++counts.players}`;
    try {
      const facts = wantsMargin ? await margins(store, id) : {};
      for (const [sk, f] of Object.entries(facts)) {
        if (write)
          await store.edit(
            `acct#${id}`,
            sk,
            { set: { facts: f } },
            { equals: { checked: true } },
          );
        counts.margins++;
        log(`${who}: a race won by ${f.margin} ms`);
      }
      const { changes } = await badges.settle(id, { write, facts });
      for (const { id: badge, count, level } of changes) {
        counts.changes++;
        const was = (x) => x ?? "none";
        log(
          `${who}: ${badge}, count ${was(count[0])} to ${was(count[1])}, level ${was(level[0])} to ${was(level[1])}`,
        );
      }
    } catch (error) {
      counts.failed++;
      log(`${who}: ${error.message}`);
    }
  }
  return counts;
}

async function main(argv) {
  const write = argv.includes("--write");
  const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  const { STSClient, GetCallerIdentityCommand } =
    await import("@aws-sdk/client-sts");
  const { dynamoAccountsStore } =
    await import("../backend/api/accounts-store.mjs");
  const config = JSON.parse(await fs.readFile("infra/deployment.json", "utf8"));
  const settings = { region: config.region, maxAttempts: 5 };
  const identity = await new STSClient(settings).send(
    new GetCallerIdentityCommand({}),
  );
  if (identity.Account !== config.account)
    throw new Error(`Unexpected AWS account ${identity.Account}`);
  const store = dynamoAccountsStore({
    client: DynamoDBDocumentClient.from(new DynamoDBClient(settings)),
    table: "throwing-wood-accounts",
  });
  const n = await backfillModeBadges({
    store,
    write,
    log: (line) => console.log(line),
  });
  console.log(write ? "Written:" : "Dry run (nothing written):");
  console.log(
    `  ${n.players} players, ${n.margins} race margins, ${n.changes} badge counts, ${n.failed} failed`,
  );
  if (n.failed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
