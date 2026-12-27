-- The last inverse carry (flight.speedForCarry), speed and time, for a client that asks the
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

tw.carrycache = carrycache
