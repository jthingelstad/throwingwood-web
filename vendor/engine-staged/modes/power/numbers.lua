-- Power Kubb's numbers, in one place: a price or a payment is one edit here. While the mode
-- is a preview, a change of any of them raises `rev` (docs/MODES.md): a game saved under
-- another rev is refused, never migrated. Where they come from and what was measured:
-- modes/power/README.md.
import "core/tw"

tw.power = tw.power or {}

tw.power.rev = 2

-- What a side is paid, and for what. `start` is what both sides begin with, `cap` the most
-- a side may hold (what is over it is lost).
tw.power.pay = {
	start = 0,
	cap = 600,
	baton = 10,  -- a baton thrown, whatever it does
	field = 20,  -- a field kubb knocked down
	base = 50,   -- a baseline kubb knocked down
	extra = 20,  -- each kubb after the first with one baton, on top of its own
	lost = 20,   -- to the side whose baseline kubb was knocked down
}

-- The moves, in the order a client lists them: the only place a move's name, words, price,
-- limits and sizes are written. How to add one: modes/power/README.md.
--   words    one line for its card
--   kind     what it touches ("baton", "world", "pitch", "kubb"); aim: what the buyer must
--            name (nil, "point" or "kubb")
--   cost     power; perTurn, perGame: the most a side may buy (nil: no limit)
-- and the move's own sizes (m), which game.lua and mode.lua read by name.
tw.power.moves = {
	{ id = "lowg", name = "Low G's", words = "This throw flies at half gravity.",
		kind = "world", cost = 60,
		gravity = 0.5 },      -- the share of gravity it leaves
	{ id = "bonus", name = "Bonus Baton", words = "One more baton this turn.",
		kind = "baton", cost = 120, perTurn = 1 },
	{ id = "giant", name = "Giant Baton", words = "Your next baton is twice as long.",
		kind = "baton", cost = 160,
		length = 2 },         -- times a baton's
	{ id = "shield", name = "Kubb Shield", words = "Stops one baton dead on the kubb you pick.",
		kind = "kubb", aim = "kubb", cost = 120 },
	{ id = "boulder", name = "Boulder", words = "Stands in your half for their next turn.",
		kind = "pitch", aim = "point", cost = 150,
		hx = 0.25, hy = 0.25, hz = 0.22,  -- a box: half its sides
		king = 1 },           -- no part of it this near the king's centre
	{ id = "bomb", name = "Bomb Baton", words = "Goes off where it stops.",
		kind = "baton", cost = 220,
		r = 0.5,              -- how far it reaches
		push = 2 },           -- N s at the centre, falling evenly to nothing at r
	{ id = "bandit", name = "Baton Bandit", words = "Their next turn has one baton fewer, yours one more.",
		kind = "baton", cost = 280 },
	{ id = "heal", name = "Heal a Kubb", words = "Stand a kubb on your baseline instead of throwing it in.",
		kind = "kubb", aim = "kubb", cost = 380, perGame = 2 },
}

tw.power.batons = 9   -- the most batons a turn may hold
tw.power.fewest = 1   -- the fewest the Bandit leaves

tw.power.byId = {}
for _, m in ipairs(tw.power.moves) do tw.power.byId[m.id] = m end
-- the circle the boulder fits in
local b = tw.power.byId.boulder
b.r = math.sqrt(b.hx ^ 2 + b.hy ^ 2)
