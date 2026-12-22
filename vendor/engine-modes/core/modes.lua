-- Game modes (4.0.0): the registry. Kubb needs nothing from it: a match with no
-- `variant` never reaches a definition, and every Kubb snapshot, hash, document and
-- record stays what it was. A mode is a definition in its own folder, `modes/<id>/`,
-- outside core/ (the Playdate carries core/ only), listed once in `modes/list.lua`.
-- Removing a mode is deleting its folder and its line there. Shared code never asks
-- which mode is playing: it asks the definition for a hook (docs/MODES.md).
--
--   tw.modes.define(def)    registers a definition; returns it
--   tw.modes.get(id, game)  the definition, or nil; of a mode with several games, `game`'s (nil:
--                           its first), which is the mode's with that game's own over it
--   tw.modes.of(g)          the definition g plays (g.variant's id and game), or nil for Kubb
--   tw.modes.hook(g, name)  the definition's hook `name` for game g, or nil (Kubb: nil)
--   tw.modes.ids()          every registered id, sorted
--   tw.modes.offered()      { { id, name, rev, preview, play, seats, scenes, games? } } sorted by
--                           id: what a client may ask to play (the API's `modes`)
--
-- A definition (every hook optional; MODES.md "Definition"):
--   id        a short lower-case word, the `variant` value on the wire and in storage
--   name      what players see
--   preview   true while the mode is a preview: a rule or number change raises `rev`
--   rev       a whole number >= 1; a saved or shared game of another rev is refused
--   scenes    the mode's own scenes, the first the default: entries of core/scenes's shape
--             (`surface` and `set` default to the first of each). A scene belongs to one
--             mode: no other mode, and not Kubb, plays in it. None: Kubb's default ground
--   play      "turns" (the default) or "race": everyone at once, a lane each, made by the
--             definition's race = { new(o), restore(d, control, opts), rename?(o, names) }
--             (docs/notes/races.md; rename: a race that seats its players itself, by lane)
--   throwLevels  the throw levels a person may throw on, the first the one anyone else is held
--             to (absent: all)
--   games     a mode of several games: a list, the first the default, each { id, name } and any
--             of the fields and hooks below, used in place of the mode's. A match names one in
--             the option `game`, kept in the snapshot and in g.variant.game
--   togo      true: the match opens with the throw to go
--   seats     players a side (1)
--   batons    the most batons a turn may hold (6), for the snapshot's shape
--   words     a set of every fixed string the mode writes into the saved game (its state's
--             values, a `how`, a ruling m.text): session/namecheck allows these and no others
--   Game      a table of rules.Game methods the mode overrides (it inherits the rest)
--   options(o)            the mode's own match options from newMatch's `variantOptions`,
--                         checked and normalized (a plain table, kept in the snapshot), or
--                         error("...", 0) to refuse them
--   begin(g, opts)        fills g.variant (it holds { id, rev } already) before turn 1;
--                         called again when the throw to go makes the game again with the
--                         winner's side first (core/match.setFirst)
--   shape(g)              nil, or why a restored game is not one this mode writes
--   firstDecided(s, side) who throws first is decided (the throw to go, or the options' own
--                         when there is none), before the first throw; may open a choice
--   setup(m, setup)       adjusts the throw about to be made (core/match.setup). It may run
--                         more than once for one throw (a restore, an action), so it
--                         changes `setup` and nothing else
--   boxes(m)              the boxes the mode has standing on the pitch now (core/world.new's
--                         `special.boxes`), or nil: they hold up what leans on them while
--                         the pieces settle between throws. For the throw itself `setup`
--                         puts them in setup.special
--   resolved(m, res, o, setup)  after a throw is resolved (core/match.resolve: the physics
--                         result, the engine's outcome record, the throw's set-up); may set
--                         m.text and m.ruling
--   act(s, a)             the mode's own action { type = "variant", act = ... }: true, or
--                         false and why (then nothing may have changed)
--   cpu(s, rng)           an action the computer takes before its throw (or for a choice it
--                         owes), or nil to throw. It reads only what a snapshot holds and
--                         draws only from rng, so every client makes the same one
--   view(s)               what need().variant shows (id, rev and name are added)
--   over(s)               { winner, how, title, lines } in place of a game file
--   facts(s, side)        what a finished game says of a seat, a flat table for its chips and
--                         badges (the API's `modeFacts`), or nil before the end. For a game of
--                         turns `modeFacts` adds result, how, resigned and vsBot; a race's
--                         gives them itself
--
-- State is one plain table, g.variant = { id, rev, ... }: numbers, texts in `words`, booleans,
-- lists without holes and tables with text keys (core/save.plain). `g.variant.wait`, "A" or
-- "B", is the one field shared code reads: that side owes an action of the mode before
-- anything is thrown (need().kind is "variant"); the mode clears it.
import "core/tw"
import "core/rules"
import "core/scenes"

local modes = {}
local byId, ids = {}, {}
local games = {}   -- [mode id] = { [game id] = the definition that game plays by }

local function fail(msg) error("modes: " .. msg, 3) end

local HOOKS = { "options", "begin", "shape", "firstDecided", "setup", "boxes", "resolved", "act", "cpu", "view", "over", "facts" }

-- A definition's defaults, and its Game, which inherits `over`: a method it does not override
-- is that one's (a game's: its mode's; a mode's: Kubb's).
local function fill(def, what, over)
	def.seats = def.seats or 1
	def.batons = def.batons or 6
	def.words = def.words or {}
	def.togo = def.togo == true
	def.play = def.play or "turns"
	if def.play ~= "turns" and def.play ~= "race" then fail(what .. "'s play is turns or race") end
	for _, h in ipairs(HOOKS) do
		if def[h] ~= nil and type(def[h]) ~= "function" then fail(what .. "'s " .. h .. " is not a function") end
	end
	local G = rawget(def, "Game") or {}
	G.__index = G
	setmetatable(G, { __index = over })
	def.Game = G
end

function modes.define(def)
	if type(def) ~= "table" then fail("a definition is a table") end
	local id = def.id
	if type(id) ~= "string" or not id:match("^[a-z][a-z0-9]*$") or #id > 24 then
		fail("a mode's id is a short lower-case word")
	end
	if byId[id] and byId[id] ~= def then fail("mode " .. id .. " is defined twice") end
	if type(def.name) ~= "string" or def.name == "" then fail("mode " .. id .. " has no name") end
	if type(def.rev) ~= "number" or math.tointeger(def.rev) == nil or def.rev < 1 then
		fail("mode " .. id .. "'s rev is a whole number from 1")
	end
	def.preview = def.preview == true
	def.scenes = def.scenes or {}
	for _, e in ipairs(def.scenes) do tw.scenes.define(e, id) end
	fill(def, "mode " .. id, tw.rules.Game)
	games[id] = nil
	if def.games then
		if #def.games == 0 then fail("mode " .. id .. " lists no games") end
		games[id] = {}
		for _, e in ipairs(def.games) do
			if type(e.id) ~= "string" or not e.id:match("^[a-z][a-z0-9]*$") or #e.id > 24 or games[id][e.id] then
				fail("mode " .. id .. ": a game's id is a short lower-case word of its own")
			end
			if type(e.name) ~= "string" or e.name == "" then fail("game " .. e.id .. " has no name") end
			-- what the game says of itself, over the mode's; the id, name, rev and scenes stay the mode's
			local d = {}
			for k, v in pairs(e) do d[k] = v end
			d.id, d.name, d.rev, d.scenes, d.preview = nil, nil, nil, nil, nil
			d.game, d.gameName = e.id, e.name
			if e.words then
				d.words = {}
				for w, v in pairs(def.words) do d.words[w] = v end
				for w, v in pairs(e.words) do d.words[w] = v end
			end
			setmetatable(d, { __index = def })
			fill(d, "game " .. e.id, def.Game)
			games[id][e.id] = d
		end
	end
	if not byId[id] then
		ids[#ids + 1] = id
		table.sort(ids)
	end
	byId[id] = def
	return def
end

function modes.get(id, game)
	local def = byId[id]
	if not def then return nil end
	if def.games then return games[id][game == nil and def.games[1].id or game] end
	if game ~= nil then return nil end
	return def
end

-- Why a game of mode `id` at revision `rev` (and its game `game`) cannot be played here, or
-- nil when it can. The words are for a player.
function modes.refusal(id, rev, game)
	local def = type(id) == "string" and byId[id] or nil
	if not def then return "this game is a mode this version does not have" end
	if rev ~= nil and rev ~= def.rev then
		return "this game was started on another version of " .. def.name
			.. ", which is still changing: start a new one"
	end
	if not modes.get(id, game) then return "this is a game of " .. def.name .. " this version does not have" end
	return nil
end

function modes.of(g)
	local v = g and g.variant
	return v and modes.get(v.id, v.game) or nil
end

function modes.hook(g, name)
	local def = modes.of(g)
	return def and def[name] or nil
end

-- What a world built between throws needs of the mode (core/world.new's `special`): the boxes
-- it has standing on the pitch, or nil.
function modes.standing(m)
	local hook = modes.hook(m.game, "boxes")
	local boxes = hook and hook(m)
	return boxes and { boxes = boxes } or nil
end

function modes.ids()
	local out = {}
	for i, id in ipairs(ids) do out[i] = id end
	return out
end

function modes.offered()
	local out = {}
	for i, id in ipairs(ids) do
		local d = byId[id]
		local list = {}
		for j, e in ipairs(d.scenes) do
			list[j] = { id = e.id, name = e.name, surfaces = e.surfaces, surface = e.surface, sets = e.sets, set = e.set,
				dark = e.dark, ring = e.ring, mono = e.mono }
		end
		local own = nil
		if d.games then
			own = {}
			for j, e in ipairs(d.games) do
				local x = games[id][e.id]
				own[j] = { id = e.id, name = e.name, play = x.play, seats = x.seats }
			end
		end
		out[i] = { id = id, name = d.name, rev = d.rev, preview = d.preview, play = modes.get(id).play,
			seats = modes.get(id).seats, scenes = list, games = own }
	end
	return out
end

-- Tests only: forget a definition (a test-only mode registered for one file).
function modes._forget(id)
	if not byId[id] then return end
	for _, e in ipairs(byId[id].scenes) do tw.scenes.byId[e.id] = nil end
	byId[id], games[id] = nil, nil
	for i, x in ipairs(ids) do if x == id then table.remove(ids, i) break end end
end

tw.modes = modes
