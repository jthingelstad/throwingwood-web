-- One contact, in short-screen-edge units, y increasing down and t in seconds.
-- Interpolate the raw path BEFORE projecting it onto the clock. The integer tick
-- counts from down, never from a display frame or the start of a batch.
import "core/swing"
import "core/throwplan"

local swing, tune = tw.swing, {
	hz = 120,             -- fixed crank samples per second, independent of the display
	degrees = 600,        -- one short screen edge; a fifth of it winds to 10 o'clock
	sideWeight = 0.5,     -- sideways excursions take up travel in the stroke
	precision = tw.plan.tune.timedPrecision, -- identical interpolants round alike
	maxGap = 30,          -- seconds between samples before abandoning a stale contact
}
local dt = 1 / tune.hz
local touch = { tune = tune }

-- The swing plane's tilt at the release (1.8.0, the baton's cant): the finger's sideways
-- motion against its motion along the stroke over the last speedWindow ticks (the ticks the
-- flick's speed is read over), degrees, + to the right: atan(dx, |dy|). A measured angle,
-- no constant; 0 when the finger did not move.
local function cantOf(g)
	local n, k = g.hn or 0, swing.tune.speedWindow
	if n < 2 then return 0 end
	local i0 = n - k
	if i0 < 1 then i0 = 1 end
	local dx, dy = g.hx[n] - g.hx[i0], g.hy[n] - g.hy[i0]
	if dx == 0 then return 0 end
	return math.deg(math.atan(dx, math.abs(dy)))
end
touch.cantOf = cantOf

local function released(s, g, ev)
	if ev == "release" and s.swing.result then
		local r = s.swing.result
		r.cantDeg = cantOf(g)
		-- A timed sweep is generated at constant speed. Its fractional last
		-- tick varies with the stop. Never count that sampling error as shake.
		if g.timed then r.shake, r.smoothness = 0, 1 end
	end
	return ev
end

local function step(s, g, x, y)
	-- the finger's path, kept for the cant (a ring would do; a stroke is seconds long)
	local n = (g.hn or 0) + 1
	g.hn = n
	g.hx[n], g.hy[n] = x, y
	local vertical = g.y0 - y
	local travel = math.max(0, math.abs(vertical) - tune.sideWeight * math.abs(x - g.x0))
	local offset = vertical < 0 and -travel or travel
	local arm = math.floor(offset * tune.degrees * tune.precision + 0.5) / tune.precision
	-- The stroke starts at six; travel above the origin before winding cannot
	-- add power when the finger comes back down.
	if s.swing.phase == "idle" then arm = math.min(0, arm) end
	local delta = (arm - g.arm) * swing.tune.forwardSign
	g.arm, s.arm = arm, arm
	return released(s, g, swing.update(s.swing, delta, dt, true))
end

local function advance(s, g, p)
	local span = p.t - g.t
	if span < 0 then return end -- duplicate/coalesced events can arrive late
	if span > tune.maxGap then return "letdown" end
	local endTick = (p.t - g.t0) * tune.hz
	while g.tick <= endTick + 1e-7 do
		local f = math.min(1, (g.tick - (g.t - g.t0) * tune.hz) / (span * tune.hz))
		local ev = step(s, g, g.x + (p.x - g.x) * f, g.y + (p.y - g.y) * f)
		g.tick = g.tick + 1
		if ev then return ev end
	end
	g.x, g.y, g.t = p.x, p.y, p.t
	if p.phase == "up" then
		-- Hold the endpoint to the next tick for a sub-tick lift, then let
		-- the core decide release vs let-down at that angle.
		if g.tick - 1 < endTick - 1e-7 then
			local ev = step(s, g, p.x, p.y)
			if ev then return ev end
		end
		return released(s, g, swing.stop(s.swing))
	end
end

-- Consumed once, in event order. Empty display frames do not invent samples.
function touch.frame(s, samples)
	local lastEvent
	for _, p in ipairs(samples) do
		if p.phase == "down" then
			lastEvent = nil
			swing.reset(s.swing)
			s.armed, s.pointerDown, s.arm = true, false, 0
			s.touch = { timed = p.timed == true, x0 = p.x, y0 = p.y, t0 = p.t, x = p.x, y = p.y, t = p.t, tick = 1, arm = 0, hx = {}, hy = {}, hn = 0 }
		elseif s.touch then
			local ev
			if p.phase == "cancel" then ev = "letdown" else ev = advance(s, s.touch, p) end
			if ev then
				s.touch, s.arm, s.armed = nil, nil, false
				if ev == "release" then return ev end
				swing.reset(s.swing)
				-- A second contact can already be in this display frame.
				lastEvent = ev
			end
		end
	end
	return lastEvent
end

-- The three-press hand. The host clocks and draws the two sweeps, then gives
-- us their raw angles. Only this adapter knows the timing allowance. The
-- action and checkThrow still see an ordinary measured timed stroke.
local function timing(s)
	local p = s.sol
	if not (p and p.back and p.release and p.level and p.level.meter) then return end
	local easy, hard = s.throwLevel == "easy", s.throwLevel == "hard"
	local width = easy and 2 or (hard and 1 or 1.5)
	local power = p.level.powerHalf
	-- Hard used a narrower gold band. Keep the match's own meter for
	-- validation, but give a Hard hand the Standard reference window.
	local release = p.level.releaseHalf
	local ref = release * tw.plan.meters.standard.releaseHalf8 / p.level.meter.releaseHalf8
	local pg = math.max(1, math.min(width, 7 / power))
	local rg = math.max(1, math.min(width, 14 / ref))
	return {
		descent = easy and 54 or 90, sweep = easy and 240 or 400,
		back = p.back, stop = p.release,
		powerLo = math.max(swing.tune.startBackDeg, p.back - power * pg),
		powerHi = math.min(tw.plan.tune.timedBackMaxDeg, p.back + power * pg),
		releaseLo = math.max(1, p.release - ref * rg),
		releaseHi = math.min(swing.tune.skyDeg, p.release + ref * rg),
	}, pg, rg, ref
end
touch.timing = timing

function touch.handSamples(s, hand)
	if type(hand) ~= "table" then return end
	local b, r = hand.back, hand.stop
	-- Check before assistance. A missed press can never be pulled into play.
	if not (type(b) == "number" and b >= swing.tune.startBackDeg and b < tw.plan.tune.timedBackMaxDeg
		and type(r) == "number" and r >= 1 and r <= swing.tune.skyDeg) then return end
	local t, pg, rg, ref = timing(s)
	if not t then return end
	local back = t.back + (b - t.back) / pg
	local delta = (r - t.stop) / rg
	-- Match releasePull's two slopes: fractions of a band inside, degrees
	-- past its edge outside. No second conversion on replay.
	local inside = math.max(-ref, math.min(ref, delta))
	local stop = t.stop + (delta - inside) + inside * s.sol.level.releaseHalf / ref
	local travel = back + math.min(stop, swing.tune.skyDeg - 1 / tune.precision)
	local speed = 1300
	local steps = math.max(2, math.ceil(travel / speed * tune.hz))
	local samples = {
		{ phase = "down", timed = true, x = 0, y = 0, t = 0 },
		{ x = 0, y = back / tune.degrees, t = 0.3 },
		{ x = 0, y = back / tune.degrees, t = 0.4 },
	}
	for i = 1, steps do
		local moved = travel * i / steps
		samples[#samples + 1] = { phase = i == steps and "up" or nil,
			x = 0, y = (back - moved) / tune.degrees, t = 0.4 + moved / speed }
	end
	return samples
end

tw.hand = touch
