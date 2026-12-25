// A finished pitch match held to the engine's sender rule (backend/api/API.md "Verified
// results"): each action of the kept log says who sent it (`by`, the pitch server's
// senders.ts), and the engine that plays it again says whose it was to send
// (session/trust.lua `trust.sender`, the rule every live client applies). What only the
// pitch knows is added: a host stands in for a side only while its people are away.
//
// An action with no `by` is not held to it: a match kept, or begun, before the pitch wrote
// one. Nor is a race, whose lanes the pitch settles itself.
import type { Engine } from "../../src/engine/index.ts";
import { BY } from "../pitch-server/senders.ts";

// The whole rule asked of the match as it stands before the action, once for a person of
// each side and once for a host, so every kind of action stays the engine's to know.
const RULE = `
local trust, replay = tw.web.trust, tw.web.replay
local BY = { A = ${BY.A}, B = ${BY.B}, HOST = ${BY.HOST}, AWAY = { A = ${BY.AWAY_A}, B = ${BY.AWAY_B} } }
local HOST = "a host"
local CTX = { host = HOST, players = { A = { { id = "side A" } }, B = { { id = "side B" } } } }
kubbSendersRefused = nil

local function has(by, bit) return math.floor(by / bit) % 2 == 1 end

local function mayBe(s, a, by)
	local theirs, relays = {}, false
	for _, side in ipairs { "A", "B" } do
		local id = next(trust.people(s, CTX, side))
		if id then
			local no, cpu = trust.sender(s, a, id, CTX)
			if no == nil then
				if has(by, BY[side]) then return true end
				theirs[#theirs + 1] = side
			elseif cpu == "cpu" and has(by, BY[side]) then
				-- the computer's: any player may pass it on, for the replay makes it again
				-- and compares
				relays = true
			end
		end
	end
	if trust.sender(s, a, HOST, CTX) then return false end
	if #theirs == 0 then return relays or has(by, BY.HOST) end
	if not has(by, BY.HOST) then return false end
	-- a blind baton's reveal opens with the salt of whoever committed it, so the commitment
	-- is what is held to the players being away
	if a.type == "togoReveal" then return true end
	for _, side in ipairs(theirs) do
		if has(by, BY.AWAY[side]) then return true end
	end
	return false
end

local new = replay.new
function replay.new(d, ...)
	local r = new(d, ...)
	local check = r.checkAction
	function r:checkAction(a, at)
		local by, s = self.log[at + 1].by, self.s
		if type(by) == "number" and kubbSendersRefused == nil and s.kind == "match" and not s.raceSender
			and not mayBe(s, a, by) then
			kubbSendersRefused = at
		end
		return check(self, a, at)
	end
	return r
end
`;

// Has `e` hold every replay it plays from here on to the rule. Returns what says, once
// played, whether an action was not its sender's to send.
export function holdSenders(e: Engine, log: Record<string, any>[]) {
  if (!log.some((x: Record<string, any>) => x?.by !== undefined))
    return () => false;
  e.lua.doStringSync(RULE);
  return () => e.lua.global.get("kubbSendersRefused") != null;
}

// A kept entry's `by` as the replay takes it.
export const byIn = (x: Record<string, any>) =>
  Number.isSafeInteger(x?.by) ? { by: x.by } : {};
