-- Tune profiles: a client's settings among the engine's switches, as data the engine owns,
-- chosen once at setup (profile.use) before any match. The defaults are no profile: what
-- the golden corpora hash (tests/golden), and what the web, the Apple apps and Android
-- play. A client that needs cheaper play (the Playdate's 180 MHz CPU) names a profile here
-- instead of writing into the engine's tables, so a field the engine renames is renamed
-- here in the same commit and tests/lua/test_profile.lua checks every one.
import "core/tw"
import "core/cpu"
import "core/flight"
import "core/names"
import "core/namegen"
import "core/raising"
import "core/carrycache"
import "core/raisecache"

local profile = {}

-- The engine's own functions a profile may stand a cache in front of, kept for comparison
profile.engine = {
	speedForCarry = tw.flight.speedForCarry,
	options = tw.raising.options,
	obstruction = tw.raising.obstruction,
}

-- Each profile: `set`, the tune values it writes ({ path under tw, value, or a function of
-- nothing giving it }), and the caches it switches on. Every measurement behind a value is
-- the client's (the Playdate: its docs/notes/performance.md and source/device/enginetune.lua).
profile.profiles = {
	handheld = {
		set = {
			-- the computer at pro raises `apart`, not `par`: one raise decision 0.9 ms
			-- against 33 on the device; level in strength at pro (VERSIONING 0.12.0)
			{ "cpu.raising.pro", "apart" },
			-- field.king's stance search every 0.3 m, not 0.15: autothrow.choose with eight
			-- field kubbs from about 65 ms to 45 on the device, the king still cleared
			{ "cpu.tune.king.step", 0.3 },
			-- generated names keep their full length (namegen.max.player, 16), not 10
			{ "names.max", function() return tw.namegen.max.player end },
		},
		carryCache = true,
		raiseCache = true,
	},
}

local function locate(path)
	local t, key = tw, nil
	for k in path:gmatch("[^.]+") do
		if key then
			t = t[key]
			assert(type(t) == "table", "profile: no table at " .. path)
		end
		key = k
	end
	return t, key
end
profile.locate = locate

-- Applies the named profile (nil: the defaults) and returns a function that undoes it.
function profile.use(name)
	assert(profile.current == nil, "profile: " .. tostring(profile.current) .. " is already in use")
	if name == nil then return function() end end
	local p = assert(profile.profiles[name], "profile: no profile " .. tostring(name))
	local undo = {}
	for _, s in ipairs(p.set) do
		local t, key = locate(s[1])
		local was = t[key]
		assert(was ~= nil, "profile: the engine has no " .. s[1])
		local v = s[2]
		if type(v) == "function" then v = v() end
		assert(type(v) == type(was), "profile: " .. s[1] .. " is a " .. type(was))
		undo[#undo + 1] = { t, key, was }
		t[key] = v
	end
	local flight, raising = tw.flight, tw.raising
	if p.carryCache then
		undo[#undo + 1] = { flight, "speedForCarry", flight.speedForCarry }
		flight.speedForCarry = tw.carrycache.wrap(flight)
	end
	if p.raiseCache then
		undo[#undo + 1] = { raising, "options", raising.options }
		undo[#undo + 1] = { raising, "obstruction", raising.obstruction }
		raising.options, raising.obstruction = tw.raisecache.wrap(raising.options, raising.obstruction)
	end
	profile.current = name
	return function()
		for i = #undo, 1, -1 do
			local u = undo[i]
			u[1][u[2]] = u[3]
		end
		profile.current = nil
	end
end

tw.profile = profile
