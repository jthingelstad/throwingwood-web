-- Baseball Kubb: the mode's definition (core/modes). The rulebook is modes/baseball/rules.
import "core/tw"
import "core/debris"
import "core/frame"
import "core/modes"
import "modes/baseball/rules"

local baseball, debris, frame, pitch = tw.baseball, tw.debris, tw.frame, tw.pitch
local other = tw.pitch.other

local def = { id = "baseball", name = "Baseball Kubb", preview = true, rev = 4, pressHand = "level", seats = 1,
	batons = 6, togo = true, Game = baseball.Game,
	choices = { { id = "innings", name = "Innings", default = baseball.INNINGS, choices = {} } },
	scenes = { { id = "ballpark", name = "Ballpark", surfaces = { "grass" }, sets = { "classic" } } } }

for n = baseball.INNINGS, 9 do
	def.choices[1].choices[n - baseball.INNINGS + 1] = { value = n, label = tostring(n), text = n .. " innings" }
end

-- Every fixed string the mode writes into a saved game: its state's values, then its rulings.
def.words = {}
for w in ([[baseball choose place play throwoff over top bottom hit miss
	run strike king half joined final field returned refill illegal early base order
	strikes batons walkoff innings kings resigned]]):gmatch("%S+") do def.words[w] = true end
for _, w in ipairs { "1 run", "king: 1 run", "king on the rebound: 1 run", "king down early: a run and a king to the other side",
	"throw-off: hit", "throw-off: miss" } do
	def.words[w] = true
end
for w in pairs(baseball.LENGTHS) do def.words[w] = true end
for n = 2, 10 do def.words[n .. " runs"] = true end
for n = 1, baseball.STRIKES do def.words["strike " .. n] = true end

def.begin = baseball.begin

function def.firstDecided(s, side)
	s.m.game:lagWon(side)
end

-- ---------- the computer's choices ----------

-- The last bat: it knows what it needs in the last inning, and has the last reply in a throw-off.
function def.cpu(s)
	local g = s.m.game
	if g.variant.phase == "choose" then return { act = "choose", bat = "last" } end
	-- a kubb left standing goes where a person is offered it first
	if g.variant.phase == "place" then return { act = "place", kubb = g.variant.place[1], x = g:autoPlace(), frame = "A" } end
end

-- An early king costs a run and a king and the half, so the computer may keep its lines further
-- from the king than in Kubb (core/cpu's field.king, at every level): the reach across that
-- counts a king as in the way is baseball.tune.kingFear times Kubb's. Switched off (1) for now.
local fear, fearOf
function def.setup(_, setup)
	if setup.kind ~= "baton" or setup.kingShot then return end
	local k = baseball.tune.kingFear
	if k == 1 then return end
	local kt = tw.cpu.tune.king
	if fearOf ~= k then
		fear, fearOf = {}, k
		for key, x in pairs(kt) do fear[key] = x end
		for _, key in ipairs { "shortFar", "shortNear", "past", "tail" } do fear[key] = kt[key] * k end
	end
	setup.kingTune = fear
end

function def.act(s, a)
	local g = s.m.game
	if a.act == "place" then
		local side = a.side or g.variant.wait
		if side ~= "A" and side ~= "B" then return false, "no kubb to place" end
		if type(a.x) ~= "number" then return false, "no place" end
		-- x is in a.frame (the view's `frame`), or the placing side's own
		local from = (a.frame == "A" or a.frame == "world") and "A" or a.frame == "B" and "B" or side
		return g:placeKubb(side, (frame.point(from, a.x, 0)), a.kubb)
	end
	if a.act ~= "choose" then return false, "no such action" end
	return g:chooseBat(a.side or g.variant.wait, a.bat)
end

-- ---------- after a throw ----------

-- The baton's line and its codes, from what it caused, in place of core/match's.
local STRUCK = { miss = { "missed", "miss" }, king = { "missed the king", "kingMiss" },
	illegal = { "helicopter: illegal", "helicopter" } }
local function ruling(m)
	local texts, codes = {}, {}
	local function say(text, code, n)
		texts[#texts + 1], codes[#codes + 1] = text, { code = code, n = n }
	end
	for _, e in ipairs(m.game.variant.events) do
		if e.kind == "field" then
			say((e.count == 1 and "field kubb" or e.count .. " field kubbs") .. " down", "field", e.count)
		elseif e.kind == "run" then say(e.count == 1 and "1 run" or e.count .. " runs", "run", e.count)
		elseif e.kind == "king" then
			if e.rebound then say("king on the rebound: 1 run", "kingRebound", 1) else say("king: 1 run", "king", 1) end
		elseif e.kind == "early" then say("king down early: a run and a king to the other side", "kingEarly", 1)
		elseif e.kind == "returned" then say("base kubb early: raised", "baseEarly")
		elseif e.kind == "strike" then
			local w = STRUCK[e.why]
			if w then say(w[1], w[2]) end
			say("strike " .. e.n, "strike", e.n)
		elseif e.kind == "throwoff" and e.result then say("throw-off: " .. e.result, "throwoff" .. (e.result == "hit" and "Hit" or "Miss")) end
	end
	m.text = table.concat(texts, "; ")
	m.ruling = { parts = codes, winner = m.game.winner }
end

-- The rules set the pitch up again in the middle of a turn after a king (or at the end of a
-- half, after an early king), and hand the six batons back in the last inning. The wood
-- lying about (core/debris) follows: all of it is picked up after a king, the batons alone at
-- a refill (the kubbs lie where they fell).
function def.resolved(m, _, _, setup)
	if setup.kind ~= "baton" then return end
	ruling(m)
	local king, refill = false, false
	for _, e in ipairs(m.game.variant.events) do
		if e.kind == "king" or e.kind == "early" then king = true elseif e.kind == "refill" then refill = true end
	end
	if king then
		debris.clear(m.debris)
	elseif refill then
		local keep = {}
		for _, e in ipairs(m.debris.list) do
			if e.kind ~= "baton" then keep[#keep + 1] = e end
		end
		m.debris.list = keep
		-- a kubb a baton propped is run to rest before the next throw
		m.debris.settle = true
	end
end

-- ---------- what a client sees ----------

local function copy(t)
	if type(t) ~= "table" then return t end
	local out = {}
	for k, x in pairs(t) do out[k] = copy(x) end
	return out
end

-- The view of game `g`. `null` fills the innings not played (JSON's null in the session).
function baseball.view(g, null)
	local v = g.variant
	local home = other(v.away)
	local out = { phase = v.phase, away = v.away, chooser = v.phase == "choose" and v.wait or nil, inning = v.inning, half = v.half,
		innings = baseball.innings(g), last = g:last(),
		strikes = v.strikes, batonsLeft = v.phase == "over" and 0 or g.batonsLeft, unlimited = g:unlimited(),
		line = {}, box = {}, how = g.how, events = copy(v.events) }
	local batting = v.half == "top" and v.away or home
	local open = v.phase == "play" or v.phase == "place" or (v.phase == "over" and g.how == "resigned" and not v.throwoff)
	for _, side in ipairs { "A", "B" } do
		local innings = copy(v.innings[side])
		-- the half being played shows its runs so far
		if open and side == batting and #innings < v.inning then innings[v.inning] = v.halfRuns end
		-- (a run an early king gave home in the top is in the bottom's cell once it starts)
		for i = #innings + 1, out.innings do innings[i] = null end
		local b = v.box[side]
		out.line[side] = { innings = innings, R = b.runs, K = b.kings, LS = b.left }
		out.box[side] = copy(b)
	end
	if v.throwoff then
		local t = v.throwoff
		out.throwoff = { round = t.round, A = t.A or null, B = t.B or null }
	end
	-- the field kubbs standing on or by the baseline: they look like base kubbs, are no run, and
	-- must fall first. A client marks them
	out.first = {}
	if v.phase == "play" then
		for _, k in ipairs(g:fieldKubbs(g.defender)) do
			if k.pose.standing and math.abs(k.pose.y - pitch.baseline[g.defender]) < baseball.tune.lineNear then
				out.first[#out.first + 1] = { id = k.id, x = k.pose.x, y = k.pose.y }
			end
		end
	end
	-- a kubb to place: where it stands now, the place offered, and the stretches of the baseline
	-- it may stand in
	if v.phase == "place" then
		local y, k, free = pitch.baseline[v.wait], g.kubbs[v.place[1]], {}
		for i, r in ipairs(g:placeFree()) do free[i] = { x0 = r[1], y0 = y, x1 = r[2], y1 = y } end
		out.place = { side = v.wait, kubb = k.id, left = #v.place, from = { x = k.pose.x, y = k.pose.y },
			at = { x = g:autoPlace(), y = y }, free = free }
	end
	return out
end

function def.view(s)
	local out = baseball.view(s.m.game, tw.web and tw.web.json and tw.web.json.null)
	-- its places are in the frame the pitch is shown in
	if s.frameSide == "B" then out = frame.turned(out) end
	out.frame = s.frameSide or "A"
	if s.togo then out.phase = "lag" end   -- the throw to go is the session's (session/togo)
	return out
end

local function inningsWord(g) return g.variant.length or "six" end
local HOWTEXT = { walkoff = "a walk-off", kings = "more kings", throwoff = "the throw-off", resigned = "resigned" }

function def.over(s)
	local g = s.m.game
	local v = g.variant
	if g.phase ~= "over" then return nil end
	local won, lost = g.winner, other(g.winner)
	local function name(side) return g.teams[side].name end
	local W, L = v.box[won], v.box[lost]
	local title = name(won) .. (g.how == "resigned" and " wins" or
		(" wins, " .. W.runs .. " to " .. L.runs))
	local lines = {}
	if g.how == "throwoff" then
		title = name(won) .. " wins the throw-off"
		lines[1] = "Tied " .. W.runs .. " to " .. L.runs .. ", kings level, after " .. inningsWord(g)
			.. " innings; round " .. v.throwoff.round
	elseif g.how == "kings" then
		title = name(won) .. " wins on kings, " .. W.kings .. " to " .. L.kings
		lines[1] = "Tied " .. W.runs .. " to " .. L.runs .. " after " .. inningsWord(g) .. " innings"
	elseif g.how == "walkoff" then lines[1] = "A walk-off in the last inning"
	elseif g.how == "resigned" then lines[1] = name(lost) .. " resigned" end
	for _, side in ipairs { v.away, other(v.away) } do
		local b = v.box[side]
		lines[#lines + 1] = name(side) .. ": " .. b.runs .. (b.runs == 1 and " run, " or " runs, ")
			.. b.kings .. (b.kings == 1 and " king" or " kings")
	end
	return { winner = won, how = HOWTEXT[g.how] or ("after " .. inningsWord(g) .. " innings"), title = title, lines = lines }
end

-- ---------- what a finished game says of a seat ----------

-- For chips and badges, flat, with session/badgefacts's names where the two games share a
-- fact. nil until the game is over. `vsBot` is the computer's level, absent against a
-- person; `innings` is the inning it ended in and `length` how many it was to have;
-- `behind` the most runs it trailed by, won or lost; `field` and `base` kubbs and the
-- `most...` with one baton are read from the turn's record, one turn a half.
function def.facts(s, sd)
	local g = s.m.game
	local v = g.variant
	if g.phase ~= "over" then return nil end
	local opp, b = other(sd), v.box[sd]
	local out = { side = sd, away = sd == v.away, result = g.winner == sd and "won" or "lost", how = g.how,
		resigned = g.how == "resigned" and g.winner ~= sd, innings = v.inning, length = baseball.innings(g),
		batons = b.batons, hits = b.hits, runs = b.runs, kings = b.kings, strikeouts = b.strikeouts, left = b.left,
		against = v.box[opp].runs, walkoff = g.how == "walkoff" and g.winner == sd,
		throwoff = v.throwoff ~= nil, throwoffRounds = v.throwoff and v.throwoff.round or 0,
		shutout = g.how ~= "resigned" and g.winner == sd and v.box[opp].runs == 0,
		onKings = g.how == "kings" and g.winner == sd, earlyKings = b.early,
		biggestInning = 0, scoreless = 0, behind = 0, field = 0, base = 0, mostField = 0, mostBase = 0 }
	if not tw.match.hasPerson(s.m, opp) then
		out.vsBot = tw.match.strongestLevel(s.m, opp) or (s.opts and s.opts.computer) or tw.autothrow.tune.level
	end
	-- the line, the half a side resigned in with it
	local line = baseball.view(g, nil).line
	local mine, theirs = 0, 0
	for i = 1, baseball.innings(g) do
		local a, h = line[v.away].innings[i], line[other(v.away)].innings[i]
		local me, them = sd == v.away and a or h, sd == v.away and h or a
		if me then
			out.biggestInning = math.max(out.biggestInning, me)
			if me == 0 then out.scoreless = out.scoreless + 1 end
		end
		-- a deficit is deepest as the other side's half ends: home trails after the top,
		-- away after the bottom
		if sd == v.away then mine = mine + (me or 0) end
		theirs = theirs + (them or 0)
		out.behind = math.max(out.behind, theirs - mine)
		if sd ~= v.away then mine = mine + (me or 0) end
	end
	for n = 1, math.min(#g.sheet.turns, 2 * baseball.innings(g)) do
		local t = g.sheet.turns[n]
		if t.side == sd then
			for _, x in ipairs(t.batons) do
				local f, k = tw.notation.batonParts(x.token)
				out.field, out.base = out.field + f, out.base + k
				out.mostField, out.mostBase = math.max(out.mostField, f), math.max(out.mostBase, k)
			end
		end
	end
	return out
end

-- ---------- a restored game ----------

local PHASES = { choose = true, place = true, play = true, throwoff = true, over = true }
local HOW = { innings = true, kings = true, walkoff = true, throwoff = true, resigned = true }

local function int(n, lo, hi)
	return type(n) == "number" and math.tointeger(n) ~= nil and n >= lo and n <= hi
end

local function side(x) return x == "A" or x == "B" end

function def.shape(g, vo)
	local v, I = g.variant, baseball.innings(g)
	if v.length ~= nil and not baseball.LENGTHS[v.length] then return "not a length a baseball game has" end
	if I ~= (vo and vo.innings or baseball.INNINGS) then return "the innings are not the ones chosen" end
	if not PHASES[v.phase] then return "no such phase of a baseball game" end
	if not side(v.away) then return "no away side" end
	if v.phase ~= "choose" and g.first ~= v.away then return "the away side does not bat first" end
	if (v.phase == "choose" or v.phase == "place") ~= (v.wait ~= nil) or (v.wait ~= nil and not side(v.wait)) then
		return "a side waited for exactly while it chooses or places"
	end
	if (v.phase == "place") ~= (v.place ~= nil) then return "kubbs to place exactly while they are placed" end
	if v.place ~= nil then
		if type(v.place) ~= "table" or #v.place < 1 or #v.place > 10 or v.wait ~= g.attacker then return "no kubb to place" end
		local seen = {}
		for _, id in ipairs(v.place) do
			local k = g.kubbs[id]
			if not k or seen[id] or k.kind ~= "field" or k.where ~= "pitch" or k.half ~= v.wait then
				return "not a kubb left standing"
			end
			seen[id] = true
		end
	end
	-- while kubbs are placed the half that follows has begun
	local playing = v.phase == "play" or v.phase == "place"
	if (v.phase == "over") ~= (g.phase == "over") then return "the mode and the game disagree on whether it is over" end
	if g.phase == "over" and not HOW[g.how] then return "not a way a baseball game ends" end
	if not int(v.inning, 1, I) or (v.half ~= "top" and v.half ~= "bottom") then return "the inning is out of range" end
	if playing and g.turn ~= 2 * v.inning - (v.half == "top" and 1 or 0) then
		return "the turn is not the inning's"
	end
	if not int(v.strikes, 0, baseball.STRIKES) or (playing and v.strikes == baseball.STRIKES) then
		return "the strikes are out of range"
	end
	if not int(v.halfRuns, 0, 1e6) or not int(v.halfBatons, 0, 1e6) then return "the half's counts are out of range" end
	if v.given ~= nil then return "a run given and not yet in a cell" end
	if type(v.events) ~= "table" or type(v.innings) ~= "table" or type(v.box) ~= "table" then return "no score" end
	for _, sd in ipairs { "A", "B" } do
		local line, b = v.innings[sd], v.box[sd]
		if type(line) ~= "table" or type(b) ~= "table" or #line > I then return "side " .. sd .. " has no score" end
		local sum = 0
		for _, n in ipairs(line) do
			if not int(n, 0, 1e6) then return "an inning's runs are out of range" end
			sum = sum + n
		end
		for _, key in ipairs { "batons", "hits", "runs", "kings", "strikeouts", "left", "early" } do
			if not int(b[key], 0, 1e6) then return "side " .. sd .. "'s " .. key .. " are out of range" end
		end
		local batting = (v.half == "top") == (sd == v.away)
		local played = v.inning - (batting and playing and 1 or 0)
		if playing and #line ~= (batting and played or (v.half == "top" and v.inning - 1 or v.inning)) then
			return "side " .. sd .. "'s innings are not the ones played"
		end
		-- the half being played (or resigned in) is not in the line yet
		local open = batting and #line < v.inning and v.halfRuns or 0
		if b.runs ~= sum + open then return "side " .. sd .. "'s runs are not its innings'" end
		if b.kings > b.runs or b.hits > b.batons then return "side " .. sd .. "'s box does not add up" end
	end
	local t = v.throwoff
	if v.phase == "throwoff" and t == nil then return "a throw-off with no round" end
	if t ~= nil then
		if type(t) ~= "table" or not int(t.round, 1, 1e6) then return "the throw-off's round is out of range" end
		for _, sd in ipairs { "A", "B" } do
			if t[sd] ~= nil and t[sd] ~= "hit" and t[sd] ~= "miss" then return "not a throw-off reply" end
		end
	end
	return nil
end

tw.modes.define(def)
baseball.def = def
