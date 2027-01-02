-- A displaced end tries hundreds of centres with the same angle and neighbours. Cache the
-- four separating axes of core/rect.overlap and their thresholds for one raise decision
-- only. The engine still tests each candidate in its own order, including the last bisection
-- at contact, and gets the same answer (tests/lua/test_profile.lua). Switched on by a tune
-- profile (core/profile), never by default; moved from the Playdate game in 3.3.2, where it
-- cut a crowded raise's frame (its docs/notes/performance.md, the turn 20 replay).
import "core/tw"
import "core/raising"
import "core/rect"
import "core/pitch"

local raising, rect, pitch = tw.raising, tw.rect, tw.pitch
local cos, sin, abs = math.cos, math.sin, math.abs
local cache = {}

-- Keep rect.overlap's operation order, including on 32-bit Lua.
local function extent(r, x, y)
	local c, s = cos(r.a), sin(r.a)
	return r.hl * abs(c * x + s * y) + r.hw * abs(-s * x + c * y)
end

local function blocker(p, q, id)
	local function threshold(x, y)
		return extent(p, x, y) + extent(q, x, y) - rect.eps
	end
	local c, s, u, v = cos(p.a), sin(p.a), cos(q.a), sin(q.a)
	local a, b = threshold(c, s), threshold(-s, c)
	local d, e = threshold(u, v), threshold(-v, u)
	local x, y = q.x, q.y
	return function(px, py)
		local dx, dy = x - px, y - py
		if abs(dx * c + dy * s) < a and abs(dx * -s + dy * c) < b
			and abs(dx * u + dy * v) < d and abs(dx * -v + dy * u) < e then
			return id
		end
	end
end

-- Only called for a standing end. Use the engine's own flattening of a
-- propped neighbour. Leave custom obstacles to the original implementation.
local function prepare(fp, ctx, original)
	local p = raising.kubbRect(fp)
	local x0, y0 = p.x, p.y
	-- Prefilter wood and stakes for a box around the first trial.
	-- A centre outside that box falls back to the full engine check.
	local radius = raising.tune.searchMax
	local function near(x, y, size)
		local limit = radius + p.hl + p.hw + size
		return abs(x - x0) <= limit and abs(y - y0) <= limit
	end
	local function nearby(q, id)
		if near(q.x, q.y, q.hl + q.hw) then return blocker(p, q, id) end
	end
	local king = ctx.king and nearby(raising.kingRect(ctx.king), "king")
	local stakes, tests = {}, {}
	for _, stake in ipairs(pitch.stakes) do
		if near(stake.x, stake.y, pitch.stakeRadius) then stakes[#stakes + 1] = stake end
	end
	for _, o in ipairs(ctx.others or {}) do
		tests[#tests + 1] = nearby(raising.kubbRect(o.pose), o.id)
	end
	return function(q)
		local x, y = q.x, q.y
		if abs(x - x0) > radius or abs(y - y0) > radius then return original(q, ctx) end
		if king and king(x, y) then return "king" end
		for i = 1, #stakes do
			p.x, p.y = x, y
			local stake = stakes[i]
			if rect.pointDistance(p, stake.x, stake.y) < pitch.stakeRadius - rect.eps then return "stake" end
		end
		for i = 1, #tests do
			local id = tests[i](x, y)
			if id then return id end
		end
	end
end

-- Scope the cache to raising.options. Its context stays fixed until it
-- returns, but the next raise may use the very same tables with new poses.
function cache.wrap(options, obstruction)
	local active, checks, angle, test
	local function check(fp, ctx)
		if ctx ~= active or ctx.obstacles or not fp.standing or fp.lean then
			return obstruction(fp, ctx)
		end
		checks = checks + 1
		-- Most ends only need these two ordinary footprint checks.
		if checks <= 2 then return obstruction(fp, ctx) end
		if not test or angle ~= fp.angle then
			angle, test = fp.angle, prepare(fp, ctx, obstruction)
		end
		return test(fp)
	end
	local function decide(p, ctx)
		active, checks = ctx, 0
		local ok, result = pcall(options, p, ctx)
		active, test = nil, nil
		if not ok then error(result, 0) end
		return result
	end
	return decide, check
end

tw.raisecache = cache
