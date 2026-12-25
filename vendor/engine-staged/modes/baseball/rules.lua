-- Baseball Kubb: the rulebook (MODES.md "Baseball view"). Six innings on an ordinary
-- pitch, or the seven, eight or nine chosen before the game (since 4.0.10). A half is six
-- batons or three strikes. Field kubbs first, then baseline kubbs, a run each, then the king:
-- a run, counted apart, and the pitch is set up again. A king down before its turn gives the
-- other side a run and a king and ends the half. Tied after the last inning, the side with
-- more kings wins, else the throw-off decides.
--
-- It inherits rules.Game (core/rules) and replaces what a baton, the king and the end of a
-- turn mean; the inkast, its judgment, raising and penalty kubbs are Kubb's own. A half is
-- one turn of the turn engine, away on the odd turns, and each baton of the throw-off is a
-- turn of its own, so what lies on the pitch is picked up between them as it always is.
--
-- Everything the mode adds to a saved game is in g.variant:
--   phase       "choose" | "place" | "play" | "throwoff" | "over" (during the throw to go,
--               which the session plays before turn 1, it is "play" and nothing has been thrown)
--   wait        the side that owes an action (core/modes): the winner of the throw to go while
--               it chooses its bat, the side about to throw while it places kubbs
--   place       (phase "place") the field kubbs left standing in the half just played, by id, in
--               the order that half's defender stands them on its baseline
--   away        the side that bats first
--   length      "seven" | "eight" | "nine": the innings of a game longer than six; absent, six. A
--               word, not a number, on purpose: an engine from before 4.0.10 would play six
--               of them and part from the others there, and its name check refuses a word it
--               does not know as soon as it is given the game
--   inning, half ("top" | "bottom"), strikes
--   halfRuns    runs in the half being played; halfBatons its batons
--   innings     { A = { runs, ... }, B = { ... } }, one number per half finished
--   box         { A = { batons, hits, runs, kings, strikeouts, left, early }, B = ... }
--               (kings counts the kings a side was given by the other's early king; early
--               the early kings a side threw)
--   throwoff    { round, A = "hit" | "miss", B = ... }, from the first tie on
--   events      what the last throw or choice caused, in order
import "core/tw"
import "core/pitch"
import "core/raising"
import "core/rules"

local pitch, rules, raising = tw.pitch, tw.rules, tw.raising
local other = pitch.other
local Base = rules.Game
local abs, sort = math.abs, table.sort

local baseball = {}

baseball.INNINGS = 6   -- unless the players choose more (baseball.LENGTHS)
baseball.LENGTHS = { seven = 7, eight = 8, nine = 9 }   -- g.variant.length
baseball.STRIKES = 3

-- What the creator of the game may still rule on. One place, read as the game is played: a
-- change here raises the mode's `rev`.
baseball.rulings = {
	strikesThroughKing = true,   -- strikes carry on through a king (false: a king clears them)
	walkOff = true,              -- a run that puts home ahead in the bottom of the last inning
	                             -- ends it
	skipLast = true,             -- home does not bat in the last inning when it is ahead
	survivors = "placed",        -- a field kubb left standing joins the attacked baseline where
	                             -- its defender places it (rev 4; before, the nearest free place)
}

baseball.tune = {
	slotClear = 0.3,   -- m; a place on the baseline is taken when a kubb stands this near it
	lineNear = 0.3,    -- m; a field kubb this near the baseline can be taken for a base kubb
	placeClear = 0.02, -- m; the least room between a kubb placed by hand and any other
	kingFear = 1,      -- the computer's reach across for the king, times Kubb's (modes/baseball/mode);
	                   -- 1 keeps Kubb's margins. Off until the Gym shows a larger one helps: 1.5
	                   -- measured no different (no early kings at either, 150 games a level pair)
}

-- How many innings game `g` has: the one place that says so.
function baseball.innings(g)
	return baseball.LENGTHS[g.variant.length] or baseball.INNINGS
end

local Game = {}
baseball.Game = Game

local function event(g, e)
	local list = g.variant.events
	list[#list + 1] = e
	return e
end

local function freshBox()
	return { batons = 0, hits = 0, runs = 0, kings = 0, strikeouts = 0, left = 0, early = 0 }
end

-- ---------- the start ----------

-- Before turn 1: the first side bats first. After a throw to go its winner chooses
-- (Game:lagWon, Game:chooseBat).
function baseball.begin(g, opts)
	local v = g.variant
	for word, n in pairs(baseball.LENGTHS) do
		if opts and opts.innings == n then v.length = word end
	end
	v.phase = "play"
	v.away = g.first
	v.inning, v.half, v.strikes, v.halfRuns, v.halfBatons = 1, "top", 0, 0, 0
	v.innings = { A = {}, B = {} }
	v.box = { A = freshBox(), B = freshBox() }
	v.events = {}
	g.opening = "six"
end

-- The throw to go is won: that side chooses.
function Game:lagWon(side)
	local v = self.variant
	v.phase, v.wait = "choose", side
end

-- `side` takes the first bat or the last. Returns true, or false and why.
function Game:chooseBat(side, bat)
	local v = self.variant
	if v.phase ~= "choose" then return false, "nothing to choose" end
	if side ~= v.wait then return false, "not your choice" end
	if bat ~= "first" and bat ~= "last" then return false, "first or last" end
	v.phase, v.wait, v.events = "play", nil, {}
	v.away = bat == "first" and side or other(side)
	-- nothing has been thrown: turn 1 begins again with the away side
	self.first = v.away
	self.sheet = tw.notation.sheet()
	self.turn = 0
	self:_startTurn()
	return true
end

-- ---------- what is needed next ----------

function Game:need()
	local v = self.variant
	if v.wait and self.phase ~= "over" then
		return { kind = "variant", side = v.wait }
	end
	return Base.need(self)
end

-- The last inning is played to three strikes, its batons handed back six at a time.
function Game:unlimited()
	local ph = self.variant.phase
	return (ph == "play" or ph == "place") and self:last()
end

-- No advantage line: every baton is thrown from the baseline.
function Game:_advantage()
	self.advantageY = nil
	self.sheet:advantage(nil)
end

-- ---------- the pitch ----------

-- The pitch as a game starts it: five kubbs a side in their places, the king in the
-- middle, nobody holding a kubb.
function Game:_resetPitch()
	for _, side in ipairs { "A", "B" } do
		self.hand[side] = {}
		for i, x in ipairs(pitch.baseX) do
			local id = side:lower() .. i
			self.kubbs[id] = { id = id, kind = "base", half = side, where = "pitch",
				pose = { x = x, y = pitch.baseline[side], standing = true, angle = 0 },
				thrown = 0, established = false }
		end
	end
	self.king.pose = { x = pitch.king.x, y = pitch.king.y, standing = true, angle = 0 }
end

-- Where along `side`'s baseline a kubb standing at `x` joins it: the nearest of the five
-- places with nothing standing by it, else the middle of the widest gap (the nearest of
-- equals, then the lower x). Five places and ten kubbs: the narrowest gap it can ever need
-- to split is half a meter, so the kubbs never touch.
function Game:_baselinePlace(side, x, except)
	local y, clear = pitch.baseline[side], baseball.tune.slotClear
	local near = {}   -- x of what stands on or by the line
	local function taken(px)
		for _, k in ipairs(self:onPitch()) do
			if k.id ~= except and (k.pose.x - px) ^ 2 + (k.pose.y - y) ^ 2 < clear * clear then return true end
		end
		return false
	end
	local best
	for _, px in ipairs(pitch.baseX) do
		if not taken(px) and (not best or abs(px - x) < abs(best - x)) then best = px end
	end
	if best then return best end
	for _, k in ipairs(self:onPitch()) do
		if k.id ~= except and abs(k.pose.y - y) < clear then near[#near + 1] = k.pose.x end
	end
	near[#near + 1], near[#near + 2] = -pitch.halfWidth, pitch.halfWidth
	sort(near)
	local wide = 0
	for i = 1, #near - 1 do
		local w, mid = near[i + 1] - near[i], (near[i] + near[i + 1]) / 2
		if w > wide + 1e-6 or (w > wide - 1e-6 and abs(mid - x) < abs(best - x) - 1e-9) then
			wide, best = math.max(w, wide), mid
		end
	end
	return best
end

-- No kubb placed by hand touches another: a penalty kubb, or one left standing.
function Game:context(half, except)
	local ctx = Base.context(self, half, except)
	ctx.clear = baseball.tune.placeClear
	return ctx
end

-- ---------- field kubbs left standing (rev 4) ----------
-- The defender of the half just played stands each of them on its own baseline, anywhere legal,
-- before it throws: worth a run each from then on. The rule is the creator's.

-- The field kubbs left standing in `side`'s half, in pitch order, so it never matters which kubb
-- is which.
function Game:_leftStanding(side)
	local left, ids = self:fieldKubbs(side), {}
	sort(left, function(a, b)
		if a.pose.x ~= b.pose.x then return a.pose.x < b.pose.x end
		if a.pose.y ~= b.pose.y then return a.pose.y < b.pose.y end
		return a.id < b.id
	end)
	for i, k in ipairs(left) do ids[i] = k.id end
	return ids
end

-- May the kubb to place now stand at `x` on its baseline? true, or false and why: a penalty
-- kubb's own rule (II.D.11), on the line. Kubbs still to be placed are not in the way.
function Game:placeCheck(x)
	local v = self.variant
	if v.phase ~= "place" then return false, "no kubb to place" end
	if type(x) ~= "number" or x ~= x then return false, "no place" end
	local waiting = {}
	for _, id in ipairs(v.place) do waiting[id] = true end
	local ctx = self:context(v.wait, v.place[1])
	local others = {}
	for _, o in ipairs(ctx.others) do
		if not waiting[o.id] then others[#others + 1] = o end
	end
	ctx.others = others
	return raising.punishmentCheck({ x = x, y = pitch.baseline[v.wait], standing = true, angle = 0 }, ctx)
end

-- The stretches of the baseline the kubb may stand in: { { from, to }, ... }, to the centimeter,
-- from low x to high.
function Game:placeFree()
	local out, open = {}, nil
	for i = -250, 250 do
		local x = i / 100
		if self:placeCheck(x) then
			if open then open[2] = x else open = { x, x } out[#out + 1] = open end
		else
			open = nil
		end
	end
	return out
end

-- The place offered first, and the computer's own: the nearest of the five that is free, else
-- the middle of the widest gap. Where that is not legal (it is by a stake), the legal place
-- farthest from any kubb on the line, the nearest of equals.
function Game:autoPlace()
	local v = self.variant
	local id, y = v.place[1], pitch.baseline[v.wait]
	local x = self:_baselinePlace(v.wait, self.kubbs[id].pose.x, id)
	if self:placeCheck(x) then return x end
	local best, room = nil, -1
	for i = -250, 250 do
		local px = i / 100
		local r = math.huge
		for _, k in ipairs(self:onPitch()) do
			if k.id ~= id and abs(k.pose.y - y) < baseball.tune.slotClear then r = math.min(r, abs(k.pose.x - px)) end
		end
		if (r > room + 1e-9 or (r > room - 1e-9 and abs(px - x) < abs(best - x) - 1e-9)) and self:placeCheck(px) then
			best, room = px, r
		end
	end
	return best
end

-- `side` stands the next kubb at `x` of its baseline. Returns true, or false and why.
function Game:placeKubb(side, x, id)
	local v = self.variant
	if v.phase ~= "place" then return false, "no kubb to place" end
	if side ~= v.wait then return false, "not your kubb" end
	if id ~= nil and id ~= v.place[1] then return false, "not that kubb" end
	local ok, why = self:placeCheck(x)
	if not ok then return false, why end
	local k = self.kubbs[table.remove(v.place, 1)]
	k.kind, k.half, k.established, k.thrown = "base", side, false, 0
	k.pose = { x = x, y = pitch.baseline[side], standing = true, angle = 0 }
	v.events = {}
	event(self, { kind = "joined", side = side, kubbs = { k.id } })
	if #v.place == 0 then v.phase, v.wait, v.place = "play", nil, nil end
	return true
end

-- ---------- innings ----------

function Game:_startTurn()
	local v = self.variant
	if v.phase == "throwoff" then
		self:_resetPitch()
	elseif v.phase == "play" then
		local n = self.turn + 1
		v.inning, v.half = (n + 1) // 2, n % 2 == 1 and "top" or "bottom"
		-- home's cell may hold a run already: the one the top's early king gave it
		v.strikes, v.halfRuns, v.halfBatons = 0, v.given or 0, 0
		v.given = nil
	end
	Base._startTurn(self)
	if v.phase == "throwoff" then self.batonsTotal, self.batonsLeft = 1, 1 end
end

-- The last inning, being played or over.
function Game:last()
	return self.variant.inning >= baseball.innings(self)
end

-- The half is over: why is "strikes", "batons", "early" (an early king) or "walkoff".
function Game:_endHalf(why)
	local v, att, def = self.variant, self.attacker, self.defender
	local box, runs = v.box, v.halfRuns
	local line = v.innings[att]
	line[#line + 1] = runs
	box[att].left = box[att].left + #self:fieldKubbs(def)
	if why == "strikes" then box[att].strikeouts = box[att].strikeouts + 1 end
	event(self, { kind = "half", side = att, runs = runs, why = why })
	local away, home = v.away, other(v.away)
	local lead = box[home].runs - box[away].runs
	if why == "walkoff" then return self:_finish(home, "walkoff") end
	if self:last() then
		if v.half == "top" then
			if lead > 0 and baseball.rulings.skipLast then
				-- home does not bat; a run the early king gave it is its cell all the same
				if v.given then
					local h = v.innings[home]
					h[#h + 1], v.given = v.given, nil
				end
				return self:_finish(home, "innings")
			end
		elseif lead ~= 0 then
			return self:_finish(lead > 0 and home or away, "innings")
		elseif box.A.kings ~= box.B.kings then
			return self:_finish(box.A.kings > box.B.kings and "A" or "B", "kings")
		else
			v.phase, v.throwoff = "throwoff", { round = 1 }
			event(self, { kind = "throwoff", round = 1 })
			return self:_startTurn()
		end
	end
	local left = self:_leftStanding(def)
	self:_startTurn()
	-- (the defender of the half just played throws next)
	if #left > 0 then v.phase, v.wait, v.place = "place", def, left end
end

function Game:_finish(winner, how)
	Base._finish(self, winner, how)
	local v = self.variant
	v.phase, v.wait, v.place = "over", nil, nil
	event(self, { kind = "final", winner = winner, how = how })
end

-- While a bat is being chosen it is the chooser who may resign, whoever turn 1 has.
function Game:resign(side, player)
	local v = self.variant
	v.events = {}
	if v.phase ~= "choose" then return Base.resign(self, side, player) end
	side = side or v.wait
	if side ~= v.wait then error("baseball: a team resigns on its own turn", 2) end
	self:_finish(other(side), "resigned")
end

-- ---------- the inkast ----------

-- A kubb that knocks the king over does not end the game: the king and everything it moved
-- go back, and the kubb is out for this round, thrown again or a penalty kubb as ever.
function Game:toss(o, player)
	self.variant.events = {}
	if not (o and o.kingToppled) then return Base.toss(self, o, player) end
	local k = self.kubbs[self.current]
	local rest = o.rest or k.pose
	-- clear of the king it knocked over, which stands again where it stood
	local kx, ky, x, y = self.king.pose.x, self.king.pose.y, rest.x, rest.y
	local room = pitch.kingSide + pitch.kubbLong
	local dx, dy = x - kx, y - ky
	local d = math.sqrt(dx * dx + dy * dy)
	if d < room then
		if d < 1e-6 then dx, dy, d = 1, 0, 1 end
		x, y = kx + dx / d * room, ky + dy / d * room
	end
	k.fouled = true   -- (the round's judgment reads it and clears it)
	return Base.toss(self, { rest = { x = x, y = y, standing = false, angle = rest.angle or 0 } }, player)
end

-- ---------- batons ----------

-- The first moment the baton itself struck one of `list` (o.batonT), or nil.
local function firstStruck(times, list)
	local t
	for _, k in ipairs(list) do
		local x = times and times[k.id]
		if x and (not t or x < t) then t = x end
	end
	return t
end

-- What the baton did, judged once it has all come to rest. Nothing is applied here.
-- Returns "void" | "early" | "king" | "rebound" | "hit" | "miss", why it is a strike, and
-- the lists { field, base, early } of kubb ids (early: kubbs that are stood up again).
--
-- A base counts only once the field is clear: knocked over in the throw that clears it, only
-- when the baton struck a field kubb before it struck any base (o.batonT); otherwise it is
-- stood up again. A king down before its turn is an early king, unless the same throw left
-- nothing of the defender's standing and the king was struck after the last of those kubbs
-- (o.touchT): a king on the rebound, which counts.
function Game:_read(o)
	local def = self.defender
	local king, down = o.kingToppled or false, {}
	for _, id in ipairs(o.toppled or {}) do
		if id == "king" then king = true else
			local k = self.kubbs[id]
			if not k or k.where ~= "pitch" then error("baseball: " .. tostring(id) .. " is not on the pitch", 3) end
			down[id] = true
		end
	end
	local got = { field = {}, base = {}, early = {}, why = nil }
	if o.illegal then return "void", "illegal", got end
	local kingShot = self:allDown(def)
	if kingShot then
		if king then return "king", nil, got end
		return "miss", "king", got
	end
	local field, bases = self:fieldKubbs(def), self:baseKubbs(def)
	local standing = 0
	for _, k in ipairs(field) do
		if not down[k.id] then standing = standing + 1 end
	end
	local basesCount = standing == 0
	if basesCount and #field > 0 then
		local tf, tb = firstStruck(o.batonT, field), firstStruck(o.batonT, bases)
		basesCount = tf ~= nil and (tb == nil or tf <= tb)
	end
	-- why a base down is stood up again: a field kubb still stands, or the baton struck a base
	-- before it struck a field kubb
	got.why = standing > 0 and "field" or "order"
	for _, id in ipairs(self.ids) do
		local k = self.kubbs[id]
		-- a kubb of the thrower's own end is stood up again and counts for nothing
		if down[id] and k.half == def then
			local list = k.kind == "field" and got.field or basesCount and got.base or got.early
			list[#list + 1] = id
		end
	end
	if king then
		-- everything left went down in this throw, and the king after the last of it
		local all = #got.early == 0
		local last = 0
		for _, list in ipairs { field, bases } do
			for _, k in ipairs(list) do
				local t = o.touchT and o.touchT[k.id]
				if not down[k.id] or not t then all = false elseif t > last then last = t end
			end
		end
		local tk = o.touchT and o.touchT.king
		if all and tk and tk > last then return "rebound", nil, got end
		return "early", nil, got
	end
	if #got.field + #got.base > 0 then return "hit", nil, got end
	return "miss", #got.early > 0 and "base" or "miss", got
end

-- What a legal throw moved without toppling stays where it came to rest, unless it left the
-- pitch (II.B.7), as in Kubb.
function Game:_applyMoved(o, kingDown)
	local down = {}
	for _, id in ipairs(o.toppled or {}) do down[id] = true end
	for id, p in pairs(o.moved or {}) do
		local piece = id == "king" and self.king or self.kubbs[id]
		if piece and not down[id] and (id == "king" and not kingDown or piece.where == "pitch")
			and pitch.onPitch(p.x, p.y) then
			piece.pose = { x = p.x, y = p.y, standing = true, angle = p.angle or piece.pose.angle or 0 }
		end
	end
end

function Game:throwBaton(o, player)
	local v = self.variant
	if self.phase ~= "batons" or (v.phase ~= "play" and v.phase ~= "throwoff") then
		error("baseball: not throwing batons now", 2)
	end
	o = o or {}
	local att, def = self.attacker, self.defender
	local pid = self:player(att, player)
	local what, why, got = self:_read(o)
	v.events = {}
	self.batonIndex, self.batonsLeft = self.batonIndex + 1, self.batonsLeft - 1
	-- The turn's record keeps Kubb's tokens, for core/match: "Z" is a throw whose every effect
	-- is put back. A king ends no game here, so it is never "K"; the score is in g.variant.
	local void = what == "void" or what == "early"
	local token = void and "Z" or (what == "king" or why == "king") and "="
		or (what == "hit" or what == "rebound") and tw.notation.hitToken(#got.field, #got.base, false) or "-"
	local at = {}
	for _, list in ipairs { got.field, got.base } do
		for _, id in ipairs(list) do
			local p = self.kubbs[id].pose
			at[#at + 1] = { x = p.x, y = p.y }
		end
	end
	self.sheet:baton(pid, token, at)
	if #got.early > 0 and not void then
		event(self, { kind = "returned", kubbs = got.early, why = got.why })
	end
	if not void then self:_applyMoved(o, what == "king" or what == "rebound") end

	if v.phase == "throwoff" then
		return self:_throwoff((what == "hit" or what == "rebound") and #got.base > 0)
	end

	local box = v.box[att]
	box.batons, v.halfBatons = box.batons + 1, v.halfBatons + 1
	if what == "early" then
		-- the other side's: a run and a king, in its own cell for this inning
		local theirs = v.box[def]
		theirs.runs, theirs.kings, box.early = theirs.runs + 1, theirs.kings + 1, box.early + 1
		if v.half == "top" then
			v.given = (v.given or 0) + 1
		else
			local line = v.innings[def]
			line[v.inning] = line[v.inning] + 1
		end
		self:_resetPitch()
		event(self, { kind = "early", side = att, to = def })
		return self:_endHalf("early")
	end
	if what == "hit" or what == "rebound" then
		for _, list in ipairs { got.field, got.base } do
			for _, id in ipairs(list) do
				self.kubbs[id].where = "hand"
				self.hand[def][#self.hand[def] + 1] = id
			end
		end
		box.hits = box.hits + 1
		if #got.field > 0 then event(self, { kind = "field", side = att, count = #got.field, kubbs = got.field }) end
		if #got.base > 0 then
			self:_score(#got.base)
			event(self, { kind = "run", side = att, count = #got.base, kubbs = got.base })
		end
	end
	if what == "king" or what == "rebound" then
		if what == "king" then box.hits = box.hits + 1 end
		box.kings = box.kings + 1
		self:_score(1)
		self:_resetPitch()
		if not baseball.rulings.strikesThroughKing then v.strikes = 0 end
		event(self, { kind = "king", side = att, rebound = what == "rebound" or nil })
	elseif what ~= "hit" then
		v.strikes = v.strikes + 1
		event(self, { kind = "strike", n = v.strikes, why = why })
	end

	-- exactly one thing happens next
	local home = other(v.away)
	if baseball.rulings.walkOff and att == home and self:unlimited()
		and v.box[home].runs > v.box[v.away].runs then
		return self:_endHalf("walkoff")
	end
	if v.strikes >= baseball.STRIKES then return self:_endHalf("strikes") end
	if self.batonsLeft <= 0 then
		if not self:unlimited() then return self:_endHalf("batons") end
		self.batonIndex, self.batonsLeft = 0, self.batonsTotal
		event(self, { kind = "refill" })
	end
end

function Game:_score(n)
	local v = self.variant
	v.halfRuns = v.halfRuns + n
	v.box[self.attacker].runs = v.box[self.attacker].runs + n
end

-- ---------- the throw-off ----------

-- One baton each at a full baseline, away first, home always replying. A hit beats a miss;
-- anything else is another round. The score does not change.
function Game:_throwoff(hit)
	local v, att = self.variant, self.attacker
	local t = v.throwoff
	t[att] = hit and "hit" or "miss"
	event(self, { kind = "throwoff", round = t.round, side = att, result = t[att] })
	if att ~= v.away then
		if t.A ~= t.B then return self:_finish(t.A == "hit" and "A" or "B", "throwoff") end
		v.throwoff = { round = t.round + 1 }
		event(self, { kind = "throwoff", round = t.round + 1 })
	end
	self:_startTurn()
end

tw.baseball = baseball
