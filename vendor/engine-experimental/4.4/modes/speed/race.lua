-- Races (4.0.3; docs/notes/races.md): everyone throws at once, each on a lane of their own.
-- A lane is a whole inner session (session/session) of a match whose rules are the game's
-- lane rules; the race is a session-shaped object over its lanes. Nothing here knows King
-- Race: a game hands it a description (King Race's: modes/speed/mode.lua):
--
--   game = { id, limit, countdown, closeWait, knownGrace, laneVariant (the lane's
--            variantOptions), progress(lane) -> kubbs down, open(lane) -> the goal is
--            open, result(lane) -> nil | "finish" | "out", pace(level) -> { think },
--            view(race, v), title, lines(race), standingIds, downIds, downList, left,
--            cross?(race, lane, a, result) -> events, deliver?(race, lane, event),
--            and (4.0.8) the hooks a game whose lanes send each other kubbs uses
--            (modes/speed/many.lua): record?(race, lane, t, before, a) -> events (after the
--            race's own record), stamp?(race, lane, a) (the race fields a throw carries),
--            actProblem?(race, lane, a), initRec?(rec), recFields?, recProblem?(race, lane, rec),
--            laneProblem?(race, lane), facts?(race, lane, f) (a restored lane against its record),
--            liveKey?(race, lane) -> two numbers (the order of lanes still in at the limit) }
--
-- Lanes commute: a lane action changes only its lane and the race's record of that lane,
-- and the result is a function of those records, so every order of the same lane actions
-- gives one state and one hash. Cross events (a game's `cross`) are applied to their
-- target lane in order of their time, rewinding the target when one comes late.
import "session/json"
import "core/autothrow"

-- session/session loads the modes (modes/list) before it is done: it is read when a race
-- is made or restored
local session
local json, autothrow = tw.web.json, tw.autothrow
local floor, max, min, tointeger = math.floor, math.max, math.min, math.tointeger

local race = {}
race.LETTERS = { "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L" }
race.MAX_LANES = #race.LETTERS
race.PACE_PURPOSE = 7 -- mix(seed, 7, lane * 4096 + throws): the computer's time to aim and swing
race.LANE_PURPOSE = 8 -- mix(seed, 8, lane): a lane's own seed
race.ALLOWANCE = 2000 -- ms a lane action's t may be before its stamp's time since GO
race.OLDER = "a throw older than its message"

local function copy(v)
	if type(v) ~= "table" then return v end
	local o = {}
	for k, x in pairs(v) do o[k] = copy(x) end
	return o
end
local function int(v) return type(v) == "number" and tointeger(v) or nil end

-- Two plain values alike, as numbers compare (22.0 is 22): JSON from JavaScript writes a whole
-- float as an integer, so a value that went through a browser never matches Lua's text.
local function alike(a, b)
	if type(a) ~= "table" or type(b) ~= "table" then return a == b end
	for k, v in pairs(a) do if not alike(v, b[k]) then return false end end
	for k in pairs(b) do if a[k] == nil then return false end end
	return true
end
race.alike = alike
race.copy = copy
local function roundMs(sec) return floor(sec * 1000 + 0.5) end

local Race = {}
race.Race = Race
-- A call the race does not answer goes to the local lane's session (the aim calls), and so
-- does a read of the local lane's last throw (the api's recording and reportThrow) and of the
-- frame its pieces and recording are in (session/projection turns them). No other
-- field: shared code tells a race from a match by `m`, which a race has not.
local LANE_FIELDS = { recording = true, recordSource = true, frameSide = true, recSide = true }
Race.__index = function(self, k)
	local m = Race[k]
	if m ~= nil then return m end
	local lane = rawget(self, "lanes") and self.lanes[rawget(self, "mine") or self.race.lanes[1]]
	local f = lane and lane[k]
	if type(f) == "function" then
		return function(me, ...) return f(me.lanes[me.mine or me.race.lanes[1]], ...) end
	end
	if LANE_FIELDS[k] then return f end
	return nil
end

-- ---------- seats and lanes ----------

-- The players, one a lane, in lane order: from variantOptions.players when the options
-- name more than two, else side A's player and side B's.
local function seatsOf(opts)
	local vo = opts.variantOptions or {}
	local cpuSide = {}
	for _, c in ipairs(opts.cpu or {}) do cpuSide[c] = true end
	local out = {}
	if type(vo.players) == "table" and #vo.players > 0 then
		for i, p in ipairs(vo.players) do
			out[i] = { name = p.name, level = p.level, key = p.key, cpu = p.cpu == true or nil, throw = p.throw }
		end
		return out
	end
	for i, side in ipairs { "A", "B" } do
		local t = opts.teams[side]
		local p = t.players[1]
		out[i] = { name = p.name, level = p.level, key = p.key, cpu = (cpuSide[side] or p.cpu == true) or nil,
			team = t.name, throw = p.throw }
	end
	return out
end
race.seatsOf = seatsOf

-- A lane's own newMatch options: the race's, with its player alone on side A (the
-- thrower), the next lane's player's name on B, its own seed and the lane named.
local function laneOptions(game, opts, seats, i, rec)
	local o = copy(opts)
	-- (4.0.8) a game that sets a lane's pitch up fresh (a clear) plays it as the lane's next
	-- round: its own seed and options; King Race's lanes have only round 0
	local round = rec and rec.clears or 0
	local p, q = seats[i], seats[i % #seats + 1]
	o.mode = "match"
	o.teams = {
		-- the player's own throw level goes to the lane, which holds it to the mode's throwLevels
		A = { name = p.team or p.name, players = { { name = p.name, level = p.level, key = p.key, cpu = p.cpu,
			throw = p.throw } } },
		B = { name = q.team or q.name, players = { { name = q.name } } },
	}
	o.cpu = p.cpu and { "A" } or {}
	o.first, o.togo, o.maxTurns = "A", nil, nil
	o.seed = session.mix(opts.seed, race.LANE_PURPOSE, round > 0 and i + 64 * round or i)
	o.variantOptions = game.laneVariant(opts.variantOptions, race.LETTERS[i], round)
	o.modeName = nil
	return o
end

local function newRec(game)
	local rec = { clock = -1, known = 0, batons = 0, down = 0, splits = {}, open = false }
	if game and game.initRec then game.initRec(rec) end
	return rec
end
race.laneOptions = laneOptions

-- ---------- making one ----------

-- A race made at another version of its game is refused, with the code "rules" (`made`: a race
-- there is, which names its rules).
function race.checkVersion(opts, what, made)
	local why, code = tw.modes.versionRefusal(opts.variant,
		{ rev = opts.variantRev, game = opts.game, rules = opts.variantOptions.rules }, made)
	if why then tw.modes.refuse(what .. ": " .. why, code) end
end

function race.new(game, o)
	session = tw.web.session
	local opts = session.matchOptions(o)
	-- (4.0.9) a game with a rules number of its own keeps it in its options; a start made
	-- under another number is refused
	local vo = opts.variantOptions
	race.checkVersion(opts, "newMatch")
	vo.rules = tw.modes.get(opts.variant, opts.game).rules
	local seats = seatsOf(opts)
	assert(#seats >= 2 and #seats <= race.MAX_LANES, "newMatch: a race has 2 to " .. race.MAX_LANES .. " lanes")
	local r = setmetatable({ kind = "match", game = game, opts = opts, seed = opts.seed }, Race)
	r.race = { id = opts.variant, rev = opts.variantRev, game = game.id, lanes = {}, limit = game.limit,
		phase = "race", rec = {} }
	r.lanes = {}
	for i = 1, #seats do
		local L = race.LETTERS[i]
		r.race.lanes[i] = L
		r.race.rec[L] = newRec(game)
		r.lanes[L] = session.new(laneOptions(game, opts, seats, i))
	end
	if game.cross then
		-- a game whose lanes touch keeps each lane's start and every lane action, to make the
		-- race again when an event comes late (docs/notes/races.md "Cross events")
		r.race.pending, r.race.hist = {}, { base = {}, acts = {} }
		for _, L in ipairs(r.race.lanes) do r.race.hist.base[L] = json.decode(r.lanes[L]:snapshot()) end
	end
	r.seats = seats
	r.events = {}
	r:setControl(nil)
	r:_decide()
	return r
end

-- A race's start options with its racers renamed, when the race lists them itself
-- (variantOptions.players): names by lane, { C = "<name>" } (or { name } / { players = { n } }).
-- nil for a race made from the two sides, which renames as a match does.
function race.renameOptions(o, names)
	local vo = o.variantOptions
	if type(vo) ~= "table" or type(vo.players) ~= "table" or #vo.players == 0 then return nil end
	for k, n in pairs(names) do
		local idx
		for i, L in ipairs(race.LETTERS) do if L == k then idx = i end end
		assert(idx and vo.players[idx], "renameStart: no racer in lane " .. tostring(k))
		if type(n) == "table" then n = n.name or (type(n.players) == "table" and n.players[1]) end
		assert(type(n) == "string" and #n >= 1, "renameStart: a name for lane " .. k)
		-- (4.1.4) the two sides' names may be the first racers' too (pitch.matchOptions)
		local t = idx <= 2 and type(o.teams) == "table" and o.teams[k] or nil
		local p = t and #(t.players or {}) == 1 and t.players[1] or nil
		if p and t.name == vo.players[idx].name and p.name == t.name then t.name, p.name = n, n end
		vo.players[idx].name = n
	end
	return o
end

-- Why a snapshot's race table is not one a race writes, or nil: exact keys and types, every
-- text one of the race's own words or lane letters (a snapshot can come from anyone, and no
-- player's name belongs in it). The records' meaning is checked after the lanes are restored.
local laneState -- below
local PHASES = { race = true, photo = true, over = true }
local HOWS = { king = true, out = true, last = true, time = true, ["dead heat"] = true }
local OUTS = { early = true, left = true, cracked = true }
local TOP = { v = true, engine = true, opts = true, throws = true, race = true, lanes = true }
local RS = { id = "string", rev = "int", game = "string", lanes = "table", limit = "int", phase = "string",
	rec = "table", decided = "int", leader = "string", winner = "string", how = "string", order = "table",
	closed = "int", pending = "table", hist = "table" }
local REC = { clock = "int", known = "int", batons = "int", down = "int", splits = "table", open = "boolean",
	finish = "int", time = "int", out = "string", outAt = "int" }
local function typed(v, want)
	if want == "int" then return int(v) ~= nil end
	return type(v) == want
end
function race.shapeProblem(d, game)
	for k in pairs(d) do if not TOP[k] then return "an unknown field " .. tostring(k) end end
	local rs = d.race
	for k, v in pairs(rs) do
		if not RS[k] then return "the race has an unknown field " .. tostring(k) end
		if not typed(v, RS[k]) then return "the race's " .. k .. " is not a " .. RS[k] end
	end
	for _, k in ipairs { "id", "rev", "game", "lanes", "limit", "phase", "rec" } do
		if rs[k] == nil then return "the race has no " .. k end
	end
	if (rs.pending ~= nil or rs.hist ~= nil) ~= (game.cross ~= nil) then return "cross events in a game without them" end
	if not PHASES[rs.phase] then return "the race's phase" end
	if rs.how ~= nil and not HOWS[rs.how] then return "the race's how" end
	if rs.limit ~= game.limit then return "the race's time limit" end
	local isLane = {}
	for i, L in ipairs(rs.lanes) do
		if L ~= race.LETTERS[i] then return "lane " .. tostring(L) end
		isLane[L] = true
	end
	if #rs.lanes < 2 or #rs.lanes > race.MAX_LANES then return "a race has 2 to " .. race.MAX_LANES .. " lanes" end
	for L in pairs(rs.rec) do if not isLane[L] then return "a record of no lane" end end
	for L in pairs(d.lanes) do if not isLane[L] then return "a lane the race does not list" end end
	for _, k in ipairs { "leader", "winner" } do
		if rs[k] ~= nil and not isLane[rs[k]] then return "the race's " .. k end
	end
	if rs.order then
		for i, L in pairs(rs.order) do
			if int(i) == nil or not isLane[L] then return "the race's order" end
		end
	end
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if type(rec) ~= "table" then return "lane " .. L .. " has no record" end
		local extra = game.recFields or {}
		for k, v in pairs(rec) do
			local want = REC[k] or extra[k]
			if not want then return "lane " .. L .. "'s record has an unknown field " .. tostring(k) end
			if not typed(v, want) then return "lane " .. L .. "'s " .. k .. " is not a " .. want end
		end
		for k in pairs(extra) do
			if rec[k] == nil then return "lane " .. L .. "'s record has no " .. k end
		end
		if rec.out == "cracked" and not extra.cracks then return "lane " .. L .. "'s out" end
		if game.recProblem then
			local why = game.recProblem(rs, L, rec, isLane)
			if why then return "lane " .. L .. ": " .. why end
		end
		for _, k in ipairs { "clock", "known", "batons", "down", "splits", "open" } do
			if rec[k] == nil then return "lane " .. L .. "'s record has no " .. k end
		end
		if rec.out ~= nil and not OUTS[rec.out] then return "lane " .. L .. "'s out" end
		if (rec.out == nil) ~= (rec.outAt == nil) then return "lane " .. L .. "'s out" end
		if (rec.finish == nil) ~= (rec.time == nil) then return "lane " .. L .. "'s finish" end
		for i, t in pairs(rec.splits) do if int(i) == nil or int(t) == nil then return "lane " .. L .. "'s splits" end end
	end
	return nil
end

function race.restore(game, d, control, opts)
	session = tw.web.session
	local function bad(why) error("restore: " .. why, 0) end
	if d.v ~= session.snapshotVersion then bad("not a snapshot of this version") end
	if type(d.engine) ~= "table" or d.engine.name ~= session.engineTag.name then bad("not this engine's") end
	if d.engine.match ~= session.matchEngine then
		bad("a match of engine " .. tostring(d.engine.match) .. ": restore it on that engine")
	end
	local rs = d.race
	if type(rs) ~= "table" or type(rs.lanes) ~= "table" or type(rs.rec) ~= "table" or type(d.lanes) ~= "table" then
		bad("not a race")
	end
	if rs.game ~= game.id or type(d.opts) ~= "table" then bad("not a race of this game") end
	if type(d.opts) ~= "table" or d.opts.variant ~= rs.id or d.opts.game ~= rs.game or d.opts.variantRev ~= rs.rev then
		bad("the race's options are not its own")
	end
	if type(d.opts.variantOptions) ~= "table" then bad("the race's options are not its own") end
	race.checkVersion(d.opts, "restore", true)
	local shape = race.shapeProblem(d, game)
	if shape then bad(shape) end
	local r = setmetatable({ kind = "match", game = game, opts = d.opts, seed = int(d.opts.seed) }, Race)
	r.race = copy(rs)
	r.lanes = {}
	if #rs.lanes < 2 or #rs.lanes > race.MAX_LANES then bad("a race has 2 to " .. race.MAX_LANES .. " lanes") end
	-- (4.0.4) session.restore has checked the whole race's names (a lane's rival is judged as the
	-- next lane judges its racer); a lane alone would judge a computer rival's name as a person's
	local laneOpts = opts
	if type(opts) == "table" and opts.names ~= nil then
		laneOpts = {}
		for k, v in pairs(opts) do laneOpts[k] = v end
		laneOpts.names = nil
	end
	for i, L in ipairs(rs.lanes) do
		if L ~= race.LETTERS[i] or type(d.lanes[L]) ~= "table" or type(rs.rec[L]) ~= "table" then bad("lane " .. tostring(L)) end
		r.lanes[L] = session.restore(json.encode(d.lanes[L]), nil, laneOpts)
	end
	r.seats = seatsOf(r.opts)
	for i, L in ipairs(rs.lanes) do
		local p, A = r.seats[i], r.lanes[L].opts.teams.A
		if not p or p.name ~= A.players[1].name or (p.team or p.name) ~= A.name then bad("lane " .. L .. " is not its seat's") end
	end
	if #r.seats ~= #rs.lanes then bad("a lane a seat") end
	-- the race's options are what a new race makes of them, and each lane's what the race
	-- makes for its seat
	if not alike(json.decode(json.encode(session.matchOptions(copy(d.opts)))), json.decode(json.encode(d.opts))) then
		bad("the race's options are not a race's")
	end
	for i, L in ipairs(rs.lanes) do
		local want = session.matchOptions(laneOptions(game, r.opts, r.seats, i, rs.rec[L]))
		if not alike(json.decode(json.encode(want)), json.decode(json.encode(r.lanes[L].opts))) then
			bad("lane " .. L .. "'s options are not its seat's")
		end
	end
	-- the records agree with the lanes, and the result with the records
	local throws = 0
	for _, L in ipairs(rs.lanes) do
		local rec, s = rs.rec[L], r.lanes[L]
		throws = throws + s.throws
		-- (4.0.8) a lane set up fresh counts its throws from its round's start (`base`)
		if rec.batons - (rec.base or 0) ~= s.throws or rec.down ~= laneState(r, L).progress then
			bad("lane " .. L .. "'s record is not its lane's")
		end
		local res = game.result(s)
		if (res == "finish") ~= (rec.finish ~= nil) then bad("lane " .. L .. "'s finish is not its lane's") end
		if game.laneProblem then
			local why = game.laneProblem(r, L)
			if why then bad("lane " .. L .. "'s " .. why .. " is not its record's") end
		end
		if (res == "out") ~= (rec.out == "early") then bad("lane " .. L .. "'s early king is not its lane's") end
	end
	if int(d.throws) ~= throws then bad("the race's throws") end
	local said = json.encode { rs.phase, rs.decided or false, rs.winner or false, rs.how or false, rs.order or false }
	r.events = {}
	r:setControl(control)
	r:_decide()
	local rr = r.race
	if json.encode { rr.phase, rr.decided or false, rr.winner or false, rr.how or false, rr.order or false } ~= said then
		bad("the race's result is not its records'")
	end
	return r
end

-- ---------- control and the clock ----------

-- c = { lanes = { "A" }, sides = { "A" }, cpu, me, lane }: the lanes this client may act
-- in (a 1v1's sides are its lanes), whether it throws for the computer (the host), and
-- which lane is its own: `lane`, else the lane whose seat key is `me` (the member id; a
-- host's control from pitch/seats lists every side, so pass `me` with it), else the first
-- person's lane in the list.
function Race:setControl(c)
	c = c or {}
	local list = c.lanes or c.sides or self.race.lanes
	self.controlList = c.server and {} or list
	-- (4.2.0) the race is on a server (modes/speed/served.lua): `served`, this is an app's session, which
	-- plays its own lane alone; `server`, the server's
	self.served = c.served == true
	if c.server == true then list = {} end
	self.control = { cpu = c.cpu ~= false and not self.served, lanes = {} }
	self.mine = nil
	local own = c.lane
	if not own and c.me ~= nil then
		for i, L in ipairs(self.race.lanes) do
			local p = self.seats[i]
			if p and p.key ~= nil and p.key == c.me then own = L end
		end
	end
	for _, L in ipairs(list) do
		if self.lanes[L] then
			self.control.lanes[L] = true
			if L == own and not self:laneCpu(L) then self.mine = L end
		end
	end
	-- (4.0.6) without `me` (or `lane`), the first person's lane in the list is this client's;
	-- a `me` that owns no seat (a watcher, a host who is not racing) throws for nobody
	if not self.mine and c.me == nil and c.lane == nil then
		for _, L in ipairs(list) do
			if self.lanes[L] and not self:laneCpu(L) then self.mine = L; break end
		end
	end
	for _, L in ipairs(self.race.lanes) do
		local s = self.lanes[L]
		local mineLane = L == self.mine
		s:setControl({ sides = mineLane and { "A" } or {}, cpu = self.control.cpu and self:laneCpu(L) })
	end
	self.ts = self.lanes[self.mine or self.race.lanes[1]].ts
	return self:need()
end

function Race:laneCpu(L)
	local s = self.lanes[L]
	return #s.opts.cpu > 0 or (s.opts.teams.A.players[1].cpu == true)
end

-- The client's clock: ms since GO (negative in the countdown). Never in the snapshot.
function Race:setClock(now)
	self.clock = type(now) == "number" and floor(now) or nil
	local host = tw.web.slice.hostClock()
	self._clockAt = host and host() or nil -- (workAhead reads how long ago)
	return self.clock
end

-- ---------- the record of a lane and the result ----------

function laneState(self, L)
	local s = self.lanes[L]
	return { done = s.phase == "over", progress = self.game.progress(s), open = self.game.open(s) }
end

-- After lane L's throw at t (before: its laneState before), with the physics' times.
function Race:_record(L, t, before)
	local rec, s = self.race.rec[L], self.lanes[L]
	local last = s.m.raceLast or {}
	local ev = {}
	rec.clock = max(rec.clock, t)
	rec.batons = rec.batons + 1
	local contact = last.contact or last.time or 0
	rec.known = t + min(roundMs(last.time or contact), roundMs(contact) + self.game.knownGrace)
	local now = laneState(self, L)
	local downNow = self.game.downIds(s, before.ids)
	-- the lane's last throw, for a client drawing it beside its own (not saved)
	self.last = self.last or {}
	self.last[L] = { t = t, down = downNow }
	if now.progress > before.progress then
		for _ = before.progress + 1, now.progress do rec.splits[#rec.splits + 1] = t end
		rec.down = now.progress
		ev[#ev + 1] = { kind = "base", lane = L, t = t, ids = downNow, left = self.game.left(s) }
	end
	if now.open and not rec.open then
		rec.open = true
		ev[#ev + 1] = { kind = "open", lane = L, t = t }
	end
	local res = self.game.result(s)
	if res == "finish" then
		-- the moment the king was first struck (the baton's first hit may be on debris)
		local hit = last.king or last.hit or contact
		rec.finish = t * 1000 + floor(hit * 1e6 + 0.5)
		rec.time = t + roundMs(hit)
		ev[#ev + 1] = { kind = "finish", lane = L, t = rec.time }
	elseif res == "out" then
		rec.out, rec.outAt = "early", t
		ev[#ev + 1] = { kind = "earlyKing", lane = L, t = t }
	end
	return ev
end

local function done(rec) return rec.finish ~= nil or rec.out ~= nil end

-- The decided time T, the winner and whether it is final: a function of the lanes'
-- records alone (and a close), so it commutes.
function Race:_decide()
	local rs = self.race
	local T, Tf, racing, lastOut, outs = rs.limit, nil, 0, nil, 0
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if rec.finish then
			local ms = floor(rec.finish / 1000)
			if not Tf or ms < Tf then Tf = ms end
		elseif rec.out then
			outs = outs + 1
			if not lastOut or rec.outAt > lastOut then lastOut = rec.outAt end
		else
			racing = racing + 1
		end
	end
	local decided = Tf ~= nil
	if Tf then T = min(T, Tf) end
	if lastOut and outs >= #rs.lanes - 1 then
		-- every lane but one is out (or all are): decided when the last went out. A lane
		-- that finished is not out: with one racing beside it, its finish decides.
		decided = true
		T = min(T, lastOut)
	end
	local final = true
	local atLimit = false
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if not done(rec) then
			if rec.clock < T then final = false end
			if rec.clock >= rs.limit then atLimit = true end
		end
	end
	if rs.closed then final = true end
	if not decided and not atLimit and not rs.closed then final = false end
	if racing == 0 and not Tf and lastOut then final = true end
	rs.decided = (decided or atLimit or rs.closed) and T or nil
	local was = rs.phase
	if final and rs.decided then
		rs.phase = "over"
		self:_rank()
	elseif rs.decided then
		rs.phase = "photo"
		rs.leader = self:_leader()
		rs.order, rs.winner, rs.how = nil, nil, nil
	else
		rs.order, rs.winner, rs.how = nil, nil, nil
		rs.phase = "race"
		rs.leader = nil
	end
	-- as a session's phase reads to its callers (trust, replay, the api)
	self.phase = rs.phase == "over" and "over" or "throw"
	return was ~= "over" and rs.phase == "over"
end

-- The lanes in finishing order: finished by finish, then lanes still racing by kubbs down
-- and when each got there, then out lanes, the later out first.
function Race:_order()
	local rs = self.race
	local list = {}
	for i, L in ipairs(rs.lanes) do list[i] = L end
	local function key(L)
		local rec = rs.rec[L]
		if rec.finish then return 0, rec.finish, 0 end
		if rec.out then return 2, -rec.outAt, 0 end
		if self.game.liveKey then
			local k2, k3 = self.game.liveKey(self, L)
			return 1, k2, k3
		end
		local at = rec.down > 0 and rec.splits[rec.down] or 0
		return 1, -rec.down, at
	end
	table.sort(list, function(a, b)
		local a1, a2, a3 = key(a)
		local b1, b2, b3 = key(b)
		if a1 ~= b1 then return a1 < b1 end
		if a2 ~= b2 then return a2 < b2 end
		if a3 ~= b3 then return a3 < b3 end
		return a < b
	end)
	return list
end

function Race:_leader()
	return self:_order()[1]
end

-- Two lanes tie for first: the same finish to the microsecond, or (no finish) the same
-- kubbs down at the same ms.
function Race:_tie(o)
	local rs = self.race
	local a, b = rs.rec[o[1]], rs.rec[o[2]]
	if not b then return false end
	if a.finish then return b.finish == a.finish end
	if a.out or b.out then return false end
	if b.finish then return false end
	-- (4.0.8) a game that ranks lanes still in by its own keys ties on them
	if self.game.liveKey then
		local a2, a3 = self.game.liveKey(self, o[1])
		local b2, b3 = self.game.liveKey(self, o[2])
		return a2 == b2 and a3 == b3
	end
	return a.down == b.down and (a.down == 0 or a.splits[a.down] == b.splits[b.down])
end

function Race:_rank()
	local rs = self.race
	local o = self:_order()
	rs.order = o
	local first = rs.rec[o[1]]
	if self:_tie(o) then
		rs.winner, rs.how = nil, "dead heat"
	else
		rs.winner = o[1]
		if first.finish then rs.how = "king"
		elseif first.out then rs.how = "out"
		elseif rs.decided and rs.decided < rs.limit and not rs.closed then rs.how = "last"
		else rs.how = "time" end
	end
	rs.leader = nil
end

-- ---------- actions ----------

local function no(self, why) return { ok = false, why = why, need = self:need() } end

-- Why lane action `a` cannot be taken by its lane now, or nil: facts of the lane alone.
function Race:_laneProblem(a)
	local L = a.lane
	local rec = self.race.rec[L]
	if not rec then return "no such lane" end
	local t = int(a.t)
	if not t or t < 0 then return "no time" end
	if t > self.race.limit then return "past the time limit" end
	if done(rec) then return "that lane is done" end
	-- a close is the race's last action: nothing after it changes the result
	if self.race.closed then return "the race is closed" end
	if t < rec.clock then return "out of order" end
	if a.type == "variant" and a.act == "mark" and t <= rec.clock then return "a mark moves the clock" end
	if a.type == "throw" then
		if t < rec.known then return "too soon" end
		if int(a.seq) ~= self.lanes[L].throws then return "out of step" end
		if self.lanes[L].phase ~= "throw" then return "that lane is not throwing" end
		if self.game.actProblem then return self.game.actProblem(self, L, a) end
	elseif a.act == "land" then
		if self.lanes[L].phase ~= "throw" then return "that lane is not throwing" end
		return self.game.landProblem(self, L, a)
	end
	return nil
end

-- The lane action without the race's fields: what the lane session takes.
local function inner(a)
	local o = copy(a)
	o.lane, o.t, o.to, o.got = nil, nil, nil, nil
	return o
end

function Race:_beforeThrow(L)
	local s = self.lanes[L]
	local st = laneState(self, L)
	st.ids = self.game.standingIds(s)
	return st
end

-- Lane L's throw a (already checked), applied to the lane and recorded.
function Race:_throw(L, a)
	local t = int(a.t)
	local before = self:_beforeThrow(L)
	local r = self.lanes[L]:apply(inner(a))
	if not r.ok then return r end
	local ev = self:_record(L, t, before)
	if self.game.record then
		for _, e in ipairs(self.game.record(self, L, t, before, a)) do ev[#ev + 1] = e end
	end
	return { ok = true, recording = r.recording, events = ev }
end

-- Lane L is about to change: what is kept of a computer's lane (its next action, its text in the
-- snapshot) is made again.
function Race:_touched(L)
	if self._cpu then self._cpu[L] = nil end
	if self._text then self._text[L] = nil end
end

-- Every pending cross event for lane L at or before t, in order.
function Race:_deliver(L, t)
	local rs = self.race
	if not rs.pending then return end
	local due = {}
	local keep = {}
	for _, e in ipairs(rs.pending) do
		if e.to == L and e.at <= t then due[#due + 1] = e else keep[#keep + 1] = e end
	end
	if #due == 0 then return end
	table.sort(due, function(x, y) if x.at ~= y.at then return x.at < y.at end return x.from < y.from end)
	rs.pending = keep
	for _, e in ipairs(due) do self.game.deliver(self, self.lanes[L], e) end
	-- the event changed the lane's match: its throw is set up again from the state alone (as
	-- a restore does), never from the aim the lane's session happens to hold
	self:_touched(L)
	self.lanes[L] = session.restore(self.lanes[L]:snapshot(), nil, nil)
	self.lanes[L]:setControl({ sides = L == self.mine and { "A" } or {}, cpu = self.control.cpu and self:laneCpu(L) })
	if L == self.mine then self.ts = self.lanes[L].ts end
end

-- (4.0.8) Lane L's session is `s` from now on (a game set its pitch up again): under this
-- client's control as the old one was, and still showing the throw the old one just made
-- (its playback and recording are a client's, never saved).
function Race:_setLane(L, s)
	self:_touched(L)
	local old = self.lanes[L]
	if old and old ~= s then
		s.ts.last = old.ts.last
		for k in pairs(LANE_FIELDS) do s[k] = old[k] end
	end
	self.lanes[L] = s
	s:setControl({ sides = L == self.mine and { "A" } or {}, cpu = self.control.cpu and self:laneCpu(L) })
	if L == self.mine then self.ts = s.ts end
end

-- A cross event that comes after its target lane acted past its time: the race is made
-- again from its lanes' starts, every lane action played in order of time then lane, so
-- every event is in place. The result is the one any order of the log gives.
function Race:_rebuildAll()
	local rs = self.race
	local acts = rs.hist.acts
	table.sort(acts, function(x, y)
		local tx, ty = int(x.t), int(y.t)
		if tx ~= ty then return tx < ty end
		return x.lane < y.lane
	end)
	rs.hist.acts = {}
	rs.pending = {}
	self._cpu, self._text = nil, nil
	for _, L in ipairs(rs.lanes) do
		self.lanes[L] = session.restore(json.encode(rs.hist.base[L]), nil, nil)
		rs.rec[L] = newRec(self.game)
	end
	self:setControl({ lanes = self.controlList, cpu = self.control.cpu })
	self.rebuilding = true
	for _, a in ipairs(acts) do
		local r = self:_laneAct(a)
		assert(r.ok, "a race made again refused " .. tostring(r.why))
	end
	self.rebuilding = nil
end

-- A lane's action: a throw, a mark or a leave.
function Race:_laneAct(a, replaying)
	local L, t = a.lane, int(a.t)
	local rs = self.race
	self:_touched(L)
	if rs.pending then self:_deliver(L, t) end
	local res
	if a.type == "throw" then
		res = self:_throw(L, a)
		if not res.ok then return res end
	elseif a.act == "land" then
		local s = self.lanes[L]
		local live = L == self.mine and s.ts or nil
		res = { ok = true, events = self.game.land(self, L, a) }
		-- the person in this lane may be aiming, or in a swing: that is theirs, and stays
		if live and self.lanes[L] ~= s then tw.web.throw.carryAim(self.lanes[L].ts, live) end
	elseif a.act == "mark" then
		rs.rec[L].clock = max(rs.rec[L].clock, t)
		res = { ok = true, events = {} }
	else -- leave
		local rec = rs.rec[L]
		rec.clock, rec.out, rec.outAt = max(rec.clock, t), "left", t
		res = { ok = true, events = { { kind = "left", lane = L, t = t } } }
	end
	if rs.hist then
		-- kept in order of time then lane, whatever order they came in, so the snapshot is one
		-- whatever the order of the log (a lane's own come in its order)
		local h = rs.hist.acts
		local i = #h
		while i > 0 and (int(h[i].t) > t or (int(h[i].t) == t and h[i].lane > L)) do i = i - 1 end
		table.insert(h, i + 1, copy(a))
	end
	if self.game.cross and a.type == "throw" then
		local late = false
		for _, e in ipairs(self.game.cross(self, L, a, res) or {}) do
			e.from, e.at = L, int(e.at)
			assert(e.at and e.at > t and rs.rec[e.to] and e.to ~= L, "a cross event goes to another lane, later")
			local p = rs.pending
			local i = #p
			while i > 0 and (p[i].at > e.at or (p[i].at == e.at and (p[i].from > L or (p[i].from == L and p[i].to > e.to)))) do
				i = i - 1
			end
			table.insert(p, i + 1, e)
			if rs.rec[e.to].clock >= e.at then late = true end
		end
		if late and not self.rebuilding then self:_rebuildAll() end
	end
	return res
end

-- apply(action): a lane's throw { type = "throw", lane, t, seq, ... }, or { type =
-- "variant", act = "mark" | "leave", lane, t }, or (4.2.0, a game with landings) { type =
-- "variant", act = "land", lane, t, got }, or { type = "variant", act = "close", t },
-- or { type = "resign", side } (the lane leaves at its clock). Refused: ok = false and why,
-- and nothing changed.
function Race:apply(a)
	if type(a) ~= "table" then return no(self, "not an action") end
	local rs = self.race
	if a.type == "resign" then
		-- the lane comes from the action alone, so every client puts the same lane out
		local L = a.side
		if L == nil then return no(self, "a resign names its lane") end
		local rec = rs.rec[L]
		if not rec then return no(self, "no such lane") end
		if self:laneCpu(L) then return no(self, "the computer does not leave") end
		a = { type = "variant", act = "leave", lane = L, t = int(a.t) or max(0, rec.clock) }
	end
	local before = rs.phase
	local res
	if a.type == "variant" and a.act == "close" then
		local t = int(a.t)
		if rs.phase ~= "photo" or not rs.decided then return no(self, "nothing to close") end
		if not t or t < rs.decided + self.game.closeWait then return no(self, "too soon") end
		rs.closed = t
		res = { ok = true, events = {} }
	elseif a.type == "throw" or (a.type == "variant" and (a.act == "mark" or a.act == "leave"
		or (a.act == "land" and self.game.land))) then
		if a.act == "leave" and rs.rec[a.lane] and self:laneCpu(a.lane) then return no(self, "the computer does not leave") end
		local why = self:_laneProblem(a)
		if why then return no(self, why) end
		res = self:_laneAct(a)
		if not res.ok then return no(self, res.why or "refused") end
	else
		return no(self, "no such action")
	end
	local ev = res.events or {}
	if self:_decide() then ev[#ev + 1] = { kind = "final", winner = rs.winner } end
	self.events = ev
	return { ok = true, lane = a.lane, recording = res.recording, need = self:need(),
		over = before ~= "over" and rs.phase == "over" }
end

-- ---------- the computer ----------

-- The computer's next action in lane L: its throw, at the time it is ready (its last
-- result known, then its time to aim and swing, drawn from the seed), or a mark at the
-- decided time when its next throw comes after it. nil when the lane is done.
function Race:cpuNext(L)
	local a = self:_cpuKept(L)
	a = a and copy(a)
	-- (4.0.8) the race fields a throw carries, from what this client knows now
	if a and a.type == "throw" and self.game.stamp then self.game.stamp(self, L, a) end
	return a
end

-- The same without the race's fields: the kept table itself, only read.
function Race:_cpuKept(L)
	self._cpu = self._cpu or {}
	local c = self._cpu[L]
	local rec0 = self.race.rec[L]
	local rs = self.race
	local a
	if c and c.batons == rec0.batons and c.clock == rec0.clock and c.decided == rs.decided and c.phase == rs.phase then
		a = c.a
	else
		a = self:_cpuNext(L)
		self._cpu[L] = { batons = rec0.batons, clock = rec0.clock, decided = rs.decided, phase = rs.phase, a = a }
	end
	return a
end

-- free: the seeded throw alone, whatever the other lanes have decided (for checking).
function Race:_cpuNext(L, free)
	local rs, rec, s = self.race, self.race.rec[L], self.lanes[L]
	if done(rec) or s.phase ~= "throw" then return nil end
	if rs.closed and not free then return nil end
	local idx = 0
	for i, x in ipairs(rs.lanes) do if x == L then idx = i end end
	local rng = autothrow.rng(session.mix(self.seed, race.PACE_PURPOSE, idx * 4096 + rec.batons))
	local p = self.game.pace(s.opts.teams.A.players[1].level)
	local u = (rng.next() + rng.next()) / 2
	local think = p.think[1] + (p.think[2] - p.think[1]) * u
	-- The action is seeded by throw count, independently of the pace.
	-- Include rejected attempts even when they push us past the bell.
	local a = s:cpuAction()
	local elapsed = s.ts.cpuAim.clock.seconds * 1000
	local t = rec.known + floor(think + elapsed)
	-- (4.2.0) a kubb that landed while it aimed: never before that
	if self.game.land then t = max(t, rec.clock) end
	if not free and rs.decided and t > rs.decided and rec.clock < rs.decided then
		return { type = "variant", act = "mark", lane = L, t = rs.decided }
	end
	if t > rs.limit then
		if free or rec.clock >= rs.limit then return nil end
		return { type = "variant", act = "mark", lane = L, t = rs.limit }
	end
	if not free and rs.phase == "over" then return nil end
	a.lane, a.t = L, t
	return json.decode(json.encode(a))
end

-- (4.2.0) The kubb that lands next in lane L, as an action, or nil: none is known to be coming, or
-- not before the lane's throw `a`, the decided time or the limit.
function Race:landNext(L, a)
	if not self.game.land then return nil end
	local rs = self.race
	if rs.closed or rs.phase == "over" then return nil end
	local t = self.game.landDue(self, L)
	if not t or t > (rs.decided or rs.limit) or (a and t > a.t) then return nil end
	return { type = "variant", act = "land", lane = L, t = t, got = self.game.landGot(self, L, t) }
end

-- (4.2.0) A kubb due to land at `t` waits, KING_WAIT at most, while the player of this client's
-- lane is in a swing at an open king: the landing would close the king under the swing, and the
-- king put them out.
race.KING_WAIT = 3000
function Race:_landWaits(L, t, now)
	return self.race.rec[L].open and now < t + race.KING_WAIT and tw.web.throw.swingBusy(self.lanes[L].ts)
end

-- What a computer's lane does next: a kubb lands, or its own action (as cpuNext; `kept`: that
-- one's kept table itself, only to be read).
function Race:laneNext(L, kept)
	local a = self:_cpuKept(L)
	local land = self:landNext(L, a)
	if land then return land end
	return kept and a or a and self:cpuNext(L)
end

-- Every computer action due by `now` (ms since GO; default: to the end), applied in order
-- of time, then the host's close once the wait is over. Only where this client throws for
-- the computer. Returns { steps = [{ a, h }], need }.
function Race:cpuPlay(o)
	o = o or {}
	local now = o.now or (self.race.limit + self.game.closeWait)
	local steps = {}
	if not self.control.cpu then return { steps = steps, need = self:need() } end
	for _ = 1, 4000 do
		local best
		for _, L in ipairs(self.race.lanes) do
			if self:laneCpu(L) then
				local a = self:laneNext(L)
				if a and a.t <= now and (not best or a.t < best.t) then best = a end
			end
		end
		if not best then
			local c = self:closeDue(now)
			if not c then break end
			best = c
		end
		local r = self:apply(best)
		assert(r.ok, "cpuPlay: the race refused its own computer: " .. tostring(r.why))
		steps[#steps + 1] = { a = best, h = self:hash() }
	end
	return { steps = steps, need = self:need() }
end

-- The host's close, when the race is decided and nobody has answered for closeWait.
function Race:closeDue(now)
	local rs = self.race
	if rs.phase ~= "photo" or not rs.decided or not now then return nil end
	if now < rs.decided + self.game.closeWait then return nil end
	return { type = "variant", act = "close", t = floor(now) }
end

-- A mark lane L owes now: the race is decided at T and the lane has not got there.
function Race:markDue(L, now)
	local rs, rec = self.race, self.race.rec[L]
	if done(rec) or not now or rs.closed then return nil end
	local T = rs.decided or rs.limit
	if rs.phase == "race" and now < rs.limit then return nil end
	if rec.clock >= T or now < T then return nil end
	return { type = "variant", act = "mark", lane = L, t = min(floor(now), rs.limit) }
end

-- ---------- frames ----------

-- (4.0.12) The computer's throws in slices (docs/SESSION.md "Throws worked out ahead"). A
-- computer's next throw is fixed by the seed and its lane as soon as its last is recorded, seconds
-- before it is due, so its world is run then, a slice a frame, and the frame it is due only
-- records it. A client that slices its own throw (`frame { slice }`) gets this for the computer's.
race.AHEAD = {
	budgetMs = 4,    -- ms a frame when the client's `slice` names none
	most = 10,       -- the most of those a frame when throws are due before they would be done
	late = 16,       -- the same once one is past its time
	hold = 1000,     -- ms past its time a throw may wait for its world, then it is run to the end
	share = 0.25,    -- of the time between frames, at least, while there is work
	guess = 40,      -- ms a throw's world takes, until some have been timed
	margin = 1.5,    -- of what they have taken on average
}

-- The computer's lane due first by `now`, and its action (not to be changed).
function Race:_cpuDue(now)
	local best, lane
	for _, L in ipairs(self.race.lanes) do
		if self:laneCpu(L) then
			local a = self:laneNext(L, true)
			if a and a.t <= now and (not best or a.t < best.t) then best, lane = a, L end
		end
	end
	return lane, best
end

-- Is lane L's throw `a` worked out?
function Race:_aheadDone(L, a)
	local s = self.lanes[L]
	local A = s.ahead
	return A ~= nil and A.job.done and s:aheadIs(A, a)
end

-- Work on the computer's coming throws, the first due first, within b (a `slice`: { budgetMs } |
-- { steps }). behind: this client's own throw is in flight and has had its slice, so only what the
-- computer's throws need to be done by their time is spent. spent: ms this frame has gone on
-- recording one already (a client draws and saves what changed after it), so only what is needed too.
function Race:workAhead(b, behind, spent)
	if not (self.clock and self.control.cpu) or self.race.phase == "over" then return end
	local T, slice = race.AHEAD, tw.web.slice
	local list = {}
	for _, L in ipairs(self.race.lanes) do
		if self:laneCpu(L) then
			local a = self:_cpuKept(L)
			-- (a kubb that lands first would make its world for nothing)
			if a and a.type == "throw" and not self:_aheadDone(L, a) and not self:landNext(L, a) then list[#list + 1] = { L = L, a = a } end
		end
	end
	local host = slice.hostClock()
	local at = host and host()
	-- the time from one call to the next, for how much of the work each must do
	local gap = at and self._aheadAt and min(250, max(0, at - self._aheadAt)) or 16
	self._aheadAt = at
	if #list == 0 then return end
	table.sort(list, function(x, y) if x.a.t ~= y.a.t then return x.a.t < y.a.t end return x.L < y.L end)
	b = type(b) == "table" and b or {}
	local steps = type(b.steps) == "number" and b.steps or (not host and slice.tune.steps) or nil
	local budget
	if not steps then
		local base = type(b.budgetMs) == "number" and b.budgetMs or T.budgetMs
		local cost = (self._aheadCost or T.guess) * T.margin
		local now = self.clock + (self._clockAt and at - self._clockAt or 0)
		local sum, need = 0, 0
		for _, x in ipairs(list) do
			local A = self.lanes[x.L].ahead
			sum = sum + max(cost / 4, cost - (A and A.job.totalMs or 0))
			need = max(need, sum * gap / max(gap, x.a.t - now))
		end
		-- a quarter of a slow device's longer frame too, so that it is seldom behind
		budget = min(base * (list[1].a.t <= now and T.late or T.most), (behind or spent) and need or max(base, gap * T.share, need)) - (spent or 0)
	end
	for _, x in ipairs(list) do
		if steps and steps <= 0 or budget and budget <= 0 then return end
		local s = self.lanes[x.L]
		local A = s.ahead
		if not A or not s:aheadIs(A, x.a) then A = s:throwAhead(x.a) end
		local before = A.job.steps
		slice.resume(A.job, steps and { steps = steps } or { budgetMs = budget })
		if steps then steps = steps - (A.job.steps - before) else budget = budget - (host() - at); at = host() end
		if A.job.done and host then
			self._aheadCost = self._aheadCost and self._aheadCost * 0.8 + A.job.totalMs * 0.2 or A.job.totalMs
		end
	end
end

-- One frame. inp = the lane session's frame input and `now` (ms since GO). The person's
-- lane aims and throws (its release once its last result is known, after GO), the
-- computer's lanes throw when they are ready (the host), and marks and the close go when
-- they are due. Returns the local lane's frame (dial, camera, aim, event, recording) with
-- `actions`, every action this frame made, in the order to send them, and the need.
-- (4.0.6) `hashes[i]` is the race's hash just after actions[i] (the api's `hash` then), so
-- each action carries its own when a frame makes several; false for a sliced throw, whose
-- hash is the `later` result's `hash`.
-- (4.0.12) With `slice` the computer's throws are worked out ahead (workAhead), a frame records at
-- most one of them, and one whose world is not done waits: neither longer than race.AHEAD.hold. They go in
-- their own order whatever the slices, and before this lane's throw, a mark or the close.
function Race:frame(inp)
	inp = inp or {}
	if inp.now ~= nil then self:setClock(inp.now) end
	local now = self.clock
	local out = { actions = {}, hashes = {} }
	local host = tw.web.slice.hostClock()
	local began = host and host()
	local function sent(a)
		local r = self:apply(a)
		assert(r.ok, "frame: the race refused its own action: " .. tostring(r.why))
		-- (4.2.0) on a server's race a landing is the server's to say: this is it, seen on time
		if self.served then out.landed = true; return self:_ahead(a) end
		out.actions[#out.actions + 1] = a
		out.hashes[#out.hashes + 1] = self:hash()
	end
	local L = self.mine
	-- (4.2.0) the kubb that has reached this lane, whether its player throws or not
	local function landing()
		if not (L and now) or self.slicing then return nil end
		local a = self:landNext(L)
		if a and a.t <= now and not self:_landWaits(L, a.t, now) then return a end
	end
	-- the computer's actions due by now, in order: `most` of them, or (nil) every one, and no
	-- more than 16 unless `all` (4.0.14: a page back from a long pause, before this lane's own).
	-- The kubbs that land in this lane come among them, by their times; `thrown`: its throw has
	-- left, and what lands comes after it
	local function computers(most, all, thrown)
		if not now then return end
		local n = 0
		while all or n < 16 do
			local K, a
			if self.control.cpu then K, a = self:_cpuDue(now) end
			local mine
			if not thrown then mine = landing() end
			if mine and (not K or mine.t < a.t) then
				sent(mine)
			elseif not K then
				break
			else
				-- (a computer's throw this lane's landing waits for is not put off)
				n = n + 1
				if most and not mine and now - a.t < race.AHEAD.hold
					and (n > most or (a.type == "throw" and not self:_aheadDone(K, a))) then
					break
				end
				sent(self:laneNext(K))
			end
		end
	end
	-- (a game with landings: after a long pause all of it goes first, before this lane's throw can)
	computers(inp.slice and 1 or nil, self.game.land and L ~= nil and not done(self.race.rec[L]))
	if L and now and not self.served and self:markDue(L, now) then
		computers(nil, true)
		local m = self:markDue(L, now)
		if m then sent(m) end
	end
	if L and now and now >= 0 and now <= self.race.limit then
		local rec = self.race.rec[L]
		-- unsliced, a throw is worked out in the frame of its release: what was due goes first
		if not inp.slice and not self.slicing and now >= rec.known then computers(nil, true) end
		if not self.slicing and self.race.phase ~= "over" and not self.race.closed and not done(rec)
			and now >= rec.known and self.lanes[L].phase == "throw" then
			local before = self:_beforeThrow(L)
			local fi = copy(inp)
			fi.now = nil
			local o = self.lanes[L]:frame(fi)
			for k, v in pairs(o) do if k ~= "action" and k ~= "need" then out[k] = v end end
			if o.action then
				local a = o.action
				if o.later then
					-- the computer's that were due go first, as they do unsliced
					computers(nil, true, true)
					-- one of them ended the race: this throw was never made
					if self.race.phase == "over" then a, out.event, out.later = nil, nil, nil end
				end
				if a then
					a.lane, a.t = L, max(floor(now), rec.clock, rec.known)
					if self.race.pending then
						-- a cross game: the throw goes through apply so its events are delivered first
						error("frame: a game with cross events throws through apply")
					end
					if self.game.stamp then self.game.stamp(self, L, a) end
					if self.served then a.seen = rec.landed end
					local function finish()
						local ev = self:_record(L, a.t, before)
						if self.game.record then
							for _, e in ipairs(self.game.record(self, L, a.t, before, a)) do ev[#ev + 1] = e end
						end
						if self:_decide() then ev[#ev + 1] = { kind = "final", winner = self.race.winner } end
						self.events = ev
					end
					if o.later then
						-- a sliced throw: the lane runs it in `later`, and the race records it then
						local later = o.later
						self.slicing = true
						out.later = function()
							local r = later()
							self.slicing = nil
							finish()
							if self.served then self:_ahead(a); self:_takeHeld() end
							r.need = self:need()
							r.over = self.race.phase == "over"
							r.events = self.events
							r.hash = self:hash()
							return r
						end
					else
						finish()
						if self.served then self:_ahead(a) end
					end
					out.actions[#out.actions + 1] = a
					-- (`x and false or y` is always y in Lua: an explicit branch)
					local h = false
					if not o.later then h = self:hash() end
					out.hashes[#out.hashes + 1] = h
				end
			end
		end
	end
	-- (4.0.6) never while a sliced throw is in flight: the close comes on a later frame, after
	-- the throw is recorded and its hash taken, so each hash is the race a peer will reach
	if now and self.control.cpu and not self.slicing and not (inp.slice and self:_cpuDue(now)) then
		local c = self:closeDue(now)
		if c then sent(c) end
	end
	-- this lane's own throw has the frame it is released in to itself
	if inp.slice and not out.later then
		self:workAhead(inp.slice, false, #out.actions > 0 and host and host() - began or nil)
	end
	out.over = self.race.phase == "over"
	out.need = self:need()
	return out
end

-- A lane's last throw at shown time t (lane absent: this client's).
function Race:showAt(t, L)
	local K = L or self.mine or self.race.lanes[1]
	local s = self.lanes[K]
	local r = s and s:showAt(t)
	if type(r) == "table" then r.lane = K end
	return r
end

-- Could `a` be lane a.lane's next throw (the api's checkThrow)? { ok, why }.
function Race:checkThrow(a)
	if type(a) ~= "table" or a.type ~= "throw" then return { ok = false, why = "not a throw" } end
	local why = self:_laneProblem(a)
	if why then return { ok = false, why = why } end
	return self:raceCheck(a)
end

-- The session that draws lane L's throws (session/projection fits its camera to them).
function Race:laneSession(L) return self.lanes[L] end

-- ---------- what a client is shown ----------

function Race:raceView()
	local rs = self.race
	local v = { game = rs.game, phase = rs.phase, limit = rs.limit, countdown = self.game.countdown,
		kubbs = self.game.kubbs, known = self.game.knownGrace,
		decided = rs.decided, leader = rs.leader, winner = rs.winner, how = rs.how, order = rs.order,
		lane = self.mine, lanes = {}, events = self.events or {} }
	if self.clock and self.clock < 0 and rs.phase == "race" then v.phase = "countdown" end
	if not self.clock and rs.phase == "race" then
		local any = false
		for _, L in ipairs(rs.lanes) do if rs.rec[L].clock >= 0 then any = true end end
		if not any then v.phase = "ready" end
	end
	for _, L in ipairs(rs.lanes) do
		local rec, s = rs.rec[L], self.lanes[L]
		v.lanes[L] = { down = self.game.downList(s), left = self.game.left(s), kingOpen = rec.open,
			batons = rec.batons, splits = copy(rec.splits), time = rec.time, out = rec.out, clock = rec.clock,
			known = rec.known, cpu = self:laneCpu(L), name = s.opts.teams.A.players[1].name,
			last = self.last and self.last[L] and copy(self.last[L]) or nil }
		if self.served then
			v.lanes[L].nextAt = self.nextAts and self.nextAts[L]
		elseif v.lanes[L].cpu then
			-- when the computer's next throw is due (ms since GO), from its seeded pace
			local nx = self:cpuNext(L)
			v.lanes[L].nextAt = nx and nx.type == "throw" and nx.t or nil
		end
	end
	-- (4.0.8) every person is done and computers are still racing: a client that throws for
	-- the computer may play the rest at once (docs/CLIENTS.md "4.0.8": cpuPlay in slices)
	if rs.phase ~= "over" then
		local people, peopleIn, cpuIn = 0, 0, 0
		for _, L in ipairs(rs.lanes) do
			local cpu, d = self:laneCpu(L), done(rs.rec[L])
			if not cpu then people = people + 1 end
			if not d then if cpu then cpuIn = cpuIn + 1 else peopleIn = peopleIn + 1 end end
		end
		if people > 0 and peopleIn == 0 and cpuIn > 0 then v.computersOnly = true end
	end
	if self.game.view then self.game.view(self, v) end
	v.id, v.rev, v.name = rs.id, rs.rev, tw.modes.get(rs.id).name
	return v
end

function Race:need()
	local rs = self.race
	local out
	if rs.phase == "over" then
		out = { kind = "over", winner = rs.winner, how = rs.how, title = self.game.title,
			lines = self.game.lines(self) }
	elseif self.mine and not done(rs.rec[self.mine]) and self.lanes[self.mine].phase == "throw" then
		out = self.lanes[self.mine]:need()
		out.lane = self.mine
	else
		out = { kind = "wait", cpu = false, ["local"] = false }
	end
	out.variant = self:raceView()
	out.throws = self:totalThrows()
	return out
end

-- A race has no halves to count (Session:standing): its lanes' counts are in the view.
function Race:standing() return nil end

function Race:totalThrows()
	local n = 0
	for _, L in ipairs(self.race.lanes) do n = n + self.lanes[L].throws end
	return n
end

-- The local lane's view, with the race's need and every other lane's pieces.
function Race:view()
	local L = self.mine or self.race.lanes[1]
	local v = self.lanes[L]:view()
	v.need = self:need()
	v.lanes = {}
	for _, K in ipairs(self.race.lanes) do
		if K ~= L then v.lanes[K] = { items = self.lanes[K]:view().items } end
	end
	v.lane = L
	return v
end

-- ---------- snapshot ----------

function Race:snapshotTable()
	local lanes = {}
	for _, L in ipairs(self.race.lanes) do lanes[L] = self.lanes[L]:snapshotTable() end
	return { v = session.snapshotVersion, engine = session.engineTag, opts = self.opts,
		throws = self:totalThrows(), race = self.race, lanes = lanes }
end

-- (4.0.12) A computer's lane changes only by its own action, so its text is kept between them: a
-- hash after one lane's throw writes that lane, not all of them.
function Race:snapshot()
	local lanes = {}
	self._text = self._text or {}
	for _, L in ipairs(self.race.lanes) do
		local s = self.lanes[L]
		if self:laneCpu(L) then
			local k = self._text[L]
			if not k or k.s ~= s then
				k = { s = s, text = json.raw(json.encode(s:snapshotTable())) }
				self._text[L] = k
			end
			lanes[L] = k.text
		else
			lanes[L] = s:snapshotTable()
		end
	end
	return json.encode { v = session.snapshotVersion, engine = session.engineTag, opts = self.opts,
		throws = self:totalThrows(), race = self.race, lanes = lanes }
end
function Race:hash() return session.fnv(self:snapshot()) end

-- ---------- trust (session/trust) ----------

-- May member `from` send `a` now? nil, or why. A lane's person sends that lane's actions;
-- the host sends a computer lane's and the close.
function Race:raceSender(a, from, ctx, hosts)
	if type(a) ~= "table" then return "not an action" end
	if a.type == "variant" and a.act == "close" then
		if hosts[from] then return nil end
		return "the close is the host's"
	end
	if a.type == "resign" and a.side == nil then return "a resign names its lane" end
	local L = a.type == "resign" and a.side or a.lane
	local s = L ~= nil and self.lanes[L] or nil
	if not s then return nil end -- the engine refuses it
	if self:laneCpu(L) then
		if hosts[from] then return nil end
		return "the computer's lane is the host's", "cpu"
	end
	local p = s.opts.teams.A.players[1]
	local key = p.key
	-- (4.1.4) on a pitch of lanes the host may also say that a person has gone (its server judges
	-- whether they have). Nothing else of theirs is the host's.
	if self.game.pitch and a.type == "variant" and a.act == "leave" and hosts[from] and key ~= from then
		return self:_goneProblem(L, a)
	end
	if key and key ~= "" then
		if key == from then return nil end
		return "an action for another lane"
	end
	local list = type(ctx) == "table" and type(ctx.players) == "table" and ctx.players[L] or nil
	for _, q in ipairs(type(list) == "table" and list or {}) do if type(q) == "table" and q.id == from then return nil end end
	return "an action for another lane"
end

-- (4.1.4) Why the host's `leave` for lane L cannot be, or nil. With every other lane out, one that
-- goes after the last of them was the last lane in, and the order would make it the winner: the
-- host's `leave` is then from before that, at the lane's own `clock` (when it last acted).
function Race:_goneProblem(L, a)
	local last
	for _, K in ipairs(self.race.lanes) do
		local rec = self.race.rec[K]
		if K ~= L then
			if not rec.out then return nil end
			last = max(last or 0, rec.outAt)
		end
	end
	local t = int(a.t)
	if last and t and t >= last then return "gone after every other lane was out" end
	return nil
end

-- The live check: a computer lane's action must be exactly its own.
-- `ending`: the check at the end (a replay), which may hold an action to more than a live
-- peer can (4.0.8: Kubb 99's lower bound on `got`).
-- (4.0.14) `oneDevice`: with `ending`, the log is of a race one device played every lane of.
function Race:raceCheck(a, ending, oneDevice)
	if type(a) ~= "table" then return { ok = false, why = "not an action" } end
	local L = a.lane
	-- (4.0.8) a game's own check of what a throw says it knew (modes/speed/many.lua: `got`)
	if L and self.lanes[L] and (a.type == "throw" or a.act == "land") and self.game.checkProblem and not self:_laneProblem(a) then
		local why = self.game.checkProblem(self, L, a, ending == true, oneDevice == true)
		if why then return { ok = false, computer = self:laneCpu(L) or nil, why = why } end
	end
	if L and self.lanes[L] and self:laneCpu(L) and (a.type == "throw" or a.act == "mark") then
		-- held to its own lane alone, so another lane's news never makes a sent computer
		-- action wrong: a throw is the seeded one, a mark comes before the seeded throw
		-- compared by value, not by text: an action that went through JavaScript has lost the
		-- ".0" of its whole floats (22.0 comes back as 22), and 22 == 22.0 exactly
		local mine = self:_cpuNext(L, true)
		if a.type == "throw" then
			-- (4.0.8) `to` and `got` come from what the host knew; the race holds them to their
			-- bounds (actProblem), the throw itself to the seed
			local cmp = a
			if self.game.stamp then cmp = copy(a); cmp.to, cmp.got = nil, nil end
			local diff = mine == nil and "the computer has no throw now"
				or tw.web.check.firstDiff(cmp, mine)
			if diff then
				return { ok = false, computer = true, why = "not the computer's own action: " .. tostring(diff) }
			end
		else
			local t = int(a.t)
			if not (t ~= nil and (mine == nil or t < mine.t)) then
				return { ok = false, computer = true, why = "not the computer's own action: t" }
			end
		end
	elseif L and self.lanes[L] and a.type == "throw" and not self:laneCpu(L) and tw.web.check then
		-- a person's throw, held to the dial in its own lane
		if self:_laneProblem(a) then return { ok = true } end -- the race refuses it itself
		return tw.web.check.throw(self.lanes[L], inner(a))
	end
	return { ok = true }
end

-- Why an action's t does not fit its stamp: ts the pitch's stamp, go the server's GO (both
-- ms on the server's clock). nil when it fits.
function race.stampProblem(a, ts, go)
	if type(a) ~= "table" or a.t == nil then return nil end
	local t = int(a.t)
	if not t then return "no time" end
	if type(ts) ~= "number" or type(go) ~= "number" then return nil end
	if t < (ts - go) - race.ALLOWANCE then return race.OLDER end
	-- the host closes no sooner than its own clock says: a close from the future would cut
	-- off a finish still on its way
	if a.act == "close" and t > (ts - go) + race.ALLOWANCE then return "a close later than its message" end
	return nil
end

-- A finished race's facts for lane L (chips and badges).
function Race:facts(L)
	local rs = self.race
	local rec = rs.rec[L]
	if not rec then return nil end
	local place
	for i, x in ipairs(rs.order or {}) do if x == L then place = i end end
	-- the rival the computer plays, at its best level (absent against people only)
	local RANK = { beginner = 1, club = 2, pro = 3 }
	local vsBot
	for _, x in ipairs(rs.lanes) do
		if x ~= L and self:laneCpu(x) then
			local lv = self.lanes[x].opts.teams.A.players[1].level or "club"
			if not vsBot or (RANK[lv] or 0) > (RANK[vsBot] or 0) then vsBot = lv end
		end
	end
	local result
	if rs.phase == "over" then
		if rs.winner == nil then result = "tied" elseif rs.winner == L then result = "won" else result = "lost" end
	end
	local f = { result = result, won = rs.winner == L, place = place, lanes = #rs.lanes, finished = rec.finish ~= nil,
		time = rec.time, batons = rec.batons, down = rec.down, earlyKing = rec.out == "early" or nil,
		left = rec.out == "left" or nil, resigned = rec.out == "left", vsBot = vsBot, how = rs.how,
		-- (4.0.8) the computer plays this lane, by the race's own seating (absent on a person's)
		cpu = self:laneCpu(L) or nil }
	-- (4.0.11) what the game itself has to say of the lane
	if self.game.facts then self.game.facts(self, L, f) end
	return f
end

-- The seats a finished race has facts for: every lane (modeFacts).
function Race:factSides() return copy(self.race.lanes) end

-- The race's whole view, copied (the api keeps it while a sliced throw is in flight).
function Race:copyView()
	return json.decode(json.encode(self:view()))
end

-- Every logged action held to its stamp (race.stampProblem): log = [{ a, ts }], started =
-- the start frame's stamp (GO is it plus the countdown). Returns why, at which entry, or
-- nil and stamped = true when every action had its stamp and passed (a missing stamp is
-- never a pass), and (4.0.8) how late each lane's actions were: late[L] = { most, over,
-- last }, ms its stamp was after its t at worst, how many were over race.ALLOWANCE, and its
-- last throw's (a person's lanes only; ms from the stamps, never below 0).
-- `report`: lateness is reported, never a refusal (the check holds its own limits); without
-- it a throw over the allowance is refused, as before.
function Race:stampsProblem(log, started, report)
	local late = {}
	if type(started) ~= "number" then return nil, false, nil, late end
	local go = started + self.game.countdown
	local all, over = true, false
	for i, e in ipairs(type(log) == "table" and log or {}) do
		local a = type(e) == "table" and e.a
		if type(e.ts) ~= "number" then
			all = false
		elseif type(a) == "table" and not (a.lane ~= nil and self.lanes[a.lane] and self:laneCpu(a.lane)) then
			-- a computer lane's t is drawn from the seed and checked exactly, not read off a
			-- clock: a host back from a pause sends overdue ones late, rightly
			local why = race.stampProblem(a, e.ts, go)
			local t = int(a.t)
			if a.lane ~= nil and self.lanes[a.lane] and t then
				local by = max(0, floor(e.ts - go - t))
				local x = late[a.lane] or { most = 0, over = 0 }
				late[a.lane] = x
				if by > x.most then x.most = by end
				if by > race.ALLOWANCE then x.over, over = x.over + 1, true end
				if a.type == "throw" then x.last = by end
			end
			if why == race.OLDER then over = true end -- not proven, whatever it is (a close too)
			if why and not (report and why == race.OLDER) then return why, false, i, late end
		end
	end
	return nil, all and not over, nil, late
end

-- (4.0.8) Whether the same lane wins once each lane's finish is moved back by whatever its
-- last throw was late beyond race.ALLOWANCE (late: stampsProblem's). A lane still racing
-- when the race was decided could have finished in the time added, unless its clock had
-- gone past the moved finish. True when nothing moves; nil while the race is not over.
function Race:sameWinnerLate(late)
	local rs = self.race
	if rs.phase ~= "over" then return nil end
	local function excess(L)
		local x = late and late[L]
		return x and x.last and max(0, x.last - race.ALLOWANCE) or 0
	end
	-- in microseconds, as finishes are ranked (a photo finish inside one ms holds); only a
	-- finish moves (a lane out or still racing has none to move)
	local F, moved, oldMin = {}, false, nil
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if rec.finish then
			F[L] = rec.finish + excess(L) * 1000
			if excess(L) > 0 then moved = true end
			if not oldMin or rec.finish < oldMin then oldMin = rec.finish end
		end
	end
	if not moved then return true end
	local newMin
	for _, x in pairs(F) do if not newMin or x < newMin then newMin = x end end
	-- the lanes in front, before and after: the winner, or the lanes of a dead heat
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		local wasFirst = rs.winner == L or (rs.winner == nil and rec.finish ~= nil and rec.finish == oldMin)
		local isFirst = F[L] ~= nil and F[L] == newMin
		if wasFirst ~= isFirst then return false end
		-- a lane still racing when it was decided could have finished in the time added
		if not rec.finish and not rec.out and rec.clock * 1000 < newMin then return false end
	end
	return true
end

-- (4.0.15) Whether a finished race between people is too close to call: judged by each racer's own
-- times it has one winner, and by when their last throws reached the pitch another (late:
-- stampsProblem's, each lane moved by its `last`). A computer's lane has no line, so it is
-- in none of this. A lane that never finished was racing until the winner's throw reached it,
-- and whatever it threw by then is in the log: nothing of its came first.
function Race:tooCloseLate(late)
	local rs = self.race
	local W = rs.winner
	local function by(L) return late and late[L] and late[L].last end
	if rs.phase ~= "over" or not W or not by(W) then return false end
	local won = rs.rec[W]
	-- the kubbs a lane had down by the limit, and when it got there
	local function down(L)
		local n, at = 0, 0
		for _, t in ipairs(rs.rec[L].splits) do
			if t + by(L) <= rs.limit then n, at = n + 1, t + by(L) end
		end
		return n, at
	end
	for _, L in ipairs(rs.lanes) do
		local rec = rs.rec[L]
		if L ~= W and by(L) then
			if rs.how == "king" then
				if rec.finish and rec.finish + by(L) * 1000 <= won.finish + by(W) * 1000 then return true end
			elseif rs.how == "out" then -- the last to go out wins
				if rec.outAt + by(L) >= won.outAt + by(W) then return true end
			elseif rs.how == "time" and not rec.out and not self.game.liveKey then -- one out is behind any still in
				local n, at = down(L)
				local wn, wat = down(W)
				if n > wn or (n == wn and at <= wat) then return true end
			end
		end
	end
	return false
end

tw.speedRace = race
