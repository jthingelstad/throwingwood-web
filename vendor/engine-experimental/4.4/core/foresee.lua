-- Standing the kubbs by playing the attack out first (raise.ahead; cpu.tune.foresee, built
-- switched off). Before it stands the turn's kubbs the computer stands them its own way, and then
-- with each kubb in turn on its other end, plays the other team's first batons from each several
-- times in the physics, with its own level's mistakes, and keeps the way that leaves the most
-- field kubbs standing. docs/notes/computer-player.md "Playing the attack out first".
--
--   local p = foresee.policy(m, own, level)   -- own: the side's policy (a name or a function);
--                                                own itself, or a policy for this turn's kubbs
--
-- Pure and repeatable: everything is tried on copies of the match, and the tries are drawn from a
-- stream made from where the kubbs lie, so nothing of the throws to come is known. A host that
-- slices its work is stopped between tries (rehearse.pause). Loaded by the session, not by core.
import "core/tw"
import "core/cpu"
import "core/match"
import "core/raising"
import "core/rehearse"
import "core/world"
import "core/autothrow"

local match, raising, world, autothrow = tw.match, tw.raising, tw.world, tw.autothrow
local floor = math.floor

local foresee = {}

-- A copy of match m to play in. The pitch is shared: a throw does not change it.
local function copy(m)
	local seen = {}
	if type(m.ground) == "table" then seen[m.ground] = m.ground end
	local function go(t)
		if type(t) ~= "table" then return t end
		local c = seen[t]
		if c then return c end
		c = {}
		seen[t] = c
		for k, v in next, t do c[go(k)] = go(v) end
		return setmetatable(c, getmetatable(t))
	end
	return go(m)
end

-- own, with the kubbs numbered in `flips` (in the order they are stood) on their other end.
-- ends: filled with how many ends each could stand on.
local function with(own, flips, ends, level)
	local n = 0
	return function(dec, ctx)
		n = n + 1
		if ends then ends[n] = #dec.choices end
		local i = type(own) == "function" and own(dec, ctx) or raising.choose(dec, ctx, own)
		if flips[n] and #dec.choices == 2 then
			i = 3 - i
			tw.cpu.last = { kind = "raise", intent = { ["end"] = dec.choices[i].which, choice = i },
				why = { play = "raise.ahead", facts = { level = level, choices = 2, batons = tw.cpu.tune.foresee.batons } } }
		end
		return i
	end
end

function foresee.policy(m, own, level)
	local K = tw.cpu.tune.foresee
	local side, turn = m.game.defender, m.game.turn
	local last = tw.cpu.last
	local function stand(flips, ends)
		local c = copy(m)
		-- a policy named outright for the side, so the copy does not play the attack out itself
		c.raising = { [side] = with(own, flips, ends, level) }
		match.settle(c)
		return c
	end
	local ends = {}
	local base = stand({}, ends)
	local choice = false
	for _, n in ipairs(ends) do if n == 2 then choice = true end end
	if not choice then tw.cpu.last = last; return own end

	local sum = turn * 7919
	for _, k in pairs(m.game.kubbs) do
		if k.pose then sum = sum + floor((k.pose.x * 1000 + 5000) * 31 + k.pose.y * 100000) end
	end
	local f, seeds = autothrow.rng(sum % 2147483000 + 1), {}
	for k = 1, K.tries do seeds[k] = 1 + floor(f.next() * 2147483000) end

	-- the field kubbs standing after the attack's first batons, on average
	local function standing(c)
		local total = 0
		for k = 1, K.tries do
			if tw.rehearse.pause then tw.rehearse.pause() end
			local t, r, left = copy(c), autothrow.rng(seeds[k]), 0
			for b = 0, K.batons do
				left = 0
				if match.over(t) then break end
				local s = match.setup(t)
				if not s or t.game.turn ~= turn or s.kind ~= "baton" then break end
				for _, p in ipairs(s.pieces) do
					if p.role == "field" and p.half ~= s.side and not p.toppled then left = left + 1 end
				end
				if left == 0 or b == K.batons then break end
				s.offhand = true -- its own choice as it is: no throw tried first (core/rehearse)
				local a = autothrow.choose(s, r, 1, level)
				local w = world.new { surface = s.surface or "grass", pieces = match.worldPieces(s), ground = m.ground, side = s.side }
				autothrow.launch(w, s, a)
				world.run(w)
				match.resolve(t, world.result(w), not a.legal)
			end
			total = total + left
		end
		return total / K.tries
	end

	local best, flip = standing(base), nil
	for i = 1, #ends do
		if ends[i] == 2 then
			local v = standing(stand({ [i] = true }))
			if v > best + 1e-9 then best, flip = v, i end
		end
	end
	tw.cpu.last = last
	return flip and with(own, { [flip] = true }, nil, level) or own
end

tw.foresee = foresee
