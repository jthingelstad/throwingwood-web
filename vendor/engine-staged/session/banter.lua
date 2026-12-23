-- The bots' emotes (3.2.1; docs/SESSION.md "Banter"): when a computer player plays a
-- match with a person in it, it reacts to the moments that mean something with an emote
-- from the catalog, the way a person across the pitch would. One decision for every
-- client: the web, the Apple apps and Kotlin each call it after an action has been
-- applied, and after the person sends an emote, and play what it returns at the bot's
-- place. Pure: no os.*, io.* or math.random. The draws are a hash of the match seed and
-- where the match stands, never the throw's stream, so the golden hashes cannot move and
-- every client of a shared pitch draws the same.
--
--   local mem = banter.new()
--   banter.after(mem, m, seed)          -> a reaction or nil, after an action
--   banter.answer(mem, m, seed, id, now, side?) -> a reaction or nil, to a person's emote `id`
--                                                  (`now` in ms, `side` the sender's side)
--   reaction = { side, player (the bot's id), name, level, id (the emote), delay (ms),
--                moment (what it reacts to: banter.MOMENTS), withPerson (the bot's side
--                has a person on it: a teammate's place on a device that plays that side) }
--
-- What makes it smart, not noisy:
--   * a moment with meaning only: a king (won or toppled early), a missed king shot, two or
--     more field kubbs in one baton, a base kubb with two or fewer left, a penalty kubb, a
--     comeback, the opening,
--     a miss only when it hands the other side the field line
--   * a personality a level: beginner is friendly and chatty, club sporty with some
--     cheek, pro cool and sparing; none of them ever taunts a person who is well behind
--   * the bot that threw reacts to its own throw; to a person's throw the bot across the
--     pitch reacts (a bot teammate cheers when no bot is across)
--   * one small reaction a side a turn and a gap of two actions between them; the big
--     moments (a king, a triple, a comeback) always may
--   * an answer to a person's emote at most every 6 seconds a bot side, never to the same
--     emote twice running
import "core/tw"
import "core/match"
import "core/notation"
import "session/fnv"

local cmatch, notation, fnv = tw.match, tw.notation, tw.web.fnv

local banter = {}

banter.tune = {
	-- ms after the action settles before the emote shows (a draw between these)
	delayMin = 500, delayMax = 1100,
	-- ms an answer to a person's emote waits
	answerMin = 700, answerMax = 1400,
	answerGapMs = 6000,     -- one answer a bot side per this
	smallGap = 2,           -- actions between two small reactions of a side
	smallPerTurn = 1,       -- small reactions a side a turn
	comeback = 3,           -- base kubbs behind, then level or ahead
	wellBehind = 2,
	baseNear = 2,           -- base kubbs left in the half, or fewer, before a base kubb counts         -- base kubbs a person trails by before a miss is left alone
}

-- The moments, each with its table a level: p the chance, ids the emotes it picks
-- among. `self` is the bot's own throw, `opp` a person's throw seen from across the
-- pitch, `mate` a person's throw seen by a bot on their team. big: may break the caps.
local L = function(p, ids) return { p = p, ids = ids } end
banter.MOMENTS = {
	hello = { big = true,
		self = { beginner = L(0.8, { "pitch-wave", "ready" }), club = L(0.6, { "pitch-wave", "ready", "big-stretch" }),
			pro = L(0.4, { "ready", "tea-time" }) } },
	king = { big = true,
		self = { beginner = L(0.95, { "crown-tip", "cheese-grin", "heartwood" }), club = L(0.95, { "happy-dance", "crown-tip", "mic-drop" }),
			pro = L(0.9, { "mic-drop", "king-of-the-woods", "crown-tip" }) },
		opp = { beginner = L(0.95, { "crown-tip", "heartwood", "crying-baton" }), club = L(0.9, { "crown-tip", "heartbreak", "rally-clap" }),
			pro = L(0.85, { "crown-tip", "chefs-kiss" }) },
		mate = { beginner = L(0.9, { "happy-dance", "heartwood" }), club = L(0.9, { "happy-dance", "crowd-goes-wild" }),
			pro = L(0.8, { "crowd-goes-wild", "chefs-kiss" }) } },
	early = { big = true,
		self = { beginner = L(0.9, { "my-bad", "crying-baton", "head-in-sand" }), club = L(0.8, { "my-bad", "head-in-sand", "heartbreak" }),
			pro = L(0.7, { "soul-left", "pixel-meltdown" }) },
		opp = { beginner = L(0.8, { "kubb-gasp", "cant-watch" }), club = L(0.7, { "kubb-gasp", "double-take" }),
			pro = L(0.5, { "double-take", "tea-time" }) },
		mate = { beginner = L(0.7, { "group-hug", "cant-watch" }), club = L(0.6, { "group-hug", "cant-watch" }),
			pro = L(0.5, { "group-hug" }) } },
	kingMiss = {
		self = { beginner = L(0.6, { "close-one", "kubb-gasp" }), club = L(0.5, { "close-one", "blame-the-wind" }),
			pro = L(0.4, { "thinking-kubb", "cold-snap" }) },
		opp = { beginner = L(0.6, { "phew", "close-one" }), club = L(0.6, { "phew", "missed-me" }),
			pro = L(0.5, { "phew", "missed-me" }) },
		mate = { beginner = L(0.5, { "youve-got-this", "close-one" }), club = L(0.4, { "no-pressure", "close-one" }),
			pro = L(0.3, { "no-pressure" }) } },
	triple = { big = true,
		self = { beginner = L(0.8, { "cheese-grin", "on-fire" }), club = L(0.7, { "on-fire", "wood-chipper" }),
			pro = L(0.6, { "wood-chipper", "chefs-kiss", "nailed-it" }) },
		opp = { beginner = L(0.8, { "kubb-gasp", "double-take" }), club = L(0.7, { "double-take", "popcorn-kubb", "kubb-gasp" }),
			pro = L(0.6, { "rally-clap", "chefs-kiss" }) },
		mate = { beginner = L(0.8, { "happy-dance", "on-fire" }), club = L(0.7, { "on-fire", "rally-clap" }),
			pro = L(0.6, { "chefs-kiss", "on-fire" }) } },
	double = {
		self = { beginner = L(0.5, { "cheese-grin", "two-for-one" }), club = L(0.4, { "two-for-one", "wood-on-wood" }),
			pro = L(0.25, { "two-for-one", "chefs-kiss" }) },
		opp = { beginner = L(0.45, { "kubb-gasp", "close-one" }), club = L(0.35, { "double-take", "side-eye-king" }),
			pro = L(0.2, { "side-eye-king", "rally-clap" }) },
		mate = { beginner = L(0.5, { "two-for-one", "youve-got-this" }), club = L(0.4, { "two-for-one", "rally-clap" }),
			pro = L(0.25, { "two-for-one" }) } },
	base = {
		self = { beginner = L(0.3, { "cheese-grin", "laughing-kubb" }), club = L(0.25, { "timber", "dead-stop" }),
			pro = L(0.15, { "timber", "nailed-it" }) },
		opp = { beginner = L(0.3, { "kubb-gasp", "heartbreak" }), club = L(0.25, { "steaming-kubb", "side-eye-king" }),
			pro = L(0.15, { "side-eye-king", "thinking-kubb" }) },
		mate = { beginner = L(0.3, { "youve-got-this", "timber" }), club = L(0.25, { "timber" }),
			pro = L(0.15, { "timber" }) } },
	-- a miss on the turn's last baton with field kubbs still standing: the other side gets the line
	miss = {
		self = { beginner = L(0.35, { "my-bad", "blame-the-wind", "splinter" }), club = L(0.25, { "blame-the-wind", "bad-bounce", "hang-on" }),
			pro = L(0.12, { "thundercloud", "thinking-kubb", "cold-snap" }) },
		opp = { beginner = L(0.2, { "missed-me", "phew" }), club = L(0.2, { "missed-me", "laughing-kubb" }),
			pro = L(0.12, { "tiny-violin", "tea-time" }) },
		mate = { beginner = L(0.25, { "youve-got-this", "no-pressure" }), club = L(0.2, { "no-pressure" }),
			pro = L(0.1, { "no-pressure" }) } },
	-- a person well behind who misses: never taunted, only encouraged (pro stays quiet)
	missBehind = {
		opp = { beginner = L(0.25, { "youve-got-this" }), club = L(0.15, { "youve-got-this", "no-pressure" }) },
		mate = { beginner = L(0.3, { "youve-got-this" }), club = L(0.2, { "youve-got-this" }) } },
	penalty = {
		self = { beginner = L(0.5, { "my-bad", "head-in-sand" }), club = L(0.4, { "my-bad", "wrong-end" }),
			pro = L(0.3, { "under-review", "my-bad" }) },
		opp = { beginner = L(0.4, { "kubb-gasp", "close-one" }), club = L(0.4, { "red-card", "out-twice" }),
			pro = L(0.3, { "red-card", "under-review" }) },
		mate = { beginner = L(0.3, { "no-pressure" }), club = L(0.3, { "no-pressure" }), pro = L(0.2, { "no-pressure" }) } },
	comeback = { big = true,
		self = { beginner = L(0.7, { "still-standing", "phew" }), club = L(0.7, { "run-it-back", "still-standing" }),
			pro = L(0.6, { "still-standing", "run-it-back" }) },
		opp = { beginner = L(0.6, { "kubb-gasp", "hang-on" }), club = L(0.6, { "steaming-kubb", "hang-on" }),
			pro = L(0.5, { "steaming-kubb", "thinking-kubb" }) },
		mate = { beginner = L(0.7, { "crowd-goes-wild", "youve-got-this" }), club = L(0.7, { "run-it-back", "rally-clap" }),
			pro = L(0.6, { "run-it-back" }) } },
}

-- Answers to a person's emote, by the emote: the same back for a greeting, a grin for a
-- tease, comfort for a sorrow. A level's chance to answer at all is banter.ANSWER_P.
local same = function(id) return { beginner = { id }, club = { id }, pro = { id } } end
local tease = { beginner = { "cheese-grin", "laughing-kubb" }, club = { "side-eye-king", "steaming-kubb" }, pro = { "tea-time", "side-eye-king" } }
local sorry = { beginner = { "heartwood", "youve-got-this" }, club = { "no-pressure", "youve-got-this" }, pro = { "no-pressure", "thinking-kubb" } }
local cheer = { beginner = { "heartwood", "cheese-grin" }, club = { "crown-tip", "rally-clap" }, pro = { "crown-tip" } }
banter.ANSWERS = {
	["pitch-wave"] = same("pitch-wave"), ["ready"] = same("ready"), ["heartwood"] = same("heartwood"),
	["crown-tip"] = same("crown-tip"), ["group-hug"] = same("group-hug"), ["truce"] = same("truce"),
	["laughing-kubb"] = tease, ["cheese-grin"] = tease, ["missed-me"] = tease, ["tiny-violin"] = tease,
	["side-eye-king"] = tease, ["mic-drop"] = tease, ["king-of-the-woods"] = tease, ["happy-dance"] = tease,
	["crying-baton"] = sorry, ["heartbreak"] = sorry, ["my-bad"] = sorry, ["cant-watch"] = sorry,
	["head-in-sand"] = sorry, ["soul-left"] = sorry, ["pixel-meltdown"] = sorry, ["thundercloud"] = sorry,
	["youve-got-this"] = cheer, ["rally-clap"] = cheer, ["chefs-kiss"] = cheer, ["no-pressure"] = cheer,
	["_"] = { beginner = { "cheese-grin", "heartwood" }, club = { "pitch-wave" }, pro = { "tea-time" } },
}
banter.ANSWER_P = { beginner = 0.7, club = 0.5, pro = 0.35 }

-- Every emote banter may send, for a client to check against its catalog.
function banter.ids()
	local set, out = {}, {}
	local function add(id) if id ~= "_" and not set[id] then set[id] = true; out[#out + 1] = id end end
	for _, mo in pairs(banter.MOMENTS) do
		for _, role in pairs { mo.self or {}, mo.opp or {}, mo.mate or {} } do
			for _, t in pairs(role) do for _, id in ipairs(t.ids) do add(id) end end
		end
	end
	for _, by in pairs(banter.ANSWERS) do for _, ids in pairs(by) do for _, id in ipairs(ids) do add(id) end end end
	table.sort(out)
	return out
end

local LEVELS = { beginner = true, club = true, pro = true }
local function other(side) return side == "A" and "B" or "A" end

-- A draw in [0, 1) from the match seed and where it stands, for `purpose`.
-- (FNV-1a, then murmur3's finish, so keys that differ by a character land far apart)
local function draw(seed, key, purpose)
	local h = tonumber(fnv(tostring(seed or 0) .. ":" .. key .. ":" .. purpose), 16)
	h = ((h ~ (h >> 16)) * 0x85ebca6b) & 0xffffffff
	h = ((h ~ (h >> 13)) * 0xc2b2ae35) & 0xffffffff
	h = h ~ (h >> 16)
	return h / 4294967296
end

-- The bots of `side`: { id, name, level } in seat order.
local function botsOf(m, side)
	local out = {}
	local g = m.game
	for _, p in ipairs(g.teams[side].players) do
		if cmatch.isComputer(m, side, p.id) then
			local e = cmatch.member(m, side, p.id)
			local level = (e and e.level) or cmatch.sideLevel(m, side) or "club"
			if not LEVELS[level] then level = "club" end
			out[#out + 1] = { id = p.id, name = p.name, level = level }
		end
	end
	return out
end

local function hasPerson(m)
	return cmatch.hasPerson(m, "A") or cmatch.hasPerson(m, "B")
end

-- Where the match stands: what banter compares between two calls.
local function state(g)
	local t = g.sheet.current
	local batons, ink = 0, {}
	if t then
		batons = #t.batons
		for pid, k in pairs(t.inkast) do ink[pid] = k.P or 0 end
	end
	return {
		phase = g.phase, turn = g.turn, attacker = g.attacker, how = g.how, winner = g.winner,
		base = { A = #g:baseKubbs("A"), B = #g:baseKubbs("B") },
		field = { A = #g:fieldKubbs("A"), B = #g:fieldKubbs("B") },
		batons = batons, tosses = g.tossSeq or 0, ink = ink,
		key = (g.turn or 0) .. "." .. batons .. "." .. (g.tossSeq or 0) .. "." .. tostring(g.phase),
	}
end

function banter.new()
	return { last = nil, behind = { A = 0, B = 0 }, small = {}, answered = {}, said = false, actions = 0 }
end

-- Where the match stands as its session is made (new, restore, rebuild): the baseline the
-- first `after` compares with, so an action applied before any call (a run of the
-- computer's throws, the first throw) still counts. A match not yet begun may greet.
function banter.seed(mem, m)
	if not (m and m.game) then return end
	local now = state(m.game)
	mem.last = now
	mem.fresh = now.turn == 1 and now.tosses == 0 and now.batons == 0 and now.phase ~= "over"
	for _, side in ipairs { "A", "B" } do
		local behind = now.base[other(side)] - now.base[side]
		if behind > mem.behind[side] then mem.behind[side] = behind end
	end
end

-- Which side a player id is on.
local function sideOf(g, pid)
	for _, side in ipairs { "A", "B" } do
		for _, p in ipairs(g.teams[side].players) do if p.id == pid then return side end end
	end
	return nil
end

-- The moments between two states: a list of { kind, side (the actor's), player }.
local function moments(g, was, now, mem)
	local out = {}
	if was.key == now.key and was.phase == now.phase then return out end
	-- every baton thrown since, in order (several when a client asks after a run of the
	-- computer's throws); "X", "G" and "W" are batons nobody threw (left at the end, a
	-- resign, a game called)
	local thrown = {}
	for n = was.turn, now.turn do
		local t = g.sheet.turns[n]
		if t then
			local from = (n == was.turn) and was.batons + 1 or 1
			for i = from, #t.batons do
				local b = t.batons[i]
				if b.player and b.token ~= "X" and b.token ~= "G" and b.token ~= "W" then
					thrown[#thrown + 1] = { b = b, turn = t, last = i == #t.batons and (n < now.turn or now.phase == "over") }
				end
			end
		end
	end
	for _, e in ipairs(thrown) do
		local b, t = e.b, e.turn
		local side = sideOf(g, b.player) or t.side
		local tok = b.token
		local f, bb = notation.batonParts(tok)
		local kind
		if tok == "K" then kind = "king"
		elseif tok:sub(-1) == "E" then kind = "early"
		elseif tok == "=" then kind = "kingMiss"
		elseif f >= 3 then kind = "triple"
		elseif f == 2 then kind = "double"
		elseif bb > 0 and now.base[other(side)] <= banter.tune.baseNear then
			-- a base kubb when the king is coming into reach, not every early one
			kind = "base"
		elseif tok == "-" and e.last and now.phase ~= "over" and now.field[other(side)] > 0 then
			-- the turn's last baton missed with field kubbs left: the other side gets the line
			kind = "miss"
		end
		if kind then out[#out + 1] = { kind = kind, side = side, player = b.player } end
	end
	-- the king toppled by a thrown kubb (the inkast's E): the tosser's side loses
	if now.phase == "over" and was.phase ~= "over" and g.how == "king toppled by a thrown kubb" and g.lastTosser then
		out[#out + 1] = { kind = "early", side = sideOf(g, g.lastTosser) or was.attacker, player = g.lastTosser }
	end
	-- a penalty kubb in the inkast
	if now.turn == was.turn then
		for pid, p in pairs(now.ink) do
			if p > (was.ink[pid] or 0) then
				out[#out + 1] = { kind = "penalty", side = sideOf(g, pid) or now.attacker, player = pid }
			end
		end
	end
	-- a comeback: a side that trailed by banter.tune.comeback base kubbs, level or ahead now
	for _, side in ipairs { "A", "B" } do
		local behind = now.base[other(side)] - now.base[side]
		if behind <= 0 and mem.behind[side] >= banter.tune.comeback and now.phase ~= "over" then
			out[#out + 1] = { kind = "comeback", side = side }
			mem.behind[side] = 0
		end
	end
	return out
end

-- The reaction to one moment, or nil.
local function react(mem, m, seed, mo, now)
	local def = banter.MOMENTS[mo.kind]
	local g = m.game
	local candidates = {}
	if mo.kind == "hello" then
		-- the first bot across from a person greets
		for _, side in ipairs { "B", "A" } do
			if cmatch.hasPerson(m, other(side)) then
				local bots = botsOf(m, side)
				if bots[1] then candidates[1] = { bot = bots[1], side = side, role = "self" }; break end
			end
		end
	else
		local actorBot = mo.player and cmatch.isComputer(m, mo.side, mo.player)
		if actorBot or (not mo.player and #botsOf(m, mo.side) > 0 and not cmatch.hasPerson(m, mo.side)) then
			-- a bot's own moment: only when a person is there to see it
			if not hasPerson(m) then return nil end
			local bot
			for _, x in ipairs(botsOf(m, mo.side)) do if x.id == mo.player then bot = x end end
			bot = bot or botsOf(m, mo.side)[1]
			if bot then candidates[1] = { bot = bot, side = mo.side, role = "self" } end
		else
			-- a person's moment: the bot across the pitch, else a bot teammate
			local across, mates = botsOf(m, other(mo.side)), botsOf(m, mo.side)
			local kind = mo.kind
			if kind == "miss" and now.base[other(mo.side)] - now.base[mo.side] >= banter.tune.wellBehind then
				kind = "missBehind"
				def = banter.MOMENTS.missBehind
			end
			if #across > 0 then
				local i = 1 + math.floor(draw(seed, now.key, "who." .. kind) * #across)
				candidates[1] = { bot = across[i], side = other(mo.side), role = "opp" }
			elseif #mates > 0 then
				local i = 1 + math.floor(draw(seed, now.key, "who." .. kind) * #mates)
				candidates[1] = { bot = mates[i], side = mo.side, role = "mate" }
			end
		end
	end
	local c = candidates[1]
	if not c then return nil end
	local tbl = def[c.role] and def[c.role][c.bot.level]
	if not tbl then return nil end
	-- the caps: one small reaction a side a turn, two actions apart
	local sm = mem.small[c.side]
	if not def.big and sm then
		if sm.turn == now.turn and sm.n >= banter.tune.smallPerTurn then return nil end
		if mem.actions - sm.at < banter.tune.smallGap then return nil end
	end
	if draw(seed, now.key, "p." .. mo.kind .. "." .. c.side) >= tbl.p then return nil end
	local id = tbl.ids[1 + math.floor(draw(seed, now.key, "id." .. mo.kind) * #tbl.ids)]
	if not def.big then
		if not sm or sm.turn ~= now.turn then sm = { turn = now.turn, n = 0, at = 0 }; mem.small[c.side] = sm end
		sm.n, sm.at = sm.n + 1, mem.actions
	end
	local tn = banter.tune
	return { side = c.side, player = c.bot.id, name = c.bot.name, level = c.bot.level, id = id,
		moment = mo.kind, withPerson = cmatch.hasPerson(m, c.side),
		delay = tn.delayMin + math.floor(draw(seed, now.key, "delay") * (tn.delayMax - tn.delayMin)) }
end

-- After an action (or any time: nothing new, nothing back). The first call of a match
-- may greet. Returns one reaction (the biggest moment's) or nil.
function banter.after(mem, m, seed)
	if not (m and m.game) then return nil end
	local g = m.game
	local now = state(g)
	local was = mem.last
	local greet = (was == nil and now.turn == 1 and now.tosses == 0 and now.batons == 0 and now.phase ~= "over")
		or (mem.fresh and not mem.said)
	if not greet and was and was.key == now.key and was.phase == now.phase then return nil end
	mem.last = now
	if was and was.key ~= now.key then mem.actions = mem.actions + 1 end
	-- how far behind each side has fallen (for a comeback): a side is behind by the base
	-- kubbs it has lost more than the other
	for _, side in ipairs { "A", "B" } do
		local behind = now.base[other(side)] - now.base[side]
		if behind > mem.behind[side] then mem.behind[side] = behind end
	end
	if not hasPerson(m) then return nil end
	local list = {}
	if was then list = moments(g, was, now, mem) end
	if greet and not mem.said then list[#list + 1] = { kind = "hello" } end
	mem.said = true
	-- the big moments first, then the order they came in
	table.sort(list, function(a, b)
		local ab, bb = banter.MOMENTS[a.kind].big and 1 or 0, banter.MOMENTS[b.kind].big and 1 or 0
		return ab > bb
	end)
	for _, mo in ipairs(list) do
		local r = react(mem, m, seed, mo, now)
		if r then return r end
	end
	return nil
end

-- An answer to the person's emote `id` sent at `nowMs` from `side` (nil: any side with a
-- person). The bot across answers, else a bot teammate; at most every answerGapMs a bot
-- side and never to the same emote twice running.
function banter.answer(mem, m, seed, id, nowMs, side)
	if not (m and m.game) or type(id) ~= "string" then return nil end
	if m.game.phase == "over" and m.game.how == "resigned" then return nil end
	if not hasPerson(m) then return nil end
	local from = side
	if from ~= "A" and from ~= "B" then
		from = cmatch.hasPerson(m, "A") and "A" or "B"
	end
	local bots = botsOf(m, other(from))
	if #bots == 0 then bots = botsOf(m, from) end
	if #bots == 0 then return nil end
	local n = (mem.answers or 0) + 1
	mem.answers = n
	local key = (mem.last and mem.last.key or "0") .. "#" .. n
	local bot = bots[1 + math.floor(draw(seed, key, "who") * #bots)]
	local a = mem.answered[bot.id] or {}
	mem.answered[bot.id] = a
	nowMs = tonumber(nowMs) or 0
	if a.at and nowMs - a.at < banter.tune.answerGapMs then return nil end
	if a.to == id then return nil end
	if draw(seed, key, "p") >= (banter.ANSWER_P[bot.level] or 0) then return nil end
	local by = banter.ANSWERS[id] or banter.ANSWERS["_"]
	local ids = by[bot.level] or by.club
	local pick = ids[1 + math.floor(draw(seed, key, "id") * #ids)]
	a.at, a.to = nowMs, id
	local tn = banter.tune
	local sideOfBot = sideOf(m.game, bot.id)
	return { side = sideOfBot, player = bot.id, name = bot.name, level = bot.level, id = pick, moment = "answer",
		withPerson = cmatch.hasPerson(m, sideOfBot),
		delay = tn.answerMin + math.floor(draw(seed, key, "delay") * (tn.answerMax - tn.answerMin)) }
end

banter.moments, banter.state = moments, state   -- (for the tests)

tw.web = tw.web or {}
tw.web.banter = banter
