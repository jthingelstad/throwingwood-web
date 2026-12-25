-- The thrower's view frame. Throwing code (the throw scene, cameras, flight,
-- the HUD) always throws from y = 0 toward +y. Team A throws from y = 0 in
-- the world frame already; for Team B the whole pitch is turned 180 degrees
-- about its center, (x, y) -> (-x, 8 - y), angles + pi, so Team B's baseline
-- is at y = 0 of its view. The turn is its own inverse: the same functions
-- convert world -> view and view -> world. The six stakes, the king's spot
-- and the base kubb spots map onto themselves (b3 lands where a3 stands).
-- Pure Lua: no playdate.*.
import "core/tw"
import "core/pitch"

local pi = math.pi

local frame = {}

local LEN = tw.pitch.length

-- (x, y) in the other frame for `side` ("A" is the identity).
function frame.point(side, x, y)
	if side == "B" then return -x, LEN - y end
	return x, y
end

-- A y coordinate alone (a throwing or advantage line).
function frame.y(side, y)
	if side == "B" then return LEN - y end
	return y
end

-- An angle (radians from +x) in the other frame, kept in (-pi, pi].
function frame.angle(side, a)
	a = a or 0
	if side == "B" then a = a + pi end
	while a > pi do a = a - 2 * pi end
	while a <= -pi do a = a + 2 * pi end
	return a
end

-- An engine pose ({x, y, standing, angle, onTop}) in the other frame: a new table.
function frame.pose(side, p)
	local x, y = frame.point(side, p.x, p.y)
	return { x = x, y = y, standing = p.standing, angle = frame.angle(side, p.angle), onTop = p.onTop }
end

-- A body orientation in the other frame: the half turn about z applied on
-- the left, (0, 0, 0, 1) * q.
function frame.quat(side, qw, qx, qy, qz)
	if side == "B" then return -qz, -qy, qx, qw end
	return qw, qx, qy, qz
end

-- A copy of table t with every place in it, however deep, in the other side's frame: x and
-- y, and a rectangle's x0, y0, x1, y1 (4.0.0, what a game mode shows).
function frame.turned(t)
	local o = {}
	local null = tw.web and tw.web.json and tw.web.json.null   -- (4.1.3) JSON's null stays itself
	for k, v in pairs(t) do o[k] = type(v) == "table" and v ~= null and frame.turned(v) or v end
	if type(o.x) == "number" and type(o.y) == "number" then o.x, o.y = frame.point("B", o.x, o.y) end
	if type(o.x0) == "number" then
		local x0, y0 = frame.point("B", o.x1, o.y1)
		o.x1, o.y1 = frame.point("B", o.x0, o.y0)
		o.x0, o.y0 = x0, y0
	end
	return o
end

tw.frame = frame
