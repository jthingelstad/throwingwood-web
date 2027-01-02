-- A race on a server (4.2.0; docs/SESSION.md "A race on a server"): one session plays the whole
-- race, and every app in it works out its own lane's throws alone and is told the rest.
--
-- The server's session (control { server = true }):
--   serve { now, most? }           what is due by itself: the computers' throws, the kubbs that land in
--                                  every lane, the marks and the close
--   serveAct { a, from, ctx, now } a person's throw, or their leaving, checked and played
--   serveGone { lane, now }        a person who has gone leaves
-- each gives `acts`, what happened in order: { a, lane, state, last, landing, events }. `state` is
-- the lane as it is after it, one text to be passed on as it is.
--
-- An app's (control { served = true, me }): `frame` gives its own throws alone in `actions`. Kubbs
-- land in its lane when they are due, before the server says so. `take { ... }` with each of the
-- server's acts puts the lane as the server has it; what this app did since is played again on it.
import "modes/speed/race"

local race = tw.speedRace
local Race, json = race.Race, tw.web.json
local floor, max, min, tointeger = math.floor, math.max, math.min, math.tointeger
local function int(v) return type(v) == "number" and tointeger(v) or nil end
local function done(rec) return rec.finish ~= nil or rec.out ~= nil end

-- ms the server waits, past its time, with what a person's own throw could still come before: a
-- kubb that lands in their lane, a mark. A throw on its way is played first when it was made first.
race.HOLD = 2000
-- ms a throw may say it was made before it arrived; one from longer ago counts as made then
race.LATE = 3000

-- ---------- a lane as a text ----------

function Race:laneText(L)
	return json.encode { lane = L, rec = self.race.rec[L], s = self.lanes[L]:snapshotTable() }
end

-- What the server says of an action it has played.
function Race:_told(a)
	local L = a.lane
	local o = { a = a, lane = L, events = self.events }
	if L then
		o.state, o.last = self:laneText(L), self.last and self.last[L] or nil
		o.landing = a.act == "land" and self.landings and self.landings[L] or nil
		if self:laneCpu(L) then
			local nx = self:_cpuKept(L)
			o.nextAt = nx and nx.type == "throw" and nx.t or nil
		end
	end
	return o
end

-- ---------- the server ----------

-- The next thing due by itself, and when the server plays it (ms since GO).
function Race:_serveNext()
	local rs = self.race
	if rs.phase == "over" then return nil end
	local best, when
	local function offer(a, at) if a and (not when or at < when) then best, when = a, at end end
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if self:laneCpu(L) then
			local a = self:laneNext(L, true)
			if a then offer(a, a.t) end
		elseif not done(rec) and not rs.closed then
			local a = self:landNext(L)
			-- (a swing at an open king puts its landing off: _landWaits)
			if a then offer(a, a.t + race.HOLD + (rec.open and race.KING_WAIT or 0)) end
			local T = rs.decided or rs.limit
			if rec.clock < T then offer({ type = "variant", act = "mark", lane = L, t = T }, T + race.HOLD) end
		end
	end
	if rs.phase == "photo" and rs.decided then
		local t = rs.decided + self.game.closeWait
		offer({ type = "variant", act = "close", t = t }, t)
	end
	return best, when
end

-- Everything due by o.now, `most` at a time (default 16): { acts, next, over }. next: ms since GO
-- when it is worth calling again.
function Race:serve(o)
	local now = int(o and o.now) or floor(o and o.now or 0)
	self:setClock(now)
	local acts = {}
	local a, at = self:_serveNext()
	while a and at <= now and #acts < (o.most or 16) do
		if a.type == "throw" then a = self:cpuNext(a.lane) end
		local r = self:apply(a)
		assert(r.ok, "serve: the race refused its own action: " .. tostring(r.why))
		acts[#acts + 1] = self:_told(a)
		a, at = self:_serveNext()
	end
	return { acts = acts, next = at, over = self.race.phase == "over" }
end

local function answer(self, acts, r)
	local _, at = self:_serveNext()
	return { ok = r.ok, why = r.why, refused = r.refused, acts = acts, next = at, over = self.race.phase == "over" }
end

-- A person's own action, from member o.from. Its time is their clock's: never later than now, nor
-- earlier than LATE before it, the lane's last baton or what has landed. The server says where its
-- kubbs go. Refused: nothing changed but what was due in the lane first, and `state` is the lane.
function Race:serveAct(o)
	local now = floor(o.now)
	self:setClock(now)
	local a, acts = race.copy(o.a), {}
	if type(a) ~= "table" then return answer(self, acts, { ok = false, refused = "engine", why = "not an action" }) end
	local leaves = a.type == "resign" or (a.type == "variant" and a.act == "leave")
	if a.type ~= "throw" and not leaves then
		return answer(self, acts, { ok = false, refused = "sender", why = "the server does that" })
	end
	local L = a.type == "resign" and a.side or a.lane
	local rec = type(L) == "string" and self.race.rec[L] or nil
	if not rec then return answer(self, acts, { ok = false, refused = "engine", why = "no such lane" }) end
	if a.type == "resign" then a = { type = "variant", act = "leave", lane = L, t = a.t } end
	local why = tw.web.trust.sender(self, a, o.from, o.ctx)
	if why then return answer(self, acts, { ok = false, refused = "sender", why = why }) end
	local t = max(min(int(a.t) or now, now), now - race.LATE)
	if a.type == "throw" then t = max(t, rec.known) end
	-- what was to land in the lane by then has landed, but for a kubb their app had not seen land
	-- (`seen`: how many had): that throw was at the pitch without it, and goes first
	local seen = int(a.seen)
	a.seen = nil
	while not done(rec) do
		local land = self:landNext(L)
		if not land or land.t > t then break end
		if seen and rec.landed >= seen and t - land.t <= race.KING_WAIT then break end
		assert(self:apply(land).ok, "serveAct: the race refused a landing")
		acts[#acts + 1] = self:_told(land)
		rec = self.race.rec[L]
	end
	a.t = max(t, rec.clock)
	if a.type == "throw" and self.game.stamp then self.game.stamp(self, L, a) end
	local r = tw.web.trust.apply(self, a, { from = o.from, ctx = o.ctx, check = true })
	if r.ok then acts[#acts + 1] = self:_told(a) end
	local out = answer(self, acts, r)
	if not r.ok then out.lane, out.state = L, self:laneText(L) end
	return out
end

-- The person of o.lane has gone: they leave, at the time that never makes them the winner of a race
-- every other lane was already out of (_goneProblem).
function Race:serveGone(o)
	local L, now = o.lane, floor(o.now)
	self:setClock(now)
	local rec = self.race.rec[L]
	if not rec or done(rec) or self:laneCpu(L) then
		return answer(self, {}, { ok = false, refused = "engine", why = "no person racing there" })
	end
	local a = { type = "variant", act = "leave", lane = L, t = max(rec.clock, 0, min(now, self.race.limit)) }
	if self:_goneProblem(L, a) then a.t = max(rec.clock, 0) end
	local r = self:apply(a)
	return answer(self, r.ok and { self:_told(a) } or {}, r)
end

-- ---------- an app ----------

-- This lane's own action, played here before the server has said so.
function Race:_ahead(a)
	local L = a.lane
	local q = self.ahead or {}
	self.ahead = q
	a = race.copy(a)
	a.seen = nil
	q[#q + 1] = { a = a, batons = self.race.rec[L].batons, h = tw.web.session.fnv(self:laneText(L)) }
end

local function sameKind(x, a, rec)
	if x.a.type ~= a.type or x.a.act ~= a.act then return false end
	return a.type ~= "throw" or x.batons == rec.batons
end

function Race:_put(L, d)
	local old = self.lanes[L]
	local live = L == self.mine and old.ts or nil
	local s = tw.web.session.restore(json.encode(d.s), nil, nil)
	self.race.rec[L] = d.rec
	self._arrivals = nil
	self:_setLane(L, s)
	-- the person's aim is theirs, unless it was for another throw
	if live and s.throws == old.throws then tw.web.throw.carryAim(s.ts, live) end
end

-- One of the server's acts, or (`reset`) a lane as it is with nothing of this app's to come: after a
-- refusal. Returns { ok, changed }: changed, the lane is not what this app had. While this app's own
-- throw is being worked out it waits (`held`), and is taken when the throw is done.
function Race:take(o)
	if self.slicing then
		self.inbox = self.inbox or {}
		self.inbox[#self.inbox + 1] = o
		return { ok = true, held = true }
	end
	local a, L = o.a, o.lane
	local changed = true
	if L == nil then
		local r = self:apply(a)
		return { ok = r.ok, why = r.why, changed = r.ok, need = self:need() }
	end
	local d = json.decode(o.state)
	assert(d.lane == L and self.lanes[L], "take: no such lane")
	self.last, self.landings, self.nextAts = self.last or {}, self.landings or {}, self.nextAts or {}
	if L == self.mine then
		local q = not o.reset and self.ahead or {}
		self.ahead = q
		local at
		if a then for i, x in ipairs(q) do if sameKind(x, a, d.rec) then at = i break end end end
		local x = at and table.remove(q, at) or nil
		if at == 1 and x.h == tw.web.session.fnv(o.state) then
			changed = false
		else
			self:_put(L, d)
			-- what this app has done since, on the lane as the server has it
			self.ahead = {}
			for _, y in ipairs(q) do
				local b = y.a
				if b.type == "throw" and self.game.stamp then self.game.stamp(self, L, b) end
				if self:apply(b).ok then self:_ahead(b) end
			end
		end
	else
		self:_put(L, d)
		self.nextAts[L] = o.nextAt
	end
	if changed then
		if o.last and not (self.ahead and #self.ahead > 0 and L == self.mine) then self.last[L] = o.last end
		if o.landing then self.landings[L] = o.landing end
		self:_decide()
	end
	self.events = changed and o.events or {}
	return { ok = true, changed = changed, need = self:need() }
end

-- What came while this app's own throw was being worked out.
function Race:_takeHeld()
	local list = self.inbox
	self.inbox = nil
	for _, o in ipairs(list or {}) do self:take(o) end
end
