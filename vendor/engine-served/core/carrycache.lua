-- The handheld profile keeps the last inverse carry (flight.speedForCarry), speed and time, for a client that asks the
-- same one again: a drilled kubb's plan does (on the Playdate 0.054 ms with it against 0.104
-- without). Exact: the same question gets the engine's own answer. Switched on by a tune
-- profile (core/profile), never by default; moved from the Playdate game in 3.3.2.
import "core/tw"

local carrycache = {}

function carrycache.wrap(flight)
	local solve = flight.speedForCarry
	local lastR, lastAngle, lastHeight, lastDrag, lastGravity, lastStep
	local lastSpeed, lastTime
	return function(R, angle, height, drag, law)
		if law or R <= 0 or height <= 0 or drag <= 0 then
			return solve(R, angle, height, drag, law)
		end
		local tune = flight.tune
		if R == lastR and angle == lastAngle and height == lastHeight and drag == lastDrag
			and tune.g == lastGravity and tune.carryStep == lastStep then
			return lastSpeed, lastTime
		end
		lastSpeed, lastTime = solve(R, angle, height, drag)
		lastR, lastAngle, lastHeight, lastDrag = R, angle, height, drag
		lastGravity, lastStep = tune.g, tune.carryStep
		return lastSpeed, lastTime
	end
end

-- A session's computer tries the same carries again many candidates later.
-- Keep at most 256 answers per Lua state. Mix distance and angle to choose a
-- slot, then compare every input exactly. A collision only costs another solve.
-- The handheld profile keeps its single entry above.
function carrycache.session(flight)
	local solve, slots = flight.speedForCarry, {}
	return function(R, angle, height, drag, law)
		if law or not (R > 0 and R < 100 and angle > 0 and angle < math.pi and height > 0 and drag > 0) then
			return solve(R, angle, height, drag, law)
		end
		local i = math.floor(R * 1000003 + angle * 1000033) % 256 + 1
		local a, t = slots[i], flight.tune
		if a and a.R == R and a.angle == angle and a.height == height and a.drag == drag
			and a.g == t.g and a.step == t.carryStep then
			return a.speed, a.time
		end
		local speed, time = solve(R, angle, height, drag)
		if not a then a = {}; slots[i] = a end
		a.R, a.angle, a.height, a.drag = R, angle, height, drag
		a.g, a.step, a.speed, a.time = t.g, t.carryStep, speed, time
		return speed, time
	end
end

tw.carrycache = carrycache
