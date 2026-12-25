// What the players of a pitch share. Types only: nothing here is in the page. The shapes
// are the pitch server's protocol (backend/pitch-server/PROTOCOL.md) as the page holds
// them; the rules are the engine's (src/net/lobby.ts and seats.ts call it).

import type { Fields } from "../game/types.ts";

export type { Fields };

// The match options: how it opens, who raises, the set, the surface, the wind.
export type Options = Record<string, any>;

// The match a pitch is playing, in its lobby document.
export type Match = {
  engine: string;
  h0?: string;
  hash?: string;
  host: string;
  log?: any[];
  n: number;
  over?: boolean;
  players: { A: string[]; B: string[] };
  seq: number;
  snap?: string;
  [field: string]: any;
};

// The lobby document every player holds a copy of. A game mode keeps fields of its own.
export type Doc = {
  computers?: Fields;
  match?: any;
  n: number;
  open?: boolean;
  options: Options;
  settings?: any;
  started?: boolean;
  teams: { A: string[]; B: string[] };
  v: number;
  [field: string]: any;
};

// Someone on the pitch: `me` is what their app says of itself, `card` what the api does.
export type Member = {
  card?: any;
  connected?: boolean;
  id: string;
  me?: any;
  [field: string]: any;
};

// Who is on which side, for a match.
export type Lineup = {
  cpu?: string | null;
  players: { A: string[]; B: string[] };
  [field: string]: any;
};
// What the turn rules are asked about.
export type SeatContext = Lineup & {
  connected?: string[];
  host?: string | null;
};

// A message to or from the pitch server: `t` says which, the rest is that message's.
export type Frame = { t: string; [field: string]: any };
