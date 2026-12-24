-- The computer's shopping in Power Kubb: before each of its throws it buys at most one move,
-- from what stands on the pitch and what it holds. It means to spend: power left at the end
-- of a game bought nothing. One list of wishes a throw, best first; it takes the first it can
-- pay for. The levels differ in what they notice, as people do:
--   beginner  buys what it can when it fancies something, often for the fun of it
--   club      buys for the position in front of it
--   pro       the same, with more of an eye to the turn after
import "core/tw"
import "modes/power/game"

local power, pitch = tw.power, tw.pitch
local sqrt = math.sqrt

local buyer = {}
power.buyer = buyer

buyer.tune = {
	fancy = 0.45,      -- how often a beginner buys at all, before a throw
	group = 0.42,      -- m: kubbs this near one another are one group for a bomb
	king = 0.95,       -- m: a bomb is not thrown at a group this near the king (kubbs still up)
	bombs = { beginner = 2, club = 3, pro = 3 },  -- the fewest kubbs in a group worth a bomb
	thin = 3,          -- a baseline of this many or fewer is worth healing
	spare = 480,       -- holding this much, buy whatever helps at all
	-- the share of the times a move would help that it is bought (choose)
	often = {
		club = { giant = 0.3, bandit = 0.4, defend = 0.35 },
		pro = { giant = 0.25, bandit = 0.6, defend = 0.4 },
	},
}

local function apart(a, b) return sqrt((a.x - b.x) ^ 2 + (a.y - b.y) ^ 2) end

-- The most of `list` within `group` of one of them.
local function bestGroup(list, king, open)
	local best = 0
	for _, a in ipairs(list) do
		local n = 0
		for _, b in ipairs(list) do if apart(a.pose, b.pose) <= buyer.tune.group then n = n + 1 end end
		if n > best and (open or apart(a.pose, king) > buyer.tune.king) then best = n end
	end
	return best
end

-- In front of the side's own middle baseline kubb still up: where flat throws at the
-- baseline come through.
local function boulderSpot(g, side)
	local base = g:baseKubbs(side)
	if #base == 0 then return nil end
	table.sort(base, function(a, b)
		local da, db = math.abs(a.pose.x), math.abs(b.pose.x)
		if da ~= db then return da < db end
		return a.id < b.id
	end)
	local sign = side == "A" and 1 or -1
	for _, k in ipairs(base) do
		for _, d in ipairs { 0.6, 0.8, 1.0, 1.3 } do
			local x, y = k.pose.x, pitch.baseline[side] + sign * d
			if not power.boulderWhy(g, side, x, y) then return x, y end
		end
	end
	return nil
end

-- The action, or nil. rng: a seeded stream (tw.plan.rng).
function buyer.choose(g, level, rng)
	local v, t = g.variant, buyer.tune
	if v.bought then return nil end
	local side, def = g.attacker, g.defender
	local have = v.power[side]
	local mine = #g:baseKubbs(side)
	local function buy(id, more)
		local a = more or {}
		a.act, a.move = "buy", id
		if have >= power.byId[id].cost and not power.why(g, id, a) then return a end
		return nil
	end
	local function heal() return g.firstQueue[1] and buy("heal", { kubb = g.firstQueue[1] }) end
	local function shield()
		local base = g:baseKubbs(side)
		local k = base[math.ceil(#base / 2)]
		return k and buy("shield", { kubb = k.id })
	end
	local function boulder()
		local x, y = boulderSpot(g, side)
		return x and buy("boulder", { x = x, y = y, frame = "A" })
	end
	if g.phase ~= "batons" then
		if g.phase == "toss" and mine <= (level == "beginner" and 4 or t.thin) then return heal() end
		return nil
	end
	local field = g:fieldKubbs(def)
	local up = #field + #g:baseKubbs(def)
	local left = g.batonsLeft
	local open = up == 0
	if level == "beginner" then
		if rng.next() > t.fancy then return nil end
		if left == 1 then return buy("bonus") or shield() end
		if bestGroup(field, g.king.pose, open) >= t.bombs.beginner then
			local a = buy("bomb")
			if a then return a end
		end
		local r = rng.next()
		if r < 0.25 then return buy("giant") or buy("lowg") end
		if r < 0.5 then return boulder() or buy("lowg") end
		if r < 0.7 then return shield() or buy("lowg") end
		return buy("bandit") or buy("lowg")
	end
	-- how often each is taken when it would help: a side that always bought the first thing
	-- it could would never hold enough for the big ones
	local p = t.often[level] or t.often.club
	local function maybe(share, fn, ...) if rng.next() < share then return fn(...) end end
	if open then
		-- the game is there to be won: a longer baton at the king, one more when they run out
		return (left == 1 and buy("bonus")) or buy("giant")
	end
	-- a thin baseline: every third of its turns is spent saving, for a kubb healed next time
	local saving = mine <= t.thin and v.totals[side].by.heal < power.byId.heal.perGame and (g.turn // 2) % 3 == 0
	if saving and have < power.byId.heal.cost + power.byId.bonus.cost then return nil end
	if left == 1 then
		-- the last baton: one more while anything stands to throw it at
		return buy("bonus")
	end
	if bestGroup(field, g.king.pose, false) >= t.bombs[level] then
		local a = buy("bomb")
		if a then return a end
	end
	if #field >= 2 or #field == 0 then
		local a = maybe(p.giant, buy, "giant")
		if a then return a end
	end
	-- the turn will not end the game: what is left over defends
	if left <= 3 then
		local a = maybe(p.bandit, buy, "bandit")
			or maybe(p.defend, mine <= 3 and shield or boulder)
			or maybe(p.defend, mine <= 3 and boulder or shield)
		if a then return a end
	end
	if have >= t.spare then return buy("giant") or boulder() end
	return nil
end
