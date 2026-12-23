-- Power Kubb's rules: Kubb's own (core/rules), with power earned for what falls and moves
-- bought with it. Everything a game needs is in g.variant, a plain table:
--
--   power   { A, B }        what each side holds
--   earned                  what the side on turn has earned this turn
--   last    { side, earned } the turn before, whole
--   totals  { A, B }        over the game, each { earned, spent, moves, by = { [move id] =
--                           times }, peak = the most held, bomb = the most kubbs one bomb took,
--                           saves = batons its shields stopped }
--   turnBy                  { [move id] = times } this turn
--   best                    { side, move, felled } the bought throw that took the most kubbs
--   kingBombed              the king fell to a Bomb Baton, and so the game ended
--   bought                  a move was bought for the throw to come (one a throw)
--   armed                   the move that changes that throw (lowg, giant, bomb), or nil
--   seq                     effects made so far (their ids)
--   effects                 what stands: { id, move, side, starts, ends (engine turns),
--                           kubb? | x?, y?, r? }
--   events                  what the last action caused, in order (docs/MODES.md, Power view)
--
-- An effect counts in the turns starts .. ends and is dropped when a later one begins. The
-- moves are pure rules here; what changes the physics is put on the throw by
-- modes/power/mode.lua.
import "core/tw"
import "core/rules"
import "core/raising"
import "modes/power/numbers"

local power, rules, pitch, raising = tw.power, tw.rules, tw.pitch, tw.raising
local other = pitch.other
local Base = rules.Game
local sqrt, abs = math.sqrt, math.abs

local Game = {}
power.Game = Game

local function none()
	local by = {}
	for _, m in ipairs(power.moves) do by[m.id] = 0 end
	return by
end

function power.begin(g)
	local v = g.variant
	local start = power.pay.start
	v.power = { A = start, B = start }
	v.earned = 0
	v.totals = {}
	for _, s in ipairs { "A", "B" } do
		v.totals[s] = { earned = 0, spent = 0, moves = 0, by = none(), peak = start, bomb = 0, saves = 0 }
	end
	v.bought = false
	v.turnBy = none()
	v.kingBombed = false
	v.seq = 0
	v.effects = {}
	v.events = {}
end

-- ---------- effects ----------

local function event(v, e) v.events[#v.events + 1] = e end
power.event = event

-- A side's effect of `move` in play or on its way, or nil.
function power.effectOf(g, move, side)
	for _, e in ipairs(g.variant.effects) do
		if e.move == move and (side == nil or e.side == side) then return e end
	end
	return nil
end

local function addEffect(g, move, side, starts, ends, more)
	local v = g.variant
	v.seq = v.seq + 1
	local e = { id = v.seq, move = move, side = side, starts = starts, ends = ends }
	for k, x in pairs(more or {}) do e[k] = x end
	v.effects[#v.effects + 1] = e
	return e
end

-- Drop effect `id`; true when it was there.
function power.endEffect(g, id)
	local v = g.variant
	for i, e in ipairs(v.effects) do
		if e.id == id then
			table.remove(v.effects, i)
			event(v, { kind = "ended", id = id, move = e.move })
			return true
		end
	end
	return false
end

-- The boulder standing in this turn, as a fixture of the pitch, or nil.
function power.boulderBox(g)
	for _, e in ipairs(g.variant.effects) do
		if e.move == "boulder" and e.starts <= g.turn and g.turn <= e.ends then
			local b = power.byId.boulder
			return { id = "boulder", kind = "rock", x = e.x, y = e.y, z = b.hz, hx = b.hx, hy = b.hy, hz = b.hz }
		end
	end
	return nil
end

-- The kubb shielded from the side now throwing, or nil; and its effect.
function power.shielded(g)
	for _, e in ipairs(g.variant.effects) do
		if e.move == "shield" and e.side ~= g.attacker and e.starts <= g.turn and g.turn <= e.ends then
			return e.kubb, e
		end
	end
	return nil
end

-- A standing kubb's corner and a lying one's end both stay clear of a boulder.
local function clearOf(k) return k.pose.standing and 0.055 or 0.085 end

-- Where a boulder of `side` may stand, as boulderWhy rules: its centre in x0..x1, y0..y1,
-- and no nearer any `keep` than keep.r + r.
function power.boulderArea(g, side)
	local b, half = power.byId.boulder, pitch.length / 2
	local keep = { { x = g.king.pose.x, y = g.king.pose.y, r = b.king } }
	for _, k in ipairs(g:onPitch()) do keep[#keep + 1] = { x = k.pose.x, y = k.pose.y, r = clearOf(k) } end
	local lo, hi = b.hy, half
	if side == "B" then lo, hi = half, pitch.length - b.hy end
	return { x0 = b.hx - pitch.halfWidth, y0 = lo, x1 = pitch.halfWidth - b.hx, y1 = hi, r = b.r, keep = keep }
end

-- May a boulder of `side` stand at (x, y)? nil, or why not: "own" (not in the side's own
-- half), "king" (too near the king), "blocked" (something stands or lies there).
function power.boulderWhy(g, side, x, y)
	local b = power.byId.boulder
	local r = b.r
	if abs(x) > pitch.halfWidth - b.hx then return "own" end
	local d = pitch.fromBaseline(side, y)
	if d < b.hy or d > pitch.length / 2 then return "own" end
	local king = g.king.pose
	if sqrt((x - king.x) ^ 2 + (y - king.y) ^ 2) - r < b.king then return "king" end
	for _, k in ipairs(g:onPitch()) do
		local reach = r + clearOf(k)
		if (x - k.pose.x) ^ 2 + (y - k.pose.y) ^ 2 < reach * reach then return "blocked" end
	end
	return nil
end

-- A boulder comes to stand as the other side's turn begins. What moved into its place since
-- it was bought stays; the boulder gives way, to the nearest clear place around it.
local function settleBoulder(g, e)
	if not power.boulderWhy(g, e.side, e.x, e.y) then return true end
	for ring = 1, 12 do
		for i = 0, 11 do
			local a = i * math.pi / 6
			local x, y = e.x + 0.1 * ring * math.cos(a), e.y + 0.1 * ring * math.sin(a)
			if not power.boulderWhy(g, e.side, x, y) then
				e.x, e.y = x, y
				return true
			end
		end
	end
	return false
end

-- ---------- earning ----------

local function earn(g, side, why, kubb)
	local v, pay = g.variant, power.pay
	local amount = math.max(0, math.min(pay[why], pay.cap - v.power[side]))
	v.power[side] = v.power[side] + amount
	local t = v.totals[side]
	t.earned, t.peak = t.earned + amount, math.max(t.peak, v.power[side])
	event(v, { kind = "earn", side = side, amount = amount, why = why, kubb = kubb })
	return amount
end

function Game:throwBaton(o, player)
	local v = self.variant
	local att, def, turn = self.attacker, self.defender, self.turn
	local armed = v.armed
	v.events = {}
	v.bought, v.armed = false, nil
	local was = {}
	for _, k in ipairs(self:onPitch()) do
		if k.half == def then was[k.id] = k.kind end
	end
	Base.throwBaton(self, o, player)
	-- what the rules took off the pitch is what fell: a baseline kubb that fell early was
	-- stood up again and pays nothing. The turn may be over, so its events come before these
	local later = v.events
	v.events = {}
	local sum = earn(self, att, "baton")
	local n = 0
	for _, id in ipairs(self.ids) do
		if was[id] and self.kubbs[id].where ~= "pitch" then
			n = n + 1
			sum = sum + earn(self, att, was[id], id)
			if n > 1 then sum = sum + earn(self, att, "extra", id) end
			if was[id] == "base" then earn(self, def, "lost", id) end
		end
	end
	for _, e in ipairs(later) do event(v, e) end
	if armed and n > (v.best and v.best.felled or 0) then v.best = { side = att, move = armed, felled = n } end
	if armed == "bomb" then
		local t = v.totals[att]
		t.bomb = math.max(t.bomb, n)
		v.kingBombed = self.phase == "over"   -- only the king ends a game on a baton
	end
	if self.turn == turn then v.earned = v.earned + sum
	else v.last.earned = v.last.earned + sum end
end

-- Any other step of the game: what the last one caused is over.
for _, name in ipairs { "toss", "raise", "placePunishment", "resign" } do
	Game[name] = function(self, ...)
		local v = self.variant
		v.events = {}
		if name == "toss" then v.bought, v.armed = false, nil end
		return Base[name](self, ...)
	end
end

function Game:_startTurn()
	local v = self.variant
	if self.turn > 0 then v.last = { side = self.attacker, earned = v.earned } end
	Base._startTurn(self)
	v.earned, v.bought, v.armed, v.turnBy = 0, false, nil, none()
	local turn, att = self.turn, self.attacker
	for i = #v.effects, 1, -1 do
		if v.effects[i].ends < turn then power.endEffect(self, v.effects[i].id) end
	end
	-- the Bandit: a baton fewer for the side it was played on, then one more for its buyer
	local n = self.batonsTotal
	for _, e in ipairs(v.effects) do
		if e.move == "bandit" then
			if e.side ~= att and e.starts == turn then n = n - 1
			elseif e.side == att and e.ends == turn then n = n + 1 end
		end
	end
	n = math.max(power.fewest, math.min(power.batons, n))
	self.batonsTotal, self.batonsLeft = n, n
	local b = power.effectOf(self, "boulder", self.defender)
	if b and b.starts == turn and not settleBoulder(self, b) then power.endEffect(self, b.id) end
end

-- Kubbs are not raised into the boulder.
function Game:context(half, except)
	local ctx = Base.context(self, half, except)
	local box = power.boulderBox(self)
	if box then
		local list = { box }
		for _, o in ipairs(ctx.obstacles or {}) do list[#list + 1] = o end
		ctx.obstacles = list
	end
	return ctx
end

-- ---------- the moves ----------
-- Each: targets(g) the kubbs it may name, { kubb, x, y } (where it stands, or would), or area(g) the ground a point may
-- be named in; why(g, a) why it cannot be bought now (a: the
-- action, or nil to ask in general), buy(g, a) what buying it does. The reasons:
--   turn     not before a throw of your own
--   armed    a move is already bought for this throw
--   power    not enough
--   used     as often as the game or the turn allows (perGame, perTurn)
--   out      one of yours is still in play
--   full     the turn holds no more batons
--   none     nothing to use it on
--   target   not a kubb it can name; own, king, blocked: not a place for a boulder

local moves = {}
power.does = moves

local function batons(g) return g.phase == "batons" end

-- the three that change the throw about to be made
local function arms(id, kubbsToo)
	moves[id] = {
		why = function(g) if not batons(g) and not kubbsToo then return "turn" end end,
		buy = function(g) g.variant.armed = id end,
	}
end
arms("lowg", true)
arms("giant")
arms("bomb")

moves.bonus = {
	why = function(g)
		if g.batonsTotal >= power.batons then return "full" end
	end,
	buy = function(g)
		g.batonsTotal, g.batonsLeft = g.batonsTotal + 1, g.batonsLeft + 1
	end,
}

moves.shield = {
	-- a kubb of the side's own half, standing, whichever kind
	targets = function(g)
		local out = {}
		for _, k in ipairs(g:onPitch()) do
			if k.half == g.attacker and k.pose.standing then
				out[#out + 1] = { kubb = k.id, x = k.pose.x, y = k.pose.y }
			end
		end
		return out
	end,
	why = function(g) if power.effectOf(g, "shield", g.attacker) then return "out" end end,
	buy = function(g, a) return addEffect(g, "shield", g.attacker, g.turn + 1, g.turn + 1, { kubb = a.kubb }) end,
}

moves.boulder = {
	area = function(g) return power.boulderArea(g, g.attacker) end,
	why = function(g, a)
		if power.effectOf(g, "boulder", g.attacker) then return "out" end
		if a then
			if type(a.x) ~= "number" or type(a.y) ~= "number" or a.x ~= a.x or a.y ~= a.y then return "target" end
			return power.boulderWhy(g, g.attacker, a.x, a.y)
		end
	end,
	buy = function(g, a)
		return addEffect(g, "boulder", g.attacker, g.turn + 1, g.turn + 1,
			{ x = a.x + 0.0, y = a.y + 0.0, r = power.byId.boulder.r })
	end,
}

moves.bandit = {
	why = function(g) if power.effectOf(g, "bandit", g.attacker) then return "out" end end,
	buy = function(g) return addEffect(g, "bandit", g.attacker, g.turn + 1, g.turn + 2) end,
}

-- Where a healed kubb stands: its own place on the baseline when it is that side's and the
-- place is clear, else the clear place nearest the middle. nil when none is.
local function healPose(g, id)
	local side = g.attacker
	local ctx = g:context(side, id)
	local b = power.effectOf(g, "boulder", side)
	local order = { 3, 2, 4, 1, 5 }
	if id:sub(1, 1) == side:lower() then table.insert(order, 1, tonumber(id:sub(2))) end
	for _, i in ipairs(order) do
		local pose = { x = pitch.baseX[i], y = pitch.baseline[side], standing = true, angle = 0 }
		local clear = not raising.obstruction(pose, ctx)
		if clear and b and sqrt((b.x - pose.x) ^ 2 + (b.y - pose.y) ^ 2) < b.r + 0.055 then clear = false end
		if clear then return pose end
	end
	return nil
end

-- A kubb knocked down comes back to your hand to be thrown in: healed, it stands on your
-- baseline again instead. So it is bought before your kubbs are thrown.
moves.heal = {
	targets = function(g)
		local out = {}
		if g.phase == "toss" then
			for _, id in ipairs(g.firstQueue) do
				local pose = healPose(g, id)
				if pose then out[#out + 1] = { kubb = id, x = pose.x, y = pose.y } end
			end
		end
		return out
	end,
	why = function(g) if g.phase ~= "toss" then return "turn" end end,
	buy = function(g, a)
		local id = a.kubb
		for i, q in ipairs(g.firstQueue) do
			if q == id then table.remove(g.firstQueue, i) break end
		end
		local k = g.kubbs[id]
		k.pose = healPose(g, id)
		k.kind, k.half, k.where, k.thrown, k.established = "base", g.attacker, "pitch", 0, false
		-- the last kubb of a round begun: what was thrown in it is judged now (rules, toss)
		if #g.firstQueue == 0 and #g.rethrowQueue == 0 and g.roundThrows > 0 then g:_judge(g.lastTosser) end
		g:_next()
		return { move = "heal", side = g.attacker, kubb = id, x = k.pose.x, y = k.pose.y }
	end,
}

local function holds(list, id)
	for _, x in ipairs(list) do if x.kubb == id then return true end end
	return false
end

-- Why the side on turn cannot buy move `id` now, or nil. a: the action, to ask of the very
-- purchase, or nil to ask whether there is one it could make.
function power.why(g, id, a)
	local v, m, does = g.variant, power.byId[id], moves[id]
	if not m then return "none" end
	if not (g.phase == "toss" or g.phase == "rethrow" or batons(g)) then return "turn" end
	if v.bought then return "armed" end
	if m.perGame and v.totals[g.attacker].by[id] >= m.perGame then return "used" end
	if m.perTurn and v.turnBy[id] >= m.perTurn then return "used" end
	local why = does.why and does.why(g, a)
	if why then return why end
	if does.targets then
		local list = does.targets(g)
		if #list == 0 then return "none" end
		if a and not (type(a.kubb) == "string" and holds(list, a.kubb)) then return "target" end
	end
	if v.power[g.attacker] < m.cost then return "power" end
	return nil
end

-- Buy move a.move for the side on turn: true, or false and why (the game is as it was).
function power.buy(g, a)
	local why = power.why(g, a.move, a)
	if why then return false, why end
	local v, m, side = g.variant, power.byId[a.move], g.attacker
	v.events = {}
	v.power[side] = v.power[side] - m.cost
	local t = v.totals[side]
	t.spent, t.moves = t.spent + m.cost, t.moves + 1
	t.by[m.id], v.turnBy[m.id] = t.by[m.id] + 1, v.turnBy[m.id] + 1
	v.bought = true
	event(v, { kind = "buy", side = side, move = m.id, cost = m.cost })
	local e = moves[m.id].buy(g, a)
	if e then
		local out = { kind = "effect" }
		for k, x in pairs(e) do out[k] = x end
		event(v, out)
	end
	return true
end

-- ---------- the shape of a saved one ----------

local SIDE = { A = true, B = true }
local function int(x, lo, hi) return math.type(x) == "integer" and x >= lo and x <= hi end
local function num(x, lo, hi) return type(x) == "number" and x >= lo and x <= hi end

-- nil, or why g is not a game this mode writes (core/modes, `shape`).
function power.shape(g)
	local v, cap = g.variant, power.pay.cap
	for _, s in ipairs { "A", "B" } do
		if not int(v.power[s], 0, cap) then return "the power is out of range" end
		local t = v.totals[s]
		if not (int(t.earned, 0, 1000000) and int(t.spent, 0, 1000000) and int(t.moves, 0, 100000))
			or power.pay.start + t.earned - t.spent ~= v.power[s] then
			return "the power does not add up"
		end
		local moves, spent = 0, 0
		for _, m in ipairs(power.moves) do
			local n = type(t.by) == "table" and t.by[m.id]
			if not int(n, 0, m.perGame or 100000) then return "the moves bought are out of range" end
			moves, spent = moves + n, spent + n * m.cost
		end
		if not (int(t.peak, v.power[s], cap) and int(t.bomb, 0, 10) and int(t.saves, 0, 100000)) then
			return "the totals are out of range"
		end
		if moves ~= t.moves or spent ~= t.spent then return "the moves bought do not add up" end
	end
	for _, m in ipairs(power.moves) do
		if type(v.turnBy) ~= "table" or not int(v.turnBy[m.id], 0, m.perTurn or 100) then return "the turn's moves are out of range" end
	end
	if type(v.kingBombed) ~= "boolean" then return "the mode's state is out of range" end
	if v.best and not (SIDE[v.best.side] and power.byId[v.best.move] and int(v.best.felled, 1, 10)) then return "the best move is out of range" end
	if not int(v.earned, 0, 100000) or not int(v.seq, 0, 100000) or type(v.bought) ~= "boolean" then
		return "the mode's state is out of range"
	end
	if v.last and not (SIDE[v.last.side] and int(v.last.earned, 0, 100000)) then return "the last turn is out of range" end
	if v.armed ~= nil and not (v.bought and (v.armed == "lowg" or v.armed == "giant" or v.armed == "bomb")) then
		return "no such move is armed"
	end
	if #v.effects > 6 or #v.events > 60 then return "too much is in play" end
	local seen = {}
	for _, e in ipairs(v.effects) do
		if not (SIDE[e.side] and int(e.id, 1, v.seq) and int(e.starts, 1, 100000) and int(e.ends, e.starts, e.starts + 1)) then
			return "an effect is out of range"
		end
		if seen[e.move .. e.side] then return "an effect is there twice" end
		seen[e.move .. e.side] = true
		if e.move == "boulder" then
			if not (num(e.x, -3, 3) and num(e.y, 0, 8) and e.r == power.byId.boulder.r) then return "the boulder is off the pitch" end
		elseif e.move == "shield" then
			if not g.kubbs[e.kubb] then return "the shield is on no kubb" end
		elseif e.move ~= "bandit" then
			return "no such effect"
		end
	end
	return nil
end
