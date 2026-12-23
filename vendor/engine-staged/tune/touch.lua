-- A finger on the pendulum. Both host tunes use the same physics and CPU
-- calibration, so the dial and the swipe can share a match and a Lua state.
import "tune/pointer"
import "core/hand"
local pointer = tw.tune.pointer
tw.tune.touch = {
	apply = pointer.apply, dial = pointer.dial, throw = pointer.throw,
}
for k, v in pairs(tw.hand.tune) do tw.tune.touch[k] = v end
