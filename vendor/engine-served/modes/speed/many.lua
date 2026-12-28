-- Speed Kubb's second game (4.0.8, its rules made again in 4.0.9; docs/notes/races.md
-- "Kubb 99"): up to twelve lanes race at once, and the kubbs a lane knocks down land on its
-- rivals. The id is `many`; the name the players see is MANY.name, here only ("Kubb 99" is a
-- working title).
--
-- Every lane is King Race's (five baseline kubbs, then the king, endless batons from the
-- baseline), with a field. What is added, every number in RULES:
--   - a kubb sent to a lane lands standing in its field, between the middle line and the far
--     baseline, at a spot drawn from the seed. As in Kubb the field goes first: a base kubb
--     struck while a field kubb stands is stood up again and worth nothing (II.B.4a), and the
--     king is open only when all are down;
--   - every kubb a throw knocks down, field or base, is worth one times the pressure; that
--     first cancels as many of the kubbs waiting for its lane, and the rest go to one rival,
--     landing `delay` later (the pressure is a stronger shield as well as a stronger attack);
--   - a clear (field, the five, then the king) sends `clearSend` times the pressure, heals a
--     crack and sets the lane's pitch up fresh (the lane's next round: a new match of its own);
--   - (4.2.0, rules 5) a kubb lands when it is due, whether its lane throws or not: one at a
--     time, `landEvery` apart shared by `landMax`, and never while the lane's own baton is in
--     flight. The field holds `fieldMax`; one more and the lane cracks (never before `grace`),
--     and the crack sweeps the field (`crackSweeps`). `cracksOut` cracks, or a king down early,
--     and the lane is out;
--   - the last lane in wins; at the limit, the fewest cracks, then the fewest standing.
--
-- Lanes stay apart: a throw action carries `to` (the rival its kubbs go to, drawn from the
-- seed among the lanes its sender saw still in) and `got` (every kubb sent to its lane that
-- its sender knew to be due by then), and each landing is an action of its lane too, `land`,
-- with the same `got`. What lands on a lane is a function of its own actions,
-- so every order of the log gives one state, and no history is kept. Whether every `got`
-- was honest is a function of the whole log (Race:manyProblem), for the end check. Who sent
-- a kubb that landed is read from every lane's record (MANY.view), never kept in a lane's.
import "core/autothrow"
import "core/pitch"

local autothrow = tw.autothrow
local floor, max, min, tointeger = math.floor, math.max, math.min, math.tointeger
local function int(v) return type(v) == "number" and tointeger(v) or nil end

local RULES = {
	limit = 600000,        -- 10 minutes; the pressure ends a game in about four and a half
	-- (rules 5) the ms from one landing to the lane's next is landEvery shared by landMax and
	-- landRise more for each step of the pressure: 5 s, then 3.3, 2.5, 2... Simulated with the
	-- throws of 320 real-physics games, eight lanes last about as long as under rules 4
	-- (medians 270 s Beginner, 270 Club, 310 Pro), and a lane that never throws is out at 2:50
	landEvery = 10000,
	landMax = 2,
	landRise = 1,
	fieldMax = 5,          -- kubbs a lane's field holds: one more cracks it
	crackSweeps = true,    -- a crack takes the lane's field kubbs away (never the last crack)
	fieldWorth = 1,        -- what a field kubb knocked down is worth, before the pressure
	baseWorth = 1,         -- and a base kubb
	-- where a kubb lands (m, the lane's frame: the thrower at y = 0, the king at 4, the far
	-- baseline at 8), and how far from the middle of what is there already: only so far that
	-- nothing overlaps or starts a throw touching. Kubbs are never spread out nor lined up:
	-- the lines a baton takes two of come by chance, and the area's size says how often
	spot = { x = 0.6, near = 5.0, far = 6.2, king = 0.6, kubb = 0.11, lying = 0.22, tries = 64 },
	delay = 1500,          -- ms a kubb sent is in the air
	grace = 20000,         -- no crack before this (ms since GO)
	cracksOut = 3,         -- cracks that put a lane out
	clearSend = 2,         -- kubbs a clear sends, before the pressure
	healOnClear = 1,       -- cracks a clear heals
	pressureFrom = 45000,  -- the pressure is 2 from here...
	pressureStep = 30000,  -- ...and one more every this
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
	-- (4.0.14) and where one device played every lane, how far its log may be out of the order
	-- of the throws' times: a frame plays a stalled page's throws in order, and a computer's
	-- waits at most race.AHEAD.hold for its world
	settle = 5000,
	TARGET_PURPOSE = 9,    -- mix(seed, 9, lane * 4096 + batons): the rival drawn
	SPOT_PURPOSE = 10,     -- mix(seed, 10, lane * 4096 + the kubb's number): where it lands
}

local MANY = {}

-- What every kubb sent is multiplied by at t (ms since GO).
local function pressure(t)
	if t < RULES.pressureFrom then return 1 end
	return 2 + (t - RULES.pressureFrom) // RULES.pressureStep
end
MANY.pressure = pressure

-- The ms from a landing at t to the soonest the lane's next kubb may land.
local function landGap(t) return RULES.landEvery // (RULES.landMax + RULES.landRise * (pressure(t) - 1)) end
MANY.landGap = landGap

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

-- The kubbs standing in a lane's field, oldest first, flat in its record too: { id, n, at, ... }.
-- n: the kubb was the lane's nth to be cancelled or to land, which says whose it was
-- (arrivals); at: when it landed, ms since GO.
local function eachField(rec)
	local f, i = rec.field, -2
	return function()
		i = i + 3
		if f[i] == nil then return nil end
		return f[i], f[i + 1], f[i + 2]
	end
end
MANY.eachField = eachField
function MANY.fieldCount(rec) return #rec.field // 3 end

local KUBBS = #tw.pitch.baseX -- the base kubbs of a lane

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
	rec.taken, rec.most, rec.landAt = 0, 0, 0
	rec.hits, rec.field = {}, {}
end
MANY.recFields = { cracks = "int", got = "int", cancelled = "int", landed = "int", sent = "int", clears = "int",
	base = "int", hits = "table", field = "table",
	-- for the facts: every crack it took, healed or not, and the most kubbs one baton took
	taken = "int", most = "int",
	-- (rules 5) when its last kubb landed, 0 before the first
	landAt = "int" }

function MANY.recProblem(rs, L, rec, isLane)
	if rec.cracks < 0 or rec.cracks > RULES.cracksOut then return "cracks" end
	if (rec.out == "cracked") ~= (rec.cracks >= RULES.cracksOut) then return "cracks" end
	if rec.got < rec.cancelled + rec.landed or rec.cancelled < 0 or rec.landed < 0 then return "kubbs taken" end
	if rec.landAt < 0 or rec.landAt > max(rec.clock, 0) or (rec.landAt > 0) ~= (rec.landed > 0) then return "landings" end
	local held = MANY.fieldCount(rec)
	if #rec.field % 3 ~= 0 or held > RULES.fieldMax then return "field" end
	local n0, seen = 0, {}
	for id, n, at in eachField(rec) do
		if type(id) ~= "string" or seen[id] or int(n) == nil or int(at) == nil or n <= n0 or at < 0
			or n > rec.cancelled + rec.landed then
			return "field"
		end
		n0, seen[id] = n, true
	end
	if rec.base < 0 or rec.base > rec.batons or rec.clears < 0 then return "rounds" end
	-- a crack that has gone was healed by a clear, and each had a full field and one more land
	local healed = rec.taken - rec.cracks
	local each = RULES.crackSweeps and RULES.fieldMax + 1 or 1
	if healed < 0 or healed > rec.clears * RULES.healOnClear or rec.taken * each > rec.landed then return "cracks taken" end
	-- the most one baton took: no more than there were to take, and enough of them for the
	-- base kubbs that are down (a baton that felled the king early counts for nothing)
	local bases = rec.clears * KUBBS + (int(rec.down) or 0)
	local swept = RULES.crackSweeps and (rec.taken - (rec.out == "cracked" and 1 or 0)) * RULES.fieldMax or 0
	local fields = rec.landed - rec.taken - swept - held
	if rec.most < 0 or rec.most > min(KUBBS + RULES.fieldMax, bases + max(0, fields))
		or (rec.out ~= "early" and bases > rec.most * (int(rec.batons) or 0)) then
		return "kubbs one baton took"
	end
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

-- The rival the seed gives lane L's next throw, among the lanes in. `also`: a lane counted as
-- in though it is out (checkProblem). nil when no rival is in.
local function rivalOf(r, L, also)
	local rs = r.race
	local rec = rs.rec[L]
	local rng = autothrow.rng(tw.web.session.mix(r.seed, RULES.TARGET_PURPOSE, indexOf(r, L) * 4096 + rec.batons))
	local live, people = {}, {}
	for _, K in ipairs(rs.lanes) do
		if K ~= L and (K == also or not isDone(rs.rec[K])) then
			live[#live + 1] = K
			if not r:laneCpu(K) then people[#people + 1] = K end
		end
	end
	local u, v = rng.next(), rng.next()
	local from = live
	if not r:laneCpu(L) and #people > 0 and u < RULES.preferPeople then from = people end
	return #from > 0 and from[floor(v * #from) + 1] or nil
end

-- The race fields of lane L's throw a (a.t set): the rival and the kubbs it has seen land.
function MANY.landGot(r, L, t) return max(r.race.rec[L].got, dueTo(r, L, t)) end
function MANY.stamp(r, L, a)
	a.got = MANY.landGot(r, L, a.t)
	a.to = rivalOf(r, L)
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

-- ---------- the field ----------

-- The kubbs a lane's field is made of: a6, a7, ... beside the ten of a pitch (core/rules, its
-- ids and session/shape's), in B's hand until they land. They are the only field kubbs a lane
-- ever has, so a base kubb knocked down never comes back.
MANY.spareKubbs = RULES.fieldMax
local BASE = #tw.pitch.baseX
local function spare(id)
	local i = type(id) == "string" and tonumber(id:match("^a(%d+)$")) or 0
	return i > BASE
end
function MANY.addSpares(g)
	for i = BASE + 1, BASE + MANY.spareKubbs do
		local id = "a" .. i
		g.kubbs[id] = { id = id, kind = "field", half = "B", where = "hand",
			pose = { x = 0, y = 0, standing = false, angle = 0 }, thrown = 0, established = false }
		g.ids[#g.ids + 1] = id
		g.hand.B[#g.hand.B + 1] = id
	end
end

-- Where lane L's kubb number n lands: drawn from the seed until it is clear of everything on
-- the lane, standing or lying (the clearest of the draws should none be).
local function spotFor(r, L, s, n)
	local sp, g = RULES.spot, s.m.game
	local near = { { g.king.pose.x, g.king.pose.y, sp.king } }
	for _, k in ipairs(g:onPitch()) do near[#near + 1] = { k.pose.x, k.pose.y, sp.kubb } end
	for _, d in ipairs(s.m.debris and s.m.debris.list or {}) do near[#near + 1] = { d.x, d.y, sp.lying } end
	local rng = autothrow.rng(tw.web.session.mix(r.seed, RULES.SPOT_PURPOSE, indexOf(r, L) * 4096 + n))
	local bx, by, best
	for _ = 1, sp.tries do
		-- whole millimetres
		local x = floor((2 * rng.next() - 1) * sp.x * 1000 + 0.5) / 1000
		local y = floor((sp.near + (sp.far - sp.near) * rng.next()) * 1000 + 0.5) / 1000
		local room = math.huge
		for _, o in ipairs(near) do room = min(room, math.sqrt((x - o[1]) ^ 2 + (y - o[2]) ^ 2) - o[3]) end
		if not best or room > best then bx, by, best = x, y, room end
		if room >= 0 then break end
	end
	return bx, by
end

-- Stand a spare up in lane session s's field at x, y (the lane's match only: the race sets
-- its throw up again). Returns its id.
local function stand(s, x, y)
	local g, d = s.m.game, s.m.debris
	for i, id in ipairs(g.hand.B) do
		if spare(id) then
			table.remove(g.hand.B, i)
			-- it no longer lies on the pitch: out of the debris, its lying pose with it, and
			-- what it may have propped is settled (core/match.settleStanding)
			for j = d and #d.list or 0, 1, -1 do
				if d.list[j].id == id then table.remove(d.list, j); d.settle = true end
			end
			if d and d.exact then d.exact[id] = nil end
			local k = g.kubbs[id]
			k.where, k.pose = "pitch", { x = x, y = y, standing = true, angle = 0 }
			return id
		end
	end
	error("many: no kubb left to stand in the field")
end

-- Take every field kubb off lane session s's pitch (a crack).
local function sweep(s, rec)
	local g, d = s.m.game, s.m.debris
	for id in eachField(rec) do
		g.kubbs[id].where = "hand"
		g.hand.B[#g.hand.B + 1] = id
		if d and d.exact then d.exact[id] = nil end
	end
	if d and #rec.field > 0 then d.settle = true end
	rec.field = {}
end

-- The field kubbs the throw just made knocked down (their ids), out of the record.
local function fieldDown(s, rec)
	local down, keep = {}, {}
	for id, n, at in eachField(rec) do
		if s.m.game.kubbs[id].where == "pitch" then
			keep[#keep + 1], keep[#keep + 2], keep[#keep + 3] = id, n, at
		else
			down[#down + 1] = id
		end
	end
	rec.field = keep
	return down
end

-- Why a restored lane's pitch is not its record's, or nil: the spares, and those standing.
function MANY.laneProblem(r, L)
	local g, held = r.lanes[L].m.game, {}
	for id in eachField(r.race.rec[L]) do held[id] = true end
	for _, id in ipairs(g.ids) do
		local k = g.kubbs[id]
		if spare(id) then
			if k.kind ~= "field" or k.half ~= "B" or (k.where ~= "pitch" and k.where ~= "hand") then return "field" end
			if (k.where == "pitch") ~= (held[id] == true) then return "field" end
			held[id] = nil
		elseif k.kind ~= "base" then
			return "base kubbs"
		end
	end
	if next(held) ~= nil then return "field" end
	return nil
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
local LYING = { "x", "y", "z", "qw", "qx", "qy", "qz" }
-- Lane L after a throw: compacted, and (`changed`) its throw set up again from its state.
local function settle(r, L, changed)
	-- save.pack already detached the game and debris. Compact that copy directly.
	local d = r.lanes[L]:snapshotTable()
	local ex = d.save and d.save.debris and d.save.debris.exact
	if type(ex) == "table" then
		local kubbs = d.save.game.kubbs
		for id, e in pairs(ex) do
			local k = kubbs[id] or (id == "king" and d.save.game.king and { where = "pitch", pose = d.save.game.king.pose })
			if k and untouched(e, k) then ex[id] = nil; changed = true end
		end
	end
	-- what lies on the pitch (up to ten kubbs and a baton) to a micron: half the text
	for _, e in ipairs(d.save.debris and d.save.debris.list or {}) do
		for _, k in ipairs(LYING) do
			local v = floor(e[k] * 1e6 + 0.5) / 1e6
			if v ~= e[k] then e[k] = v; changed = true end
		end
	end
	if changed then
		-- The rest of a snapshot can still refer to the live lane (options, aim
		-- memory, etc.). Give restore its own tables as the text round trip did.
		for k, v in pairs(d) do
			if k ~= "save" and type(v) == "table" then d[k] = tw.save.plain(v) end
		end
		r:_setLane(L, tw.web.session.restore(d, nil, nil))
	end
end

local arrivals -- below

-- Who sent each kubb that reached lane L, in the order they reach it (by `at`, then the
-- sender's lane), as far as this client knows: { { from, at }, ... }, only to be read. Kept
-- until a lane sends more: every frame asks when the next lands.
function arrivals(r, L)
	local rs, sent = r.race, 0
	for _, K in ipairs(rs.lanes) do sent = sent + #rs.rec[K].hits end
	local kept = r._arrivals
	if not kept or kept.sent ~= sent then kept = { sent = sent }; r._arrivals = kept end
	if kept[L] then return kept[L] end
	local list = {}
	for _, K in ipairs(rs.lanes) do
		if K ~= L then
			for to, at, n in eachHit(rs.rec[K]) do
				if to == L then for _ = 1, n do list[#list + 1] = { from = K, at = at } end end
			end
		end
	end
	table.sort(list, function(x, y) if x.at ~= y.at then return x.at < y.at end return x.from < y.from end)
	kept[L] = list
	return list
end

-- (4.0.15) A lane's field as it stands, oldest first: { id, from, x, y }. The field over full,
-- for a client to show before the crack sweeps it.
local function fieldNow(r, L, s, list)
	local out = {}
	for id, n in eachField(r.race.rec[L]) do
		local p = s.m.game.kubbs[id].pose
		out[#out + 1] = { id = id, from = list[n] and list[n].from, x = p.x, y = p.y }
	end
	return out
end

-- ---------- the landings (4.2.0, rules 5) ----------

-- When the kubb at `x` (an arrival) lands in a lane whose last landed at landAt: once it is due,
-- the lane's gap has passed and its own baton's result is known.
local function landsAt(rec, landAt, x)
	return max(x.at, rec.known, landAt > 0 and landAt + landGap(landAt) or 0)
end

-- When lane L's next kubb lands, from what this client knows, or nil. Never before the lane's
-- clock: a kubb heard of late lands late.
function MANY.landDue(r, L)
	local rec = r.race.rec[L]
	if isDone(rec) then return nil end
	local x = arrivals(r, L)[rec.cancelled + rec.landed + 1]
	return x and max(landsAt(rec, rec.landAt, x), rec.clock) or nil
end

-- Why a `land` cannot be now, or nil: facts of the lane alone.
function MANY.landProblem(r, L, a)
	local rec, t, got = r.race.rec[L], int(a.t), int(a.got)
	if got == nil or got < rec.got or got > rec.got + 1000 then return "kubbs taken" end
	if got <= rec.cancelled + rec.landed then return "no kubb to land" end
	if t < rec.known then return "a baton is in flight" end
	if rec.landAt > 0 and t < rec.landAt + landGap(rec.landAt) then return "too soon to land" end
	return nil
end

-- The next landings a lane has coming if it knocks nothing down, at most `most`: { at, from,
-- cracks, out }. cracks: that kubb finds the field full. A client counts down to them.
local function nextFrom(rec, list, most)
	local out, landAt, field, cracks = {}, rec.landAt, MANY.fieldCount(rec), rec.cracks
	for i = rec.cancelled + rec.landed + 1, #list do
		if #out >= most then break end
		local x = list[i]
		local at = max(landsAt(rec, landAt, x), rec.clock)
		local e = { at = at, from = x.from }
		out[#out + 1] = e
		landAt = at
		if field < RULES.fieldMax then field = field + 1
		elseif at >= RULES.grace then
			cracks, e.cracks = cracks + 1, true
			if cracks >= RULES.cracksOut then e.out = true break end
			if RULES.crackSweeps then field = 0 end
		end
	end
	return out
end

-- One kubb lands in lane L at a.t: in the field while it has room, else on it, a crack.
function MANY.land(r, L, a)
	local rec, s, t = r.race.rec[L], r.lanes[L], int(a.t)
	local ev, list = {}, arrivals(r, L)
	rec.got, rec.landed, rec.landAt, rec.clock = int(a.got), rec.landed + 1, t, t
	local num = rec.cancelled + rec.landed
	local from = list[num] and list[num].from
	local land = { kind = "land", lane = L, at = t, n = 1, stood = 0, cracked = 0, kubbs = {} }
	ev[1] = land
	-- the lane's last landing, for a client drawing it (not saved)
	local last = { t = t, from = from }
	r.landings = r.landings or {}
	r.landings[L] = last
	local changed = false
	if MANY.fieldCount(rec) < RULES.fieldMax then
		local x, y = spotFor(r, L, s, num)
		local id = stand(s, x, y)
		local f = rec.field
		f[#f + 1], f[#f + 2], f[#f + 3] = id, num, t
		land.stood, land.kubbs[1] = 1, { id = id, from = from, x = x, y = y }
		last.id, changed = id, true
	elseif t >= RULES.grace then
		last.full = fieldNow(r, L, s, list)
		rec.cracks, rec.taken = rec.cracks + 1, rec.taken + 1
		land.cracked, last.cracked = 1, true
		local out = rec.cracks >= RULES.cracksOut
		last.swept = not out and RULES.crackSweeps and MANY.fieldCount(rec) or 0
		ev[2] = { kind = "crack", lane = L, by = from, at = t, cracks = rec.cracks, swept = last.swept }
		if out then
			rec.out, rec.outAt = "cracked", t
			ev[3] = { kind = "cracked", lane = L, by = from }
		elseif RULES.crackSweeps then
			sweep(s, rec)
			changed = true
		end
	end
	rec.open = r.game.open(s)
	if changed then settle(r, L, true) end
	return ev
end

-- After lane L's throw a at t (the race has recorded it): kubbs sent, and a clear.
function MANY.record(r, L, t, before, a)
	local race, session = tw.speedRace, tw.web.session
	local rs = r.race
	local rec, s = rs.rec[L], r.lanes[L]
	local ev = {}
	rec.got = int(a.got) or rec.got
	local g = s.m.game
	local field, early = fieldDown(s, rec), s.m.raceLast and s.m.raceLast.early or {}
	local last = r.last and r.last[L]
	if last then last.field, last.early = field, early end
	if rec.out then return ev end -- a king down early: out, nothing sent
	if #field > 0 then ev[#ev + 1] = { kind = "field", lane = L, t = t, ids = field, left = MANY.fieldCount(rec) } end
	if #early > 0 then ev[#ev + 1] = { kind = "early", lane = L, t = t, ids = early } end
	local cleared = g.phase == "over" and g.how == "king"
	local five = max(0, r.game.progress(s) - before.progress)
	local took = five + #field
	if last then last.took = took end
	rec.most = max(rec.most, took)
	if took > 1 then ev[#ev + 1] = { kind = "multi", lane = L, t = t, n = took, field = #field, base = five } end
	local k = five * RULES.baseWorth + #field * RULES.fieldWorth
	local send, p = cleared and RULES.clearSend or k, pressure(t)
	local waiting = rec.got - rec.cancelled - rec.landed
	local cancel = min(waiting, send * p)
	send = send * p - cancel
	if last then last.blocked = cancel end
	if cancel > 0 then
		rec.cancelled = rec.cancelled + cancel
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
	settle(r, L, false)
	return ev
end

local function standing(rec) return MANY.fieldCount(rec) + MANY.kubbs - rec.down end

-- Lanes still in, at t (the limit, unless said): the fewest cracks, then the fewest kubbs
-- standing, with every kubb due by then counted as landed (4.1.2, rules 4): some still wait
-- their turn. A function of the lanes' records, like the rest of the standing.
function MANY.liveKey(r, L, t)
	local rec = r.race.rec[L]
	local waiting = max(0, dueTo(r, L, t or r.race.limit) - rec.cancelled - rec.landed)
	local full = RULES.fieldMax + 1 -- so many crack the lane and leave its field empty
	local field = MANY.fieldCount(rec) + waiting
	return rec.cracks + field // full, field % full + MANY.kubbs - rec.down
end

-- The check a replay and a live peer make of a throw (Race:raceCheck): its `got` is no more
-- than had been sent to its lane by its time in the race as it stands. A client counts only
-- kubbs whose sender's action it has, and the log has that action before this one, so an
-- honest `got` always passes, in the log's order; an invented one does not.
-- (4.0.8) At the end (`ending`: a replay, never a live peer) it is also no less than every
-- kubb due RULES.lag before the throw: a sender who claims not to have heard of them.
-- (4.0.14) `oneDevice`: one device played every lane, so nothing was news to it. Then:
--   - the throws are in the order of their times, to RULES.settle;
--   - a person's `got` counts every kubb due RULES.settle before the throw;
--   - a computer's rival is the one the seed gives. A person's throw is in the log from its
--     release, and the race has it only when its world is worked out: a computer that threw
--     meanwhile still saw that person in, so a person just out may be counted as in.
function MANY.checkProblem(r, L, a, ending, oneDevice)
	local got = int(a.got)
	if got and got > dueTo(r, L, a.t) then return "got: more kubbs than were sent to the lane" end
	local t = int(a.t)
	if not (ending and got and t) then return nil end
	local lag = oneDevice and not r:laneCpu(L) and RULES.settle or RULES.lag
	-- (rules 5) nor is a landing left out: the lane's next was not due that long before
	local due = MANY.landDue(r, L)
	if a.type == "throw" and due and due < t - lag then return "t: a kubb was to land first" end
	if got < dueTo(r, L, t - lag) then
		return "got: kubbs due " .. (lag // 1000) .. " s before the throw not counted"
	end
	if not oneDevice then return nil end
	local rs = r.race
	for _, K in ipairs(rs.lanes) do
		-- (a lane that only marked the limit, or left, is as far as its last throw's result)
		if min(rs.rec[K].clock, rs.rec[K].known) > t + RULES.settle then return "t: long before what the log has already" end
	end
	if a.type == "throw" and r:laneCpu(L) and a.to ~= rivalOf(r, L) then
		for _, K in ipairs(rs.lanes) do
			if not r:laneCpu(K) and rs.rec[K].out and a.to == rivalOf(r, L, K) then return nil end
		end
		return "to: not the rival the seed gives"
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

-- Who put whom out: { [lane] = the rivals it put out }, { [lane] = who put it out }.
function MANY.outBy(r)
	local ko, by = {}, {}
	for _, L in ipairs(r.race.lanes) do
		local rec = r.race.rec[L]
		-- the kubb that cracked it last: the last it took
		local last = rec.out == "cracked" and arrivals(r, L)[rec.cancelled + rec.landed]
		if last then ko[last.from], by[L] = (ko[last.from] or 0) + 1, last.from end
	end
	return ko, by
end

-- What a finished race says of lane L beside every race's facts (Race:facts; for badges).
function MANY.facts(r, L, f)
	local rec = r.race.rec[L]
	f.cracksTaken, f.ko, f.mostDown, f.clears = rec.taken, MANY.outBy(r)[L] or 0, rec.most, rec.clears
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
		graceUntil = RULES.grace, cracksOut = RULES.cracksOut, landGap = landGap(max(0, now)), delay = RULES.delay,
		fieldMax = RULES.fieldMax, attacks = attacks }
	local ko, by = MANY.outBy(r)
	local lists = {}
	for _, L in ipairs(rs.lanes) do lists[L] = {} end
	-- (attacks are in the order they reach a lane, as arrivals has them)
	for _, x in ipairs(attacks) do
		local list = lists[x.to]
		for _ = 1, x.n do list[#list + 1] = x end
	end
	-- how the lanes still in stand: now, or as the race ended
	local keys, at = {}, rs.phase == "race" and min(max(0, now), rs.limit) or rs.limit
	for _, L in ipairs(rs.lanes) do keys[L] = { MANY.liveKey(r, L, at) } end
	for _, L in ipairs(rs.lanes) do
		local rec, lv, list = rs.rec[L], v.lanes[L], lists[L]
		local taken, done = rec.cancelled + rec.landed, isDone(rec)
		lv.cracks, lv.clears, lv.round, lv.sent, lv.ko = rec.cracks, rec.clears, rec.clears, rec.sent, ko[L] or 0
		lv.by = by[L]
		-- the kubbs standing in its field, oldest first: whose, when each landed, and where
		lv.field, lv.standing = {}, standing(rec)
		local kubbs = r.lanes[L].m.game.kubbs
		for id, n, at in eachField(rec) do
			local p = kubbs[id].pose
			lv.field[#lv.field + 1] = { id = id, from = list[n] and list[n].from, at = at, x = p.x, y = p.y }
		end
		-- the kubbs sent to it that have neither landed nor been cancelled, in the order they
		-- will: { from, n, at }, still in the air while at > now
		lv.waiting, lv.incoming, lv.inFlight = {}, 0, 0
		for i = taken + 1, done and 0 or #list do
			local x, w = list[i], lv.waiting[#lv.waiting]
			if w and list[i - 1] == x then w.n = w.n + 1
			else lv.waiting[#lv.waiting + 1] = { from = x.from, n = 1, at = x.at } end
			lv.incoming = lv.incoming + 1
			if x.at > now then lv.inFlight = lv.inFlight + 1 end
		end
		if not done then lv.next = nextFrom(rec, list, 8) end
		lv.landing = r.landings and r.landings[L] or nil
		-- its place. Still in: behind every lane in that liveKey puts before it, as the end does
		-- (who would win if the time ran out now). Out: behind every lane still
		-- in and every lane that went out after it. Lanes level share a place.
		lv.outAt = rec.outAt
		local ahead = 0
		for _, K in ipairs(rs.lanes) do
			local o = rs.rec[K]
			if K ~= L then
				if rec.out then
					if not o.out or o.outAt > rec.outAt then ahead = ahead + 1 end
				elseif not o.out then
					local a, b = keys[L], keys[K]
					if b[1] < a[1] or (b[1] == a[1] and b[2] < a[2]) then ahead = ahead + 1 end
				end
			end
		end
		lv.place = ahead + 1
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
		else what = rec.cracks .. (rec.cracks == 1 and " crack" or " cracks") end
		out[i] = i .. ". " .. name .. "  " .. what
	end
	return out
end

-- The rest is King Race's lane (modes/speed/mode.lua fills it in: progress, open, left,
-- standingIds, downIds, downList, pace, clockText, countdown, closeWait, knownGrace, kubbs).
MANY.id, MANY.name, MANY.title, MANY.limit = "many", "Kubb 99", "Kubb 99", RULES.limit
MANY.RULES = RULES
-- (4.1.4) Its shared pitch: up to six people a side in the lobby (4.3.0; four before), a lane
-- each up to twelve, and computers in the rest of the first eight, all at the level the host picks. The level is the pitch's: a race
-- names each racer's own.
MANY.pitch = { lanes = 12, fill = 8, choices = {
	{ id = "level", name = "Computers", default = "beginner", choices = {
		{ value = "beginner", label = "Beginner", text = "Beginner computers" },
		{ value = "club", label = "Club", text = "Club computers" },
		{ value = "pro", label = "Pro", text = "Pro computers" },
	} },
} }
-- Which rules these are (4.0.9): kept in a race's and a lane's variantOptions, so a game made
-- under others is refused in words. Speed Kubb's `rev` would refuse King Race's games too.
-- 1 (4.0.8, which wrote no number): a kubb sent stood a knocked base kubb back up.
-- 2 (4.0.9): kubbs land in the field, kept apart. 3 (4.0.11): close enough to line up.
-- 4 (4.1.2): kubbs still waiting at the limit count as landed. 5 (4.2.0): a kubb lands when it
-- is due, between throws too, not on its lane's next baton. Raise it
-- with any change to the rules or RULES that a game could meet.
MANY.rules = 5
-- a clear is not a finish: the lane's match is over only for the moment the race sets it up again
function MANY.result(s)
	local g = s.m.game
	if g.phase ~= "over" or g.how == "king" then return nil end
	return "out"
end
function MANY.laneVariant(vo, L, round)
	return { game = "many", rules = MANY.rules, lane = L, round = (round and round > 0) and round or nil }
end

tw.speedMany = MANY
