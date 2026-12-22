-- Speed Kubb (4.0.0, preview; MODES.md "Speed Kubb"): games played for speed. Its first,
-- King Race (`kingrace`): every player on a lane of their own, side by side, endless
-- batons, every throw from the baseline; clear the five baseline kubbs, then the first
-- king down wins. A king down early loses. After 5 minutes the most kubbs down wins.
-- Races are modes/speed/race.lua (docs/notes/races.md); this file is the lane's rules and
-- King Race's description of itself to the race.
import "core/modes"
import "modes/speed/race"
import "modes/speed/many"

local race = tw.speedRace
local rules = tw.rules

local GAMES = { kingrace = true, many = true }
local LEVELS = { beginner = true, club = true, pro = true }

-- ---------- the lane's rules: Kubb with the turn taken out ----------

local Lane = {}

-- The six batons come back after every baton: the turn never ends, so nothing is thrown
-- back in and every throw is from the baseline.
function Lane:_afterBaton()
	if self.phase == "over" then return end
	self.batonIndex, self.batonsLeft = 0, self.batonsTotal
end

-- ---------- King Race, as the race sees it ----------

-- The computer's time to aim and swing a baton after its last result is known, ms: think
-- drawn between the two (a triangle), swing about as given. Set, not yet measured against
-- real races: on 3.3.2 the modelled person needs about 21 batons to clear the king and the
-- Beginner 24; taking an ordinary player to need about 4 s to aim and swing after a result,
-- Beginner's 4.2 s on average makes it a close race for them, a little slower. Club and Pro
-- are quicker hands as well as better ones.
local PACE = {
	beginner = { think = { 2000, 4200 }, swing = 1100 },
	club = { think = { 1600, 3400 }, swing = 1000 },
	pro = { think = { 1200, 2600 }, swing = 900 },
}

local function baseIds(s)
	local out = {}
	for _, k in ipairs(s.m.game:baseKubbs("B")) do out[#out + 1] = k.id end
	return out
end

local KR = {
	id = "kingrace", name = "King Race",
	limit = 300000,      -- 5 minutes
	countdown = 3000,    -- GO is the start's stamp plus this
	closeWait = 5000,    -- the host closes a decided race nobody else answers after this
	knownGrace = 500,    -- a result is known this long after the baton first touches
	kubbs = 5,           -- the baseline kubbs a lane knocks down before its king
	title = "King Race",
}
function KR.laneVariant(vo, L) return { game = (vo and vo.game) or "kingrace", lane = L } end
function KR.progress(s) return KR.kubbs - #s.m.game:baseKubbs("B") end
function KR.open(s) return s.m.game:allDown("B") end
function KR.left(s) return #s.m.game:baseKubbs("B") end
function KR.standingIds(s) return baseIds(s) end
function KR.downIds(s, before)
	local now = {}
	for _, id in ipairs(baseIds(s)) do now[id] = true end
	local out = {}
	for _, id in ipairs(before or {}) do if not now[id] then out[#out + 1] = id end end
	return out
end
function KR.downList(s)
	local g, out = s.m.game, {}
	for _, id in ipairs(g.ids) do
		local k = g.kubbs[id]
		if k.kind == "base" and k.half == "B" and k.where ~= "pitch" then out[#out + 1] = id end
	end
	return out
end
-- "finish" (the king down with the five), "out" (the king down early), or nil
function KR.result(s)
	local g = s.m.game
	if g.phase ~= "over" then return nil end
	if g.how == "king" then return "finish" end
	return "out"
end
function KR.pace(level) return PACE[level] or PACE.club end

local function clockText(ms)
	if not ms then return "" end
	local s = ms / 1000
	return string.format("%d:%04.1f", math.floor(s / 60), s - 60 * math.floor(s / 60))
end
KR.clockText = clockText

function KR.lines(r)
	local rs, out = r.race, {}
	for i, L in ipairs(rs.order or rs.lanes) do
		local rec, name = rs.rec[L], r.lanes[L].opts.teams.A.players[1].name
		local what
		if rec.time then what = clockText(rec.time)
		elseif rec.out == "early" then what = "king down early"
		elseif rec.out == "left" then what = "left"
		else what = rec.down .. " of 5 down" end
		out[i] = i .. ". " .. name .. "  " .. what
	end
	return out
end

-- The race itself: a match of King Race is made here (session.new and session.restore ask
-- the game's `race`); a lane's own options (they name the lane) make a plain match.
local function raceOf(game)
	return {
		new = function(o)
			local vo = o.variantOptions
			if type(vo) == "table" and vo.lane ~= nil then return nil end
			return race.new(game, o)
		end,
		restore = function(d, control, opts) return race.restore(game, d, control, opts) end,
		rename = function(o, names) return race.renameOptions(o, names) end,
	}
end
local KR_RACE = raceOf(KR)

-- (4.0.8) the second game: modes/speed/many.lua, on King Race's lane
local MANY = tw.speedMany
for _, k in ipairs { "progress", "open", "left", "standingIds", "downIds", "downList", "pace", "clockText",
	"countdown", "closeWait", "knownGrace", "kubbs" } do
	MANY[k] = KR[k]
end

-- ---------- the definition ----------

local function begin(g, opts)
	g.variant.game = opts and opts.game or "kingrace"
	g.variant.lane = opts and opts.lane or nil
end

local def = tw.modes.define {
	id = "speed", name = "Speed Kubb", preview = true, rev = 1,
	games = { { id = "kingrace", name = "King Race", play = "race", race = KR_RACE },
		{ id = "many", name = MANY.name, play = "race", race = raceOf(MANY),
			-- (4.0.9) its lanes have a field: kubbs beside a pitch's ten
			spareKubbs = MANY.spareKubbs,
			-- and its rules a number of their own (docs/notes/races.md "Kubb 99")
			rules = MANY.rules,
			begin = function(g, opts) begin(g, opts); g.variant.rules = MANY.rules; MANY.addSpares(g) end } },
	-- one throw level for everybody, so a race is the same for both (Jamie, 12-21); the
	-- computer keeps its three skills
	throwLevels = { "standard" },
	words = { kingrace = true, many = true, C = true, D = true, E = true, F = true, G = true, H = true },
	scenes = { { id = "speedway", name = "The Speedway", surfaces = { "grass" }, sets = { "classic" },
		ground = { patch = 0 } } },
	Game = Lane,
	-- { game = "kingrace", players? = [{ name, level?, cpu?, key? }] (3 to 8 lanes; absent:
	-- the two sides' players), lane? (a lane's own options, made by the race) }
	options = function(o)
		local game = o.game or "kingrace"
		if not GAMES[game] then error("newMatch: Speed Kubb has no game " .. tostring(game), 0) end
		local out = { game = game }
		-- (4.0.9) the number of the game's own rules: the race writes it, and refuses another's
		if o.rules ~= nil then
			if math.tointeger(o.rules) == nil then error("newMatch: no rules " .. tostring(o.rules), 0) end
			out.rules = math.tointeger(o.rules)
		end
		if o.lane ~= nil then
			local ok = false
			for _, L in ipairs(race.LETTERS) do if o.lane == L then ok = true end end
			if not ok then error("newMatch: no lane " .. tostring(o.lane), 0) end
			out.lane = o.lane
			-- (4.0.8) a lane set up fresh plays its next round (modes/speed/many.lua)
			if o.round ~= nil then
				if math.tointeger(o.round) == nil or o.round < 1 or o.round > 999 then
					error("newMatch: no round " .. tostring(o.round), 0)
				end
				out.round = math.tointeger(o.round)
			end
		end
		if o.players ~= nil then
			if type(o.players) ~= "table" or #o.players < 2 or #o.players > race.MAX_LANES then
				error("newMatch: a race has 2 to " .. race.MAX_LANES .. " players", 0)
			end
			out.players = {}
			for i, p in ipairs(o.players) do
				if type(p) ~= "table" or type(p.name) ~= "string" or p.name == "" then
					error("newMatch: a racer has a name", 0)
				end
				if p.level ~= nil and not LEVELS[p.level] then error("newMatch: no level " .. tostring(p.level), 0) end
				out.players[i] = { name = p.name, level = p.level, cpu = p.cpu == true or nil,
					key = type(p.key) == "string" and p.key or nil }
			end
		end
		return out
	end,
	begin = begin,
	resolved = function(m, res, o)
		-- the race reads when the baton first touched, first struck anything and when the king
		-- was first struck, by the baton or by what it sent flying (never saved)
		local fc, fh = res.firstContact, res.firstHit
		local king = m.game.king and res.bodies and res.bodies[m.game.king.id]
		m.raceLast = { contact = fc and fc.t, hit = fh and fh.t, king = king and king.touchT, time = res.time }
		-- (4.0.9) the base kubbs struck too early and stood up again (II.B.4a)
		if not (o and o.illegal) then
			for _, id in ipairs(res.toppled or {}) do
				local k = m.game.kubbs[id]
				if k and k.kind == "base" and k.half == "B" and k.where == "pitch" then
					local e = m.raceLast.early or {}
					m.raceLast.early, e[#e + 1] = e, id
				end
			end
		end
	end,
	view = function(s)
		local v = s.m.game.variant
		return { game = v.game, lane = v.lane }
	end,
	facts = function(s, side) return s.facts and s:facts(side) or nil end,
}

-- King Race as the race sees it (tests reach it here)
def.kingrace = KR
