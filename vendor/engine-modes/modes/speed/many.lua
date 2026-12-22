-- Speed Kubb's second game (4.0.8; docs/notes/races.md "Kubb 99"): up to eight lanes race at
-- once, and the kubbs a lane knocks down land on its rivals. The id is `many`; the name
-- the players see is MANY.name, here only ("Kubb 99" is a working title).
--
-- Every lane races King Race's lane (five baseline kubbs, then the king, endless batons
-- from the baseline). What is added, every number in RULES:
--   - a throw that knocks k base kubbs down is worth k times the pressure; that first
--     cancels as many of the kubbs waiting for its lane, and the rest go to one rival,
--     landing `delay` later (the pressure is a stronger shield as well as a stronger attack);
--   - a clear (the five, then the king) sends `clearSend` more, heals a crack and sets the
--     lane's pitch up fresh (the lane's next round: a new match of its own);
--   - after every baton up to `landMax` of the kubbs waiting land: each stands one of the
--     lane's knocked base kubbs back up, or on a full baseline cracks it (never before
--     `grace`); `cracksOut` cracks, or a king down early, and the lane is out;
--   - the last lane in wins; at the limit, the fewest cracks, then the fewest standing.
--
-- Lanes stay apart: a throw action carries `to` (the rival its kubbs go to, drawn from the
-- seed among the lanes its sender saw still in) and `got` (every kubb sent to its lane that
-- its sender had seen land by then). What lands on a lane is a function of its own actions,
-- so every order of the log gives one state, and no history is kept. Whether every `got`
-- was honest is a function of the whole log (Race:manyProblem), for the end check.
import "core/autothrow"

local autothrow = tw.autothrow
local floor, max, min, tointeger = math.floor, math.max, math.min, math.tointeger
local function int(v) return type(v) == "number" and tointeger(v) or nil end

local RULES = {
	limit = 600000,        -- 10 minutes; the pressure ends a game in about three
	landMax = 2,           -- kubbs that land on one baton at most
	delay = 1500,          -- ms a kubb sent is in the air
	grace = 20000,         -- no crack before this (ms since GO)
	cracksOut = 3,         -- cracks that put a lane out
	clearSend = 2,         -- kubbs a clear sends, before the pressure
	healOnClear = 1,       -- cracks a clear heals
	pressureFrom = 90000,  -- the pressure is 2 from here...
	pressureStep = 60000,  -- ...and one more every this
	-- a person's kubbs go to another person this often, when one is in. 0: a rival at random.
	-- At 0.5 (the study's) three Beginner-level people among five Beginner computers won 22% of
	-- 50 games against an even 38%, and 37% of the kubbs that hit a person came from a person,
	-- against 28% at random; at 0 they won 33% of 60 (2026-12-22).
	preferPeople = 0,
	sheetKeep = 0,         -- batons a lane's score sheet keeps (it is never written out)
	-- the end check's lower bound on `got`: a throw counts every kubb due this long before it
	-- whose sender's throw is earlier in the log (a news line slower than this is too slow to
	-- play on; the late limit for a throw's stamp is the same 20 s)
	lag = 20000,
	TARGET_PURPOSE = 9,    -- mix(seed, 9, lane * 4096 + batons): the rival drawn
}

local MANY = {}

-- What every kubb sent is multiplied by at t (ms since GO).
local function pressure(t)
	if t < RULES.pressureFrom then return 1 end
	return 2 + (t - RULES.pressureFrom) // RULES.pressureStep
end
MANY.pressure = pressure

local function indexOf(r, L)
	for i, x in ipairs(r.race.lanes) do if x == L then return i end end
end

-- A lane's attacks, kept flat in its record to keep the snapshot small: { to, at, n, to, at, n, ... }.
local function eachHit(rec)
	local h, i = rec.hits, -2
	return function()
		i = i + 3
		if h[i] == nil then return nil end
		return h[i], h[i + 1], h[i + 2]
	end
end
MANY.eachHit = eachHit

local function isDone(rec) return rec.finish ~= nil or rec.out ~= nil end

-- Kubbs sent to lane L that are due by t, from the records this client holds.
local function dueTo(r, L, t)
	local n = 0
	for _, K in ipairs(r.race.lanes) do
		if K ~= L then
			for to, at, k in eachHit(r.race.rec[K]) do
				if to == L and at <= t then n = n + k end
			end
		end
	end
	return n
end
MANY.dueTo = dueTo

function MANY.initRec(rec)
	rec.cracks, rec.got, rec.cancelled, rec.landed, rec.sent, rec.clears, rec.base = 0, 0, 0, 0, 0, 0, 0
	rec.hits = {}
end
MANY.recFields = { cracks = "int", got = "int", cancelled = "int", landed = "int", sent = "int", clears = "int",
	base = "int", hits = "table" }

function MANY.recProblem(rs, L, rec, isLane)
	if rec.cracks < 0 or rec.cracks > RULES.cracksOut then return "cracks" end
	if (rec.out == "cracked") ~= (rec.cracks >= RULES.cracksOut) then return "cracks" end
	if rec.got < rec.cancelled + rec.landed or rec.cancelled < 0 or rec.landed < 0 then return "kubbs taken" end
	if rec.base < 0 or rec.base > rec.batons or rec.clears < 0 then return "rounds" end
	local sent, last = 0, -1
	local count = 0
	for i in pairs(rec.hits) do
		if int(i) == nil or i < 1 then return "hits" end
		count = count + 1
	end
	if count % 3 ~= 0 or (count > 0 and rec.hits[count] == nil) then return "hits" end
	for to, at, n in eachHit(rec) do
		if not isLane[to] or to == L or int(at) == nil or int(n) == nil or n < 1 or at < last then return "hits" end
		last, sent = at, sent + n
	end
	if sent ~= rec.sent then return "kubbs sent" end
	return nil
end

-- The race fields of lane L's throw a (a.t set): the rival and the kubbs it has seen land.
function MANY.stamp(r, L, a)
	local rs = r.race
	local rec = rs.rec[L]
	a.got = max(rec.got, dueTo(r, L, a.t))
	local rng = autothrow.rng(tw.web.session.mix(r.seed, RULES.TARGET_PURPOSE, indexOf(r, L) * 4096 + rec.batons))
	local live, people = {}, {}
	for _, K in ipairs(rs.lanes) do
		if K ~= L and not isDone(rs.rec[K]) then
			live[#live + 1] = K
			if not r:laneCpu(K) then people[#people + 1] = K end
		end
	end
	local u, v = rng.next(), rng.next()
	local from = live
	if not r:laneCpu(L) and #people > 0 and u < RULES.preferPeople then from = people end
	a.to = #from > 0 and from[floor(v * #from) + 1] or nil
end

function MANY.actProblem(r, L, a)
	local rec = r.race.rec[L]
	local got = int(a.got)
	if got == nil or got < rec.got or got > rec.got + 1000 then return "kubbs taken" end
	if a.to ~= nil and (not r.race.rec[a.to] or a.to == L) then return "no such rival" end
	-- no rival only when none is still in: a lane out stays out, and the sender knew at most
	-- what the log before this throw says, so a lane in now was in for it too (a `to` naming
	-- a lane whose going out it had not heard of yet is fine)
	if a.to == nil then
		for _, K in ipairs(r.race.lanes) do
			if K ~= L and not isDone(r.race.rec[K]) then return "no rival named" end
		end
	end
	return nil
end

-- Stand up to n of lane session s's knocked base kubbs where they first stood (the lane's
-- match only: the race sets its throw up again). Returns how many stood.
local function standUp(s, n, home)
	local g = s.m.game
	local stood = 0
	while stood < n do
		local id = g.hand.B[1]
		if not id or g.phase == "over" then break end
		table.remove(g.hand.B, 1)
		-- it no longer lies on the pitch: out of the debris, its lying pose with it
		local d = s.m.debris
		if d then
			for i = #d.list, 1, -1 do if d.list[i].id == id then table.remove(d.list, i) end end
			if d.exact then d.exact[id] = nil end
		end
		local k = g.kubbs[id]
		local p = home[id]
		k.where = "pitch"
		k.pose = { x = p.x, y = p.y, standing = true, angle = p.angle or 0 }
		stood = stood + 1
	end
	return stood
end

-- Where lane L's base kubbs stand when its pitch is set up (from a fresh round's match;
-- the same in every round). Kept on the race, never saved.
local function homes(r, L)
	r._homes = r._homes or {}
	if not r._homes[L] then
		local race, session = tw.speedRace, tw.web.session
		local s = session.new(race.laneOptions(r.game, r.opts, r.seats, indexOf(r, L), nil))
		local h = {}
		for _, k in ipairs(s.m.game:baseKubbs("B")) do
			h[k.id] = { x = k.pose.x, y = k.pose.y, angle = k.pose.angle }
		end
		r._homes[L] = h
	end
	return r._homes[L]
end

-- A piece's exact pose that is only where it was set up (standing, square, never moved) says
-- nothing the match's pose does not: a fresh lane has none. They are dropped after every
-- throw (and the lane restored from what is left), which keeps eight lanes well inside the
-- pitch's 64 KB snapshot. Every client does the same, so every client has the same lane.
local function untouched(e, k)
	if type(e) ~= "table" or type(k) ~= "table" or k.where ~= "pitch" then return false end
	local p = k.pose
	if not (p and p.standing and (p.angle or 0) == 0 and not p.lean) then return false end
	local sa = e.seatAnchor
	return e.standing == true and e.x == p.x and e.y == p.y and e.ex == p.x and e.ey == p.y
		and e.qw == 1 and e.qx == 0 and e.qy == 0 and e.qz == 0
		and type(sa) == "table" and sa.x == p.x and sa.y == p.y and sa.z == 0
		and next(e, nil) ~= nil and e.stacked == nil and e.lean == nil
end
local function compact(r, L)
	local json, session = tw.web.json, tw.web.session
	local s = r.lanes[L]
	local d = json.decode(s:snapshot())
	local ex = d.save and d.save.debris and d.save.debris.exact
	if type(ex) ~= "table" then return end
	local kubbs, dropped = d.save.game.kubbs, false
	for id, e in pairs(ex) do
		local k = kubbs[id] or (id == "king" and d.save.game.king and { where = "pitch", pose = d.save.game.king.pose })
		if k and untouched(e, k) then ex[id] = nil; dropped = true end
	end
	if dropped then r:_setLane(L, session.restore(json.encode(d), nil, nil)) end
end

-- After lane L's throw a at t (the race has recorded it): kubbs sent, a clear, kubbs landed.
function MANY.record(r, L, t, before, a)
	local race, session = tw.speedRace, tw.web.session
	local rs = r.race
	local rec, s = rs.rec[L], r.lanes[L]
	local ev = {}
	rec.got = int(a.got) or rec.got
	if rec.out then return ev end -- a king down early: out, nothing sent
	local g = s.m.game
	local cleared = g.phase == "over" and g.how == "king"
	local k = max(0, r.game.progress(s) - before.progress)
	local send = (cleared and RULES.clearSend or k) * pressure(t)
	local waiting = rec.got - rec.cancelled - rec.landed
	local cancel = min(waiting, send)
	if cancel > 0 then
		rec.cancelled = rec.cancelled + cancel
		send = send - cancel
		ev[#ev + 1] = { kind = "cancel", lane = L, n = cancel }
	end
	if send > 0 and a.to ~= nil then
		local at = t + RULES.delay
		local h = rec.hits
		h[#h + 1], h[#h + 2], h[#h + 3] = a.to, at, send
		rec.sent = rec.sent + send
		ev[#ev + 1] = { kind = "attack", from = L, to = a.to, n = send, at = at }
	end
	if cleared then
		-- a fresh pitch: the lane's next round, a match of its own
		rec.clears = rec.clears + 1
		rec.cracks = max(0, rec.cracks - RULES.healOnClear)
		rec.base = rec.batons
		r:_setLane(L, session.new(race.laneOptions(r.game, r.opts, r.seats, indexOf(r, L), rec)))
		s = r.lanes[L]
		ev[#ev + 1] = { kind = "clear", lane = L, clears = rec.clears }
	end
	waiting = rec.got - rec.cancelled - rec.landed
	local n = min(waiting, RULES.landMax)
	if n > 0 then
		local stood = standUp(s, n, homes(r, L))
		local cracked = t >= RULES.grace and n - stood or 0
		rec.landed = rec.landed + n
		rec.cracks = min(RULES.cracksOut, rec.cracks + cracked)
		if stood > 0 then r:_setLane(L, session.restore(s:snapshot(), nil, nil)) end
		ev[#ev + 1] = { kind = "land", lane = L, n = n, stood = stood, cracked = cracked }
		if rec.cracks >= RULES.cracksOut then
			rec.out, rec.outAt = "cracked", t
			ev[#ev + 1] = { kind = "cracked", lane = L }
		end
	end
	s = r.lanes[L]
	rec.down, rec.open = r.game.progress(s), r.game.open(s)
	-- a lane's score sheet is never written out (a race has no notation file): only its last
	-- batons are kept, so eight lanes stay well inside the pitch's 64 KB snapshot
	local sheet = s.m.game.sheet
	local cur = sheet and sheet.current
	if cur and #cur.batons > RULES.sheetKeep then
		local keep = {}
		for i = #cur.batons - RULES.sheetKeep + 1, #cur.batons do keep[#keep + 1] = cur.batons[i] end
		cur.batons = keep
	end
	compact(r, L)
	return ev
end

-- Lanes still in at the limit: the fewest cracks, then the fewest kubbs standing.
function MANY.liveKey(rec) return rec.cracks, -rec.down end

-- Who sent each kubb that reached lane L, in the order they reach it (by `at`, then the
-- sender's lane), as far as this client knows: { { from, at }, ... }.
local function arrivals(r, L)
	local list = {}
	for _, K in ipairs(r.race.lanes) do
		if K ~= L then
			for to, at, n in eachHit(r.race.rec[K]) do
				if to == L then for _ = 1, n do list[#list + 1] = { from = K, at = at } end end
			end
		end
	end
	table.sort(list, function(x, y) if x.at ~= y.at then return x.at < y.at end return x.from < y.from end)
	return list
end

-- The check a replay and a live peer make of a throw (Race:raceCheck): its `got` is no more
-- than had been sent to its lane by its time in the race as it stands. A client counts only
-- kubbs whose sender's action it has, and the log has that action before this one, so an
-- honest `got` always passes, in the log's order; an invented one does not.
-- (4.0.8) At the end (`ending`: a replay, never a live peer) it is also no less than every
-- kubb due RULES.lag before the throw: a sender who claims not to have heard of them.
function MANY.checkProblem(r, L, a, ending)
	local got = int(a.got)
	if got and got > dueTo(r, L, a.t) then return "got: more kubbs than were sent to the lane" end
	local t = int(a.t)
	if ending and got and t and got < dueTo(r, L, t - RULES.lag) then
		return "got: kubbs due " .. (RULES.lag // 1000) .. " s before the throw not counted"
	end
	return nil
end

-- Whether every lane's `got` is what the whole log says it saw: no more than was due at
-- its throw (checked by replaying the races' records), nil when so. For the end check;
-- a client never refuses on it (a lane's news can come late).
function MANY.gotProblem(r)
	for _, L in ipairs(r.race.lanes) do
		local rec = r.race.rec[L]
		if rec.got > dueTo(r, L, rec.clock) then return "lane " .. L .. " took kubbs not yet sent to it" end
	end
	return nil
end

function MANY.view(r, v)
	local rs = r.race
	local now = r.clock or 0
	local attacks = {}
	for _, K in ipairs(rs.lanes) do
		for to, at, n in eachHit(rs.rec[K]) do attacks[#attacks + 1] = { from = K, to = to, n = n, at = at } end
	end
	table.sort(attacks, function(x, y) if x.at ~= y.at then return x.at < y.at end return x.from < y.from end)
	local nextP
	if now < RULES.pressureFrom then nextP = RULES.pressureFrom
	else nextP = RULES.pressureFrom + ((now - RULES.pressureFrom) // RULES.pressureStep + 1) * RULES.pressureStep end
	v.many = { name = MANY.name, pressure = pressure(max(0, now)), pressureNext = nextP < rs.limit and nextP or nil,
		graceUntil = RULES.grace, cracksOut = RULES.cracksOut, landMax = RULES.landMax, delay = RULES.delay,
		attacks = attacks }
	local ko = {}
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if rec.out == "cracked" then
			-- the kubb that cracked it last: the last it took
			local list = arrivals(r, L)
			local last = list[rec.cancelled + rec.landed]
			if last then ko[last.from] = (ko[last.from] or 0) + 1; v.lanes[L].by = last.from end
		end
	end
	for _, L in ipairs(rs.lanes) do
		local rec, lv = rs.rec[L], v.lanes[L]
		local sentTo = 0
		for _, K in ipairs(rs.lanes) do
			if K ~= L then for to, _, n in eachHit(rs.rec[K]) do if to == L then sentTo = sentTo + n end end end
		end
		local inFlight = 0
		for _, K in ipairs(rs.lanes) do
			if K ~= L then
				for to, at, n in eachHit(rs.rec[K]) do if to == L and at > now then inFlight = inFlight + n end end
			end
		end
		lv.cracks, lv.clears, lv.round, lv.sent, lv.ko = rec.cracks, rec.clears, rec.clears, rec.sent, ko[L] or 0
		lv.incoming = isDone(rec) and 0 or max(0, sentTo - rec.cancelled - rec.landed)
		lv.inFlight = isDone(rec) and 0 or inFlight
		-- (4.0.8) when it went out, and its place: a lane out is behind every lane still in and
		-- every lane that went out after it (lanes out at the same moment share a place); the
		-- winner is first once the race is over
		lv.outAt = rec.outAt
		if rec.out then
			local ahead = 0
			for _, K in ipairs(rs.lanes) do
				local o = rs.rec[K]
				if K ~= L and (not o.out or o.outAt > rec.outAt) then ahead = ahead + 1 end
			end
			lv.place = ahead + 1
		elseif rs.phase == "over" and rs.winner == L then
			lv.place = 1
		end
	end
end

function MANY.lines(r)
	local rs, out = r.race, {}
	for i, L in ipairs(rs.order or rs.lanes) do
		local rec, name = rs.rec[L], r.lanes[L].opts.teams.A.players[1].name
		local what
		if rec.out == "early" then what = "king down early"
		elseif rec.out == "left" then what = "left"
		elseif rec.out == "cracked" then what = "out at " .. MANY.clockText(rec.outAt)
		elseif i == 1 and rs.winner == L then what = "last one in"
		else what = rec.cracks .. " cracks" end
		out[i] = i .. ". " .. name .. "  " .. what
	end
	return out
end

-- The rest is King Race's lane (modes/speed/mode.lua fills it in: progress, open, left,
-- standingIds, downIds, downList, pace, clockText, countdown, closeWait, knownGrace, kubbs).
MANY.id, MANY.name, MANY.title, MANY.limit = "many", "Kubb 99", "Kubb 99", RULES.limit
MANY.RULES = RULES
-- a clear is not a finish: the lane's match is over only for the moment the race sets it up again
function MANY.result(s)
	local g = s.m.game
	if g.phase ~= "over" or g.how == "king" then return nil end
	return "out"
end
function MANY.laneVariant(vo, L, round)
	return { game = "many", lane = L, round = (round and round > 0) and round or nil }
end

tw.speedMany = MANY
