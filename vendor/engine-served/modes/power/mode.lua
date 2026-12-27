-- Power Kubb (preview): Kubb with power earned as you play and moves to spend it on
-- (modes/power/README.md). The rules and the prices are in
-- modes/power/game.lua and numbers.lua; this file is the definition core/modes takes, and
-- what a bought move does to the throw it was bought for.
import "core/tw"
import "core/modes"
import "core/frame"
import "core/scenes"
import "core/match"
import "core/notation"
import "core/autothrow"
import "modes/power/numbers"
import "modes/power/game"
import "modes/power/buyer"

local power, frame = tw.power, tw.frame

-- Every fixed string the mode writes into a saved game.
local words = {}
for _, m in ipairs(power.moves) do words[m.id] = true end
for _, w in ipairs { "earn", "buy", "effect", "blast", "ended", "baton", "field", "base", "extra", "lost" } do
	words[w] = true
end

-- The boulder, while it stands: what leans on it is held up between throws too.
local function boxes(m)
	local box = power.boulderBox(m.game)
	return box and { box } or nil
end

-- What the throw about to be made is out of the ordinary by (core/world.new's `special`).
local function setup(m, s)
	local g, by = m.game, power.byId
	local v = g.variant
	local special = {}
	if v.armed == "lowg" then
		local law = s.law
		s.law = { g = (law and law.g or tw.flight.tune.g) * by.lowg.gravity, drag = law and law.drag or 1 }
		special.law = s.law
	elseif v.armed == "giant" then special.baton = by.giant.length
	elseif v.armed == "bomb" then special.blast = { r = by.bomb.r, push = by.bomb.push } end
	special.boxes = boxes(m)
	if s.kind == "baton" then special.shield = power.shielded(g) end
	s.special = next(special) and special or nil
end

-- What the throw did beyond the rules: the blast, the shield it met, the baton it used up.
-- The turn may have changed since: whose throw it was is the setup's to say.
local function resolved(m, res, _, s)
	local g = m.game
	local v, special = g.variant, s.special or {}
	local them = tw.pitch.other(s.side)
	if res.blast then
		local x, y = frame.point(s.side, res.blast.x, res.blast.y)
		power.event(v, { kind = "blast", side = s.side, x = x, y = y, r = res.blast.r, t = res.blast.t })
	end
	if res.shieldHit then
		power.event(v, { kind = "effect", move = "shield", side = them,
			kubb = res.shieldHit.id, t = res.shieldHit.t })
		local e = power.effectOf(g, "shield", them)
		v.totals[them].saves = v.totals[them].saves + 1
		if e and e.kubb == res.shieldHit.id then power.endEffect(g, e.id) end
	end
	-- a bomb is gone and a giant baton is picked up: neither lies on the pitch for the next
	if special.baton or special.blast then
		local list = m.debris.list
		for i, e in ipairs(list) do
			if e.id == s.batonId then
				table.remove(list, i)
				m.debris.settle = true
				break
			end
		end
	end
end

local function act(s, a)
	local g = s.m.game
	if a.act ~= "buy" then return false, "none" end
	if type(a.x) == "number" and type(a.y) == "number" then
		-- x, y are in a.frame (the view's `frame`), or the thrower's own
		local x, y = frame.point((a.frame == "A" or a.frame == "world") and "A" or a.frame == "B" and "B" or g.attacker, a.x, a.y)
		a = { act = a.act, move = a.move, x = x, y = y }
	end
	local judged = g.judgment
	local ok, why = power.buy(g, a)
	-- a heal may end a round of throwing in, and its judgment moves kubbs with no throw to carry
	-- them: as after a throw (core/match.carryDebris), none keeps the height it lay at
	local j = g.judgment
	if ok and j and j ~= judged then
		local d = s.m.debris
		for _, list in ipairs { j.lifted or {}, j.loweredIds or {} } do
			for _, id in ipairs(list) do d.exact[id] = nil end
		end
		d.settle = true
	end
	return ok, why
end

local function cpu(s, rng)
	local m = s.m
	local t = tw.match.thrower(m)
	local level = t and t.level or tw.match.sideLevel(m, m.game.attacker) or "club"
	return power.buyer.choose(m.game, level, rng)
end

local function copy(t)
	if type(t) ~= "table" then return t end
	local out = {}
	for k, x in pairs(t) do out[k] = copy(x) end
	return out
end

-- need().variant (docs/MODES.md "Power view"), places in `side`'s view frame.
function power.view(g, side)
	side = side or "A"
	local v = g.variant
	local list = {}
	for i, m in ipairs(power.moves) do
		local why = g.phase == "over" and "turn" or power.why(g, m.id)
		local e = { id = m.id, name = m.name, words = m.words, kind = m.kind, cost = m.cost, aim = m.aim, ok = why == nil, why = why }
		local does = power.does[m.id]
		if e.ok and does.targets then e.targets = does.targets(g)
		elseif e.ok and does.area then e.targets = does.area(g) end
		list[i] = e
	end
	local totals, b = copy(v.totals), power.byId.boulder
	totals.best = copy(v.best)
	local out = { power = copy(v.power), cap = power.pay.cap, turnEarned = v.earned, last = copy(v.last),
		totals = totals, heals = { A = v.totals.A.by.heal, B = v.totals.B.by.heal }, moves = list, armed = v.armed, bought = v.bought,
		effects = copy(v.effects), events = copy(v.events),
		boulder = { r = b.r, hx = b.hx, hy = b.hy, hz = b.hz, king = b.king } }
	if side == "B" then out = frame.turned(out) end
	out.frame = side
	return out
end

-- The end in words: who won, a king a bomb took, the throw to remember, each side's power.
local function over(s)
	local g = s.m.game
	local v = g.variant
	if g.phase ~= "over" then return nil end
	local function name(side) return g.teams[side].name end
	local won, lost = g.winner, tw.pitch.other(g.winner)
	local lines = {}
	if g.how == "resigned" then lines[1] = name(lost) .. " resigned"
	elseif v.kingBombed then
		lines[1] = g.attacker == won and name(won) .. "'s bomb took the king" or name(lost) .. "'s bomb took the king too soon"
	end
	local b = v.best
	if b and b.felled > 1 then
		lines[#lines + 1] = "Best move: " .. name(b.side) .. "'s " .. power.byId[b.move].name .. ", " .. b.felled .. " kubbs"
	end
	for _, side in ipairs { "A", "B" } do
		local t = v.totals[side]
		lines[#lines + 1] = name(side) .. ": " .. t.earned .. " power, " .. t.moves .. (t.moves == 1 and " move" or " moves")
	end
	return { winner = won, title = name(won) .. " wins", lines = lines }
end

-- What a finished game says of a seat, for chips and badges: flat, with session/badgefacts's
-- names where the two games share a fact; nil until it is over. `field`, `base` and the
-- `most...` with one baton are read from the turns' record, `bought<Move>` how often each was.
local function facts(s, side)
	local g = s.m.game
	if g.phase ~= "over" then return nil end
	local opp, t = tw.pitch.other(side), g.variant.totals[side]
	local out = { side = side, result = g.winner == side and "won" or "lost", how = g.how,
		resigned = g.how == "resigned" and g.winner ~= side, turns = g.turn,
		earned = t.earned, spent = t.spent, peak = t.peak, moves = t.moves, kinds = 0,
		bombBest = t.bomb, shieldsHeld = t.saves, healed = t.by.heal, kingBombed = g.variant.kingBombed,
		throws = 0, field = 0, base = 0, mostField = 0, mostBase = 0 }
	for _, m in ipairs(power.moves) do
		local n = t.by[m.id]
		out["bought" .. m.id:sub(1, 1):upper() .. m.id:sub(2)] = n
		if n > 0 then out.kinds = out.kinds + 1 end
	end
	if not tw.match.hasPerson(s.m, opp) then
		out.vsBot = tw.match.strongestLevel(s.m, opp) or (s.opts and s.opts.computer) or tw.autothrow.tune.level
	end
	for _, turn in ipairs(g.sheet.turns) do
		if turn.side == side then
			for _, b in ipairs(turn.batons) do
				local f, k = tw.notation.batonParts(b.token)
				out.throws = out.throws + 1
				out.field, out.base = out.field + f, out.base + k
				out.mostField, out.mostBase = math.max(out.mostField, f), math.max(out.mostBase, k)
			end
		end
	end
	return out
end

tw.modes.define {
	id = "power", name = "Power Kubb", preview = true, rev = power.rev, pressHand = "level", seats = 1,
	batons = power.batons,
	words = words,
	-- flat, and plays the Park's grass, so the prices are tuned on one known pitch
	scenes = { { id = "forge", name = "The Forge", surfaces = { "grass" }, sets = { "classic" }, dark = true, still = true } },
	Game = power.Game,
	begin = power.begin,
	shape = power.shape,
	setup = setup,
	resolved = resolved,
	act = act,
	cpu = cpu,
	boxes = boxes,
	facts = facts,
	over = over,
	view = function(s) return power.view(s.m.game, s.frameSide) end,
}
