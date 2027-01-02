-- Trying a throw in the head first (field.sure; cpu.tune.rehearse, built switched off): at two
-- field kubbs or more the computer lists the throws it could make (each kubb, from straight
-- behind it, a step to either side and the lines through two), keeps its own choice and the few
-- a fitted rule likes best, makes each several times in the physics with its own level's
-- mistakes, and takes one that fells clearly more kubbs than its own choice does.
-- docs/notes/computer-player.md "Trying a throw first".
--
--   local d2 = rehearse.better(s, r, level, d)   -- d: cpu.decide's; the same d, or a better one
--
-- Pure and repeatable: the tries are drawn from a stream forked from the throw's (r.fork), so
-- nothing of the throw to come is known and its own draws are the same either way. The tries
-- are on the surface without its scene's boxes. A host that slices its work sets
-- rehearse.pause, called between tries (session/slice); it changes when, never what.
import "core/tw"
import "core/throwplan"
import "core/read"
import "core/world"

local plan, read, world = tw.plan, tw.read, tw.world
local sqrt, abs, min, max, floor = math.sqrt, math.abs, math.min, math.max, math.floor

local rehearse = { pause = nil }

-- What a field kubb adds to the kubbs a baton should take, by how far it stands across the
-- baton's line (the columns, up to each `across` and beyond the last) and along it from the
-- aim point (the rows, `along`), metres, with the throw's range (in fives of metres) and how
-- far it slants. Fitted to throws rehearsed in the Kubb Gym (docs/notes/gym.md).
rehearse.rule = {
	across = { 0.04, 0.08, 0.12, 0.16, 0.2, 0.26, 0.34, 0.45 },
	along = { -0.6, -0.15, 0.1, 0.35, 0.8, 1.5 },
	club = { range = -0.1044, range2 = -0.1678, side = -0.0511,
		{ 0.011, 0.039, 0.004, 0.018, 0.002, -0.009, -0.002, -0.014 },
		{ 0.080, 0.128, 0.097, 0.089, 0.057, 0.046, 0.022, 0.025 },
		{ 0.483, 0.477, 0.261, 0.179, 0.118, 0.051, 0.051, 0.052 },
		{ 0.468, 0.430, 0.303, 0.245, 0.162, 0.119, 0.090, 0.045 },
		{ 0.157, 0.124, 0.143, 0.176, 0.146, 0.136, 0.100, 0.028 },
		{ 0.129, 0.066, 0.064, 0.115, 0.091, 0.069, 0.090, 0.046 },
	},
	pro = { range = 0.1167, range2 = -0.3152, side = -0.1467,
		{ 0.095, 0.015, -0.035, 0.041, -0.046, -0.050, 0.011, -0.004 },
		{ 0.131, 0.181, 0.073, 0.025, 0.028, 0.015, 0.028, -0.005 },
		{ 0.848, 0.662, 0.286, 0.175, 0.095, 0.027, 0.028, -0.010 },
		{ 0.750, 0.583, 0.433, 0.276, 0.172, 0.146, 0.074, 0.082 },
		{ 0.205, 0.185, 0.222, 0.221, 0.194, 0.151, 0.110, 0.042 },
		{ 0.111, -0.057, -0.041, 0.037, 0.213, 0.103, 0.059, 0.045 },
	},
}

-- The kubbs intent c should take by the rule. ks: the standing field kubbs it may take.
local function guess(c, ks, level)
	local R = rehearse.rule
	local w = R[level] or R.club
	local sx, sy = c.stance.x, c.stance.y
	local dx, dy = c.tx - sx, c.ty - sy
	local d = sqrt(dx * dx + dy * dy)
	local ux, uy = dx / d, dy / d
	local v = w.range * d / 5 + w.range2 * (d / 5) * (d / 5) + w.side * abs(ux)
	for _, p in ipairs(ks) do
		local ax, ay = p.x - sx, p.y - sy
		local al, lat = ax * ux + ay * uy - d, abs(ax * uy - ay * ux)
		local i, j = 1, 1
		while R.across[i] and lat >= R.across[i] do i = i + 1 end
		while R.along[j] and al >= R.along[j] do j = j + 1 end
		local row = w[j]
		v = v + (row and row[i] or 0)
	end
	return v
end
rehearse.guess = guess

-- The throws to choose among: own first, then the others in a fixed order.
local function candidates(s, own, ks)
	local t = tw.autothrow.tune
	local kt = s.kingTune or tw.cpu.tune.king
	local step, hw = tw.cpu.tune.rehearse.step, t.halfWidth
	local list = { own }
	local function add(p, x, py)
		if x < -hw or x > hw then return end
		for _, c in ipairs(list) do
			if c.on == p.id and abs(c.stance.x - x) < 0.08 then return end
		end
		if read.kingMargin(s, x, py, p.x, p.y, kt) < 0 then return end
		local dx, dy = p.x - x, p.y - py
		list[#list + 1] = { on = p.id, tx = p.x, ty = p.y, aimZ = own.aimZ, standY = py, stance = { x = x, y = py },
			arc = plan.arcFor("baton", sqrt(dx * dx + dy * dy), s.law) }
	end
	for _, p in ipairs(ks) do
		local py = max(s.lineY, min(s.forwardY or s.lineY, p.y - t.minRange))
		local x0 = max(-hw, min(hw, p.x))
		add(p, x0, py)
		add(p, x0 - step, py)
		add(p, x0 + step, py)
		for _, g in ipairs(ks) do
			if g ~= p and g.y > p.y + 0.02 and (g.x - p.x) * (g.x - p.x) + (g.y - p.y) * (g.y - p.y) < 1 then
				add(p, p.x - (g.x - p.x) * (p.y - py) / (g.y - p.y), py)
			end
		end
	end
	return list
end

function rehearse.better(s, r, level, d)
	local K = tw.cpu.tune.rehearse
	if d.kind ~= "baton" or s.kingShot or s.special or s.offhand or not (r and r.fork) then return d end
	local pos, ks, field = read.byId(s), {}, {}
	for _, id in ipairs(s.targets) do
		local p = pos[id]
		if p and p.role == "field" then ks[#ks + 1] = p; field[id] = true end
	end
	if #ks < K.field then return d end
	-- field.double, at a level that knows it: a kubb with a base kubb close behind it is worth less
	-- while others stand, and a base kubb felled with the last of them counts (II.B.4a)
	local dt = tw.cpu.knows("double", level, s) and tw.cpu.tune.double
	if dt and dt.chase ~= 0 then
		for _, p in ipairs(ks) do if tw.cpu.baseBehind(s, p) then field[p.id] = dt.hold end end
	else dt = nil end
	local list = candidates(s, d.intent, ks)
	if #list < 2 then return d end
	local o = {}
	for i = 2, #list do o[i - 1] = { guess(list[i], ks, level), i } end
	table.sort(o, function(a, b) if a[1] ~= b[1] then return a[1] > b[1] end return a[2] < b[2] end)
	local pieces = {}
	for i, p in ipairs(s.pieces) do pieces[i] = p end
	for _, p in ipairs(s.debris or {}) do pieces[#pieces + 1] = p end
	-- the same mistakes for every throw tried
	local seeds, f = {}, r.fork(K.purpose)
	for k = 1, K.tries do seeds[k] = 1 + floor(f.next() * 2147483000) end
	local function try(c)
		local x, sum, dec = {}, 0, { kind = "baton", intent = c }
		for k = 1, K.tries do
			if rehearse.pause then rehearse.pause() end
			local a = tw.autothrow.choose(s, plan.rng(seeds[k]), 1, level, dec)
			local n = 0
			if a.legal then
				local w = world.new { surface = s.surface or "grass", pieces = pieces, ground = false, side = s.side }
				tw.autothrow.launch(w, s, a)
				world.run(w)
				local down, worth, bases = 0, 0, 0
				for _, id in ipairs(world.result(w).toppled) do
					local v = field[id]
					if v then down, worth = down + 1, worth + (v == true and 1 or v)
					elseif dt and pos[id].role == "base" and pos[id].half ~= s.side then bases = bases + 1 end
				end
				n = not dt and down or down == #ks and down + bases * dt.worth or worth
			end
			x[k], sum = n, sum + n
		end
		return x, sum / K.tries
	end
	local own, mine = try(list[1])
	local best, gain = nil, 0
	for i = 1, min(K.short, #o) do
		local c = list[o[i][2]]
		local x = try(c)
		local m, q = 0, 0
		for k = 1, K.tries do local e = x[k] - own[k]; m, q = m + e, q + e * e end
		m = m / K.tries
		local se = sqrt(max(0, q / K.tries - m * m) / K.tries)
		if m > gain and m > K.margin * se then best, gain = c, m end
	end
	if not best then return d end
	return { kind = "baton", intent = best, why = { play = "field.sure",
		facts = { on = best.on, target = "field", targets = #s.targets, over = d.intent.on,
			takes = floor((mine + gain) * 10 + 0.5) / 10, took = floor(mine * 10 + 0.5) / 10,
			stanceX = best.stance.x } } }
end

tw.rehearse = rehearse
