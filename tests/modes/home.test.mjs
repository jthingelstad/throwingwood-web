// The home's game modes (docs/MODES.md "Home", "Games"): nothing for an account with
// none; the carousel, the picker, a mode's card and its Games for one that has some.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDom, byTest, allByTest } from "../ui/fake-dom.mjs";

fakeDom();
document.addEventListener ??= () => {};
document.removeEventListener ??= () => {};
globalThis.location = { pathname: "/play/", search: "", hash: "" };
globalThis.history = { pushState() {}, replaceState() {}, back() {} };
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};

const { h } = await import("../../src/ui/dom.ts");
const { mountShell } = await import("../../src/ui/look/shell.tsx");
const { GamesScreen, KUBB_MODE, modeBeside } =
  await import("../../src/ui/look/modes.tsx");
const { mountScenery } = await import("../../src/ui/look/scenery.ts");
const { mount } = await import("../../src/ui/preact/bridge.ts");

const IN = { state: "in", name: "Ole", king: "day-king" };
const A = {
  id: "one",
  name: "Mode One",
  line: "Its line",
  art: "/one.svg",
  how: true,
  home: { place: "Its place", line: "9 innings", go: "GO", level: "beginner" },
};
const B = { id: "two", name: "Mode Two", home: {} };
const modes = [KUBB_MODE, A, B];
const click = (el) => el.dispatch("click", { button: 0 });

function home(options = {}) {
  const ui = h("div");
  document.body.append(ui);
  const shell = mountShell(ui, { pitchHref: (q) => `/p/x?${q}`, ...options });
  shell.set({ who: IN });
  return shell;
}
const tabIds = (shell) => shell.el.all("[data-tab]").map((e) => e.dataset.tab);

test("an account with no modes sees the home as it was", () => {
  const shell = home();
  assert.equal(byTest(shell.el, "modes"), null);
  assert.ok(byTest(shell.el, "look-hello"));
  assert.ok(tabIds(shell).includes("pitches"));
  assert.ok(!tabIds(shell).includes("games"));
});

test("arrows go round the modes; a mode has its card and the same tabs, Kubb its Backyard", () => {
  const picked = [];
  const shell = home({ onMode: (id, dir) => picked.push([id, dir]) });
  shell.set({ modes, mode: null });
  assert.equal(byTest(shell.el, "mode-now").dataset.mode, "kubb");
  assert.equal(byTest(shell.el, "look-hello"), null, "no speech bubble");
  assert.equal(byTest(shell.el, "mode-card"), null);

  click(byTest(shell.el, "modes-next"));
  assert.equal(byTest(shell.el, "mode-now").dataset.mode, "one");
  const card = byTest(shell.el, "mode-card");
  assert.match(card.textContent, /Its place/);
  assert.match(card.textContent, /9 innings\s· you vs /);
  assert.equal(
    byTest(shell.el, "mode-play").getAttribute("href"),
    "/p/x?solo=1&variant=one&play=1",
  );
  assert.ok(tabIds(shell).includes("pitches"), "Pitches is in every mode");
  shell.set({ toFinish: 2 });
  const tab = byTest(shell.el, "tab-pitches");
  assert.equal(tab.getAttribute("aria-label"), "Pitches: 2 to finish");
  void shell.show("games");
  assert.equal(tab.getAttribute("aria-current"), "page", "Games is under it");
  void shell.show("play");
  assert.ok(byTest(shell.el, "mode-how"));

  click(byTest(shell.el, "modes-prev"));
  click(byTest(shell.el, "modes-prev"));
  assert.equal(byTest(shell.el, "mode-now").dataset.mode, "two");
  assert.equal(byTest(shell.el, "mode-how"), null, "no rules, no button");
  assert.deepEqual(picked, [
    ["one", 1],
    [null, -1],
    ["two", -1],
  ]);
});

test("every mode's card says its own chip games left, and Preview only where it is", () => {
  const shell = home();
  shell.set({
    modes: [KUBB_MODE, A, { ...B, beta: true }],
    today: { paid: 5, of: 5 },
    modesToday: { one: { paid: 2, of: 5 }, two: { paid: 0, of: null } },
    mode: "one",
  });
  const said = (id) => {
    const card = byTest(shell.el, id);
    return byTest(card, "look-chipline")?.textContent.trim() ?? null;
  };
  const tag = () => byTest(shell.el, "mode-card").all(".lk-mode-tag");
  assert.equal(said("mode-card"), "3 more chip games today");
  assert.equal(said("look-backyard"), "No more chip games today");
  assert.equal(tag().length, 0, "a mode that is not in preview has no label");
  shell.set({ mode: "two" });
  assert.equal(said("mode-card"), null, "a mode with no limit says nothing");
  assert.equal(tag()[0].textContent, "Preview");
  shell.set({ who: { state: "out" }, mode: "one" });
  assert.equal(said("mode-card"), "Sign in to earn chips and badges");
});

test("a tap opens every mode, and picking one closes it", () => {
  const shell = home();
  shell.set({ modes, mode: null });
  click(byTest(shell.el, "mode-now"));
  const all = byTest(shell.el, "modes-all");
  const rows = all.all("[data-mode]");
  assert.deepEqual(
    rows.map((r) => r.dataset.mode),
    ["kubb", "one", "two"],
  );
  click(rows[1]);
  assert.equal(byTest(shell.el, "modes-all"), null);
  assert.equal(byTest(shell.el, "mode-now").dataset.mode, "one");
});

test("a locked mode is shown, says what opens it, and starts nothing", async () => {
  const drawn = () => new Promise((done) => setTimeout(done, 50));
  const LINE = "Finish a game of Kubb to open this mode.";
  const shell = home();
  shell.set({ modes: [KUBB_MODE, { ...A, locked: true }], mode: null });
  click(byTest(shell.el, "mode-now"));
  const tile = byTest(shell.el, "modes-all").all("[data-mode]")[1];
  assert.equal(tile.getAttribute("aria-disabled"), "true");
  assert.ok(tile.textContent.includes(LINE));
  click(tile);
  await drawn();
  const all = byTest(shell.el, "modes-all");
  assert.ok(all, "the picker stays");
  assert.equal(byTest(all, "locked-said").textContent, LINE);
  click(byTest(shell.el, "modes-close"));
  assert.equal(byTest(shell.el, "mode-now").dataset.mode, "kubb");

  // the arrows show it: a card with no link and no games, and Pitches where it was
  click(byTest(shell.el, "modes-next"));
  const now = byTest(shell.el, "mode-now");
  assert.equal(now.dataset.mode, "one");
  assert.ok(now.getAttribute("aria-label").includes(LINE));
  const card = byTest(shell.el, "mode-locked");
  assert.equal(byTest(card, "mode-locked-line").textContent, LINE);
  assert.equal(card.all("a").length, 0);
  for (const id of ["mode-card", "mode-play", "mode-friend", "mode-level"])
    assert.equal(byTest(shell.el, id), null, id);
  assert.ok(tabIds(shell).includes("pitches"));
  assert.ok(!tabIds(shell).includes("games"));
  assert.equal(card.all("button").length, 0);

  // and it opens where it stands
  shell.set({ modes: [KUBB_MODE, A], mode: "one" });
  assert.equal(byTest(shell.el, "mode-locked"), null);
  assert.ok(byTest(shell.el, "mode-play").getAttribute("href"));
});

test("the computer's level in a mode is picked on its card", () => {
  const levels = [];
  const shell = home({ onModeLevel: (id, level) => levels.push([id, level]) });
  shell.set({ modes, mode: "one", modeLevel: "beginner" });
  click(byTest(shell.el, "mode-level"));
  const card = byTest(shell.el, "mode-levels");
  click(card.all("[data-level]").find((b) => b.dataset.level === "club"));
  assert.deepEqual(levels, [["one", "club"]]);
  assert.equal(byTest(shell.el, "mode-levels"), null);
});

test("modeBeside goes round the end both ways", () => {
  assert.equal(modeBeside(modes, null, -1).id, "two");
  assert.equal(modeBeside(modes, "two", 1).id, null);
});

test("Games: the ones to finish, then the finished; or a way to start one", () => {
  const host = h("div");
  const games = [
    { key: "a", open: true, href: "/a", name: "You vs Bot", line: "Now" },
    { key: "b", open: false, href: null, name: "You vs Bot", line: "Done" },
  ];
  const close = mount(GamesScreen, { mode: A, games, playHref: "/play" }, host);
  const rows = allByTest(host, "mode-game");
  assert.deepEqual(
    rows.map((r) => r.getAttribute("href")),
    ["/a", null],
  );
  assert.match(host.textContent, /To finish.*Finished/);
  close();
  mount(GamesScreen, { mode: A, games: [], playHref: "/play" }, host);
  assert.match(host.textContent, /No games of Mode One yet/);
});

test("the picked mode's picture is behind the home; the last one picked is the one shown", async () => {
  const at = (id) => ({ src: `/${id}.svg`, base: "#123456" });
  const own = [KUBB_MODE, { ...A, home: { ...A.home, scenery: at("one") } }, B];
  const shell = home();
  const behind = byTest(shell.el, "look-scenery");
  const settled = () => new Promise((r) => setTimeout(r));
  const shown = () => behind.all("img").map((i) => i.src);
  shell.set({ who: IN });
  await settled();
  assert.deepEqual(shown(), [], "none with no modes");

  shell.set({ modes: own, mode: null });
  await settled();
  assert.deepEqual(shown(), [KUBB_MODE.home.scenery.src]);
  for (let i = 0; i < 4; i++) click(byTest(shell.el, "modes-next"));
  await settled();
  assert.deepEqual(shown(), ["/one.svg"]);

  // a mode with none has the Park, and so has an account whose modes went
  click(byTest(shell.el, "modes-next"));
  await settled();
  assert.deepEqual(shown(), []);
  shell.set({ modes: own, mode: null });
  await settled();
  assert.equal(shown().length, 1);
  shell.set({ modes: [], mode: null });
  await settled();
  assert.deepEqual(shown(), []);
});

test("a picture that does not load leaves the one before it", async () => {
  const make = document.createElement;
  const el = h("div");
  const scenery = mountScenery(el, {
    document: {
      createElement(tag) {
        const e = make.call(document, tag);
        if (tag === "img")
          e.decode = async () => {
            if (e.src === "/gone.svg") throw new Error("no");
          };
        return e;
      },
    },
  });
  const good = { src: "/good.svg", base: "#123456" };
  await scenery.show(good);
  await scenery.show({ src: "/gone.svg", base: "#123456" });
  assert.deepEqual(
    el.all("img").map((i) => i.src),
    ["/good.svg"],
  );
  await scenery.show(good);
  assert.equal(el.all("img").length, 1);
});

test("a mode's name in a list is its module's own", async () => {
  const { loadMode, modeIds, modeName } =
    await import("../../src/modes/index.ts");
  for (const id of modeIds())
    assert.equal(modeName(id), (await loadMode(id)).name);
  assert.equal(modeName("chess"), null);
});
