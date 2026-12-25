// The line score and the box score, as elements. Both are real tables: a row a side, away
// first, a column an inning, then R (runs), K (kings) and LS (field kubbs left standing).
import { phrase, wordRows } from "../../game/translate.ts";
import { h } from "../../ui/dom.ts";
import { faceImg } from "../../ui/art.ts";
import { batting, homeOf, inningsOf } from "./words.ts";

// The game's innings, numbered: 1 to 6, or as many as were picked, to 9.
export const innings = (view: Record<string, any>) =>
  Array.from({ length: inningsOf(view) }, (_, i) => i + 1);

// The side that won on kings, tied on runs: its K is what decided the game.
export const onKings = (view: Record<string, any>) =>
  view.how === "kings"
    ? ((view.events ?? []).find((e: Record<string, any>) => e.kind === "final")
        ?.winner ??
      ((view.line?.A?.K ?? 0) > (view.line?.B?.K ?? 0) ? "A" : "B"))
    : null;

// A side's row: what each inning's cell shows, and which one is being played.
export function cells(view: Record<string, any>, side: string) {
  const line = view.line?.[side] ?? {};
  // nobody bats before the lag's winner has chosen
  const all = innings(view);
  if (view.phase === "lag" || view.phase === "choose")
    return all.map(() => ({ text: "", now: false }));
  const live = view.phase === "play" && batting(view) === side;
  const last = all.length;
  return all.map((n, i) => {
    const runs = line.innings?.[i];
    const now = live && n === view.inning;
    // home's last inning, not needed
    const skipped =
      view.phase === "over" &&
      n === last &&
      runs == null &&
      side === homeOf(view) &&
      view.inning === last &&
      view.how !== "resigned";
    return { text: runs ?? (now ? 0 : skipped ? "X" : ""), now };
  });
}

const TOTALS = wordRows(
  [
    ["R", "R", "Runs"],
    ["K", "K", "Kings"],
    ["LS", "LS", "Left standing"],
  ],
  [2],
);

export function lineTable(view: Record<string, any>, side: any) {
  const rows = [view.away, homeOf(view)];
  const decided = onKings(view);
  return h(
    // more columns, less room for the names (style.css)
    `table.bb-line${inningsOf(view) > 7 ? ".bb-many" : ""}`,
    { "aria-label": phrase("Line score") },
    h(
      "thead",
      h(
        "tr",
        h("th.bb-name", { scope: "col" }, h("span.bb-vh", phrase("Player"))),
        innings(view).map((n) => h("th", { scope: "col" }, n)),
        TOTALS.map(([k, text, title]) =>
          h("th.bb-total", { scope: "col", title, class: `bb-${k}` }, text),
        ),
      ),
    ),
    h(
      "tbody",
      rows.map((X) =>
        h(
          "tr",
          { "data-team": X },
          h(
            "th.bb-name",
            { scope: "row" },
            h("span", { title: side(X).name }, side(X).name),
          ),
          cells(view, X).map((c) =>
            h(
              "td",
              {
                class: `${c.now ? "bb-now" : ""}${c.text >= 10 ? " bb-ten" : ""}`,
              },
              c.text,
            ),
          ),
          TOTALS.map(([k]) =>
            h(
              "td.bb-total",
              {
                class: `bb-${k}${k === "K" && decided === X ? " bb-decides" : ""}`,
                title:
                  k === "K" && decided === X ? phrase("Won on kings") : null,
              },
              view.line?.[X]?.[k] ?? 0,
            ),
          ),
        ),
      ),
    ),
  );
}

const BOX = wordRows(
  [
    ["batons", "B"],
    ["hits", "H"],
    ["runs", "R"],
    ["kings", "K"],
    ["strikeouts", "SO"],
    ["left", "LS"],
  ],
  [2],
);

export function boxTable(view: Record<string, any>, side: any) {
  const decided = onKings(view);
  return h(
    "table.bb-box",
    { "aria-label": phrase("Box score") },
    h(
      "thead",
      h(
        "tr",
        h("th.bb-name", { scope: "col" }, phrase("Player")),
        BOX.map(([, k]) => h("th", { scope: "col" }, k)),
      ),
    ),
    h(
      "tbody",
      [view.away, homeOf(view)].map((X) => {
        const { name, face } = side(X);
        return h(
          "tr",
          h(
            "th.bb-name",
            { scope: "row" },
            h(
              "span.bb-who",
              h("span.bb-face", { "data-team": X }, faceImg(face ?? {}, 30)),
              h("span.bb-who-name", name),
            ),
          ),
          BOX.map(([k]) =>
            h(
              "td",
              {
                class: `bb-${k}${k === "kings" && decided === X ? " bb-decides" : ""}`,
                title:
                  k === "kings" && decided === X
                    ? phrase("Won on kings")
                    : null,
              },
              view.box?.[X]?.[k] ?? 0,
            ),
          ),
        );
      }),
    ),
  );
}

export const BOX_KEY =
  "B batons thrown · H batons that toppled wood · R runs · K kings · SO halves ended by three strikes · LS field kubbs left standing";

// n round lights, the first `on` lit.
export const lights = (n: number, on: number, kind: string) =>
  h(
    `span.bb-lights.bb-${kind}s`,
    { "aria-hidden": "true" },
    Array.from({ length: n }, (_, i) =>
      h("i", { class: i < on ? `on ${kind}` : "" }),
    ),
  );
