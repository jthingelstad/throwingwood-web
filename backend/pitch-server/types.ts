// The pitch server's own shapes: a pitch as the core holds it, what an event hands from
// function to function, the effects it returns, and the open games list. Types only:
// nothing here is in the built Worker. PROTOCOL.md says what each part is for.
//
// What a client sent, what the lobby document holds and what an older server stored are
// left open (`Message`, `Doc`, `Stored`): the code checks each field before it uses it.

import type {
  DurableObjectState as ObjectState,
  WebSocket as Socket,
} from "@cloudflare/workers-types/index.ts";
import type { LIMITS } from "./core.ts";
import type { NAMES } from "./names.ts";

import type { Game, Games } from "./game.ts";
export type DurableObjectState = ObjectState<{}>;
export type { Socket };

export type Fields = Record<string, any>;
// A message as a client sent it: JSON, and any field may be anything.
export type Message = Fields;
// The lobby document, which clients write and the engine owns.
export type Doc = any;
// A member's own fields (`me`).
export type Me = Fields;
// A frame to a client.
export type Frame = { t: string; [field: string]: any };
export type Names = Pick<typeof NAMES, "valid" | "passes" | "isDefault">;

// ---------- options ----------

export type Limits = Record<keyof typeof LIMITS, number>;
export type PitchOptions = {
  limits: Limits;
  disabledModes: readonly string[];
  commitOrder: string;
  unknownPitch: string;
  cardKey: string | null;
  house: string | null;
  houseNext: string | null;
  playingNow: boolean;
  watchPush: boolean;
  cardCity: boolean;
  pin: boolean;
  games: Games | null;
};

// ---------- a player card (card.ts) ----------

export type CardCity = { name: string; region: string };
// A card as a member keeps it. The short names are the token's own (card.ts).
export type Card = {
  acct: string;
  name: string;
  king: string;
  country?: string | null;
  city?: CardCity | null;
  adorn?: number;
  b?: Record<string, [count: number, level: number]>;
  p?: string[];
  t?: string;
  e?: string;
  ch?: string;
  d?: string;
  u?: number;
  m?: string[];
  exp?: number;
};
// What the api signs, and what a token that passed says.
export type SignedCard = Card & { iat: number; exp: number };
export type CardRead =
  { card: SignedCard; why?: undefined } | { card?: undefined; why: CardWhy };
export type CardWhy = "off" | "invalid" | "expired" | "name";

// ---------- a pitch ----------

export type Bucket = { tokens: number; t: number };
export type Role = "player" | "observer";

export type Member = {
  joined: number;
  since: number;
  role: Role;
  me: Me;
  conn: string | null;
  key: string;
  addr?: string;
  card?: Card | null;
  c?: string;
  moves?: boolean;
  any?: boolean;
  lanes?: boolean;
};
// What says which app somebody has: a member, or a join that is not one yet.
export type App = { me?: Me; c?: string };

export type Conn = {
  member: string | null;
  rev: number;
  addr?: string;
  emotes: boolean;
  pings: number | null;
  heard: number;
  msg: Bucket;
  cast: Bucket;
  resync: Bucket;
  me: Bucket;
  join: Bucket;
  set: Bucket;
  emote?: Bucket;
  msgWarned: boolean;
  castWarned: boolean;
  owedState: boolean;
  owedMe: boolean;
};

// Who sent the message being handled.
export type Who = { id: string; m: Member };

export type Hash = string | number;
export type Lanes = Record<string, string | null>;
// Each side's seats (a race has more sides than two): a member id, an account, or null.
export type Seats = Record<string, (string | null)[]>;
export type GameAction = Fields;

// One stored action. A lane's has `lane` and `k`, and no hash until the race ends.
export type Act = {
  id: string;
  seq: number;
  m: string;
  a: GameAction;
  h?: Hash;
  s: number;
  ts: number;
  over: boolean;
  by?: number;
  c?: string;
  lane?: string;
  k?: number;
  // the server's own: a computer's throw, or what happens in a race by itself (game.ts)
  srv?: boolean;
};
export type KeptEmote = {
  s: number;
  d: number;
  by: string;
  seat?: number;
  id: string;
  acct: string;
};
export type Watcher = { a?: string; c?: string };
export type Turn = { side: string; seq: number; at: number; told: boolean };
export type BadgeFacts = {
  host: string | null;
  series: { of: number; games: { n: any; win: string }[] } | null;
  seatIds: Seats;
  beta?: Record<string, boolean[]>;
};
export type Match = {
  n: number;
  meta: Fields;
  h0: Hash;
  at: number;
  seq: number;
  h: Hash | null;
  snap: string | null;
  over: boolean;
  acts: Act[];
  ids: Map<string, number>;
  snap0: string | null;
  hosts: string[];
  seats: Seats | null;
  accounts: Seats | null;
  badge: BadgeFacts | null;
  emotes: KeptEmote[];
  watchers: Record<string, Watcher>;
  lanes?: Lanes;
  k?: Record<string, number>;
  turn?: Turn | null;
  removed?: boolean;
  // played by the server (game.ts), and when it next has something to do by itself
  served?: boolean;
  due?: number | null;
  // a throw to go both sides swing at once, while it is on (core.ts "watchTogo")
  togo?: Togo | null;
};
// A baton to go the server has taken and told nobody of: `h` is the hash after it.
export type HeldAct = {
  id: string;
  m: string;
  a: GameAction;
  h: Hash;
  c?: string;
  srv?: boolean;
};
export type Togo = {
  round: number;
  sides: string[]; // whose people throw in it
  count: number; // ms
  ready: number; // the count starts no sooner
  at: number | null; // both swings start; null while someone is awaited
  since: number | null; // awaited from
  without: boolean; // counted for a side nobody came back to
  held: HeldAct[];
};

export type Pin = { salt: string; hash: string };
export type PinTries = { place: string; n: number; until: number; t: number };
export type Release = { acct: string; d: string; u: number; at: number };
// The api's record of a pitch, checked (core.ts cleanRecord).
export type PitchRecord = {
  name: string | null;
  scene: string | null;
  open: boolean | null;
  fixed: boolean;
  quick: boolean;
  tag: string | null;
  opened: number | null;
  faded: boolean;
  pin: Pin | null;
  variant?: string;
  game?: string;
};
// { <account>: { <emote>: count } }
export type EmoteCounts = Record<string, Record<string, number>>;
export type Tally = {
  at: number | null;
  last: number;
  cells: number;
  counts: EmoteCounts;
};
export type OutboxEntry = {
  k: string;
  topic: string;
  body: Fields;
  bytes: number;
};
export type BudgetName = "acts" | "starts" | "reads" | "laneActs";

export type PitchState = {
  code: string;
  opts: PitchOptions;
  fresh: boolean;
  made: number | null;
  touched: number;
  s: number;
  host: string | null;
  hostAway: number | null;
  hostHome: string | null;
  playerGone: number | null;
  matchLeft: number | null;
  // when each person of the running match left the pitch, by member id
  leftAt: Record<string, number>;
  quietAt: number | null;
  members: Map<string, Member>;
  conns: Map<string, Conn>;
  doc: { v: number; by: string | null; sid: string | null; value: Doc };
  match: Match | null;
  // the running match's engine, while the pitch is awake: never persisted (game.ts)
  game: { n: number; game: Game; gone: Set<string> } | null;
  // an engine that failed is not asked again before this, ms
  serveAfter: number;
  open: { made: number; seats: number; state: string; score?: Score } | null;
  listing: { entry: Entry | null; at: number | null };
  // undefined on waking, when the alarm that is set is not known
  alarmAt: number | null | undefined;
  thin: Map<string, number>;
  outbox: Map<string, OutboxEntry>;
  outboxBytes: number;
  budget: { [name in BudgetName | "pushes" | "pushBytes"]?: Bucket | null };
  capped: number;
  kicked: string[];
  retired: [id: string, key: string][];
  kickedPlaces: string[];
  released: Release[];
  pin: Pin | null;
  pinTries: PinTries[];
  record: PitchRecord | null;
  recordAt: number | null;
  // when the host last picked what is played here (section 4f), or null while it is still
  // what the record says
  picked: number | null;
  logBudget: Bucket | null;
  tally: Tally;
};
// A pitch where a check has found the match, the record or the PIN.
export type WithMatch = PitchState & { match: Match };
export type WithRecord = PitchState & { record: PitchRecord };
export type WithPin = PitchState & { pin: Pin };

// ---------- an event, and what it does ----------

export type PitchEvent = { now: number } & (
  | { type: "frame"; conn: string; text: unknown; addr?: string | null }
  | { type: "close"; conn: string }
  | { type: "pushed" | "dropped"; k: string }
  | { type: "record"; record: unknown }
  | { type: "release"; acct?: unknown; d?: unknown; u?: unknown }
  | { type: "tick"; heard?: Record<string, number> }
);
// An event before the object puts the time on it.
export type Untimed<E> = E extends unknown ? Omit<E, "now"> : never;

// Everything one event gathers, until `finish` makes effects of it.
export type Context = {
  st: PitchState;
  now: number;
  out: Effect[];
  dirty: Record<
    "pitch" | "doc" | "members" | "match" | "head" | "tally",
    boolean
  >;
  acts: (Act & { n: number })[];
  emotes: (KeptEmote & { n: number; i: number })[];
  clearActs: boolean;
  pushes: OutboxEntry[];
  resend: OutboxEntry[];
  unbox: string[];
  listing: EffectOf<"listing"> | null;
  lobby: EffectOf<"lobby"> | null;
  notes: Note[];
  wipe: boolean;
  readRecord: boolean;
};
export type Note = { what: string; [field: string]: any };

// The records a persist writes (core.ts "persistence").
export type Persisted = {
  pitch: Fields;
  doc: Fields;
  members: Fields[];
  match: Fields;
  head: Fields;
  tally: Fields | null;
  clearActs: boolean;
  acts: Context["acts"];
  emotes: Context["emotes"];
  outbox: OutboxEntry[];
  unbox: string[];
};
// The same records read again, perhaps as an older server wrote them.
export type Stored = {
  pitch?: any;
  doc?: any;
  members?: any[];
  match?: any;
  head?: any;
  tally?: any;
  acts?: any[];
  emotes?: any[];
  outbox?: any[];
};
// A socket still open as the pitch wakes, from its attachment.
export type Waking = {
  conn: string;
  member?: string | null;
  role?: string | null;
  rev?: number;
  addr?: string | null;
  emotes?: boolean;
  pings?: number | null;
  heard?: number;
};

export type Effect =
  | { kind: "send"; to: string[]; frame: Frame }
  | { kind: "close"; conn: string; code: number; reason: string }
  | {
      kind: "attach";
      conn: string;
      member: string | null;
      role: string | null | undefined;
      rev?: number;
      emotes?: boolean;
      pings?: number;
    }
  | ({ kind: "persist" } & Partial<Persisted>)
  | { kind: "wipe" }
  | { kind: "alarm"; at: number | null }
  | {
      kind: "push";
      k: string;
      made: number | null;
      topic: string;
      body: Fields;
    }
  | { kind: "lobby"; people: number; accounts: string[]; who?: string }
  | { kind: "listing"; pitch: string; entry: Entry | null }
  | { kind: "read-record" }
  | ({ kind: "note" } & Note);
export type EffectKind = Effect["kind"];
export type EffectOf<K extends EffectKind> = Extract<Effect, { kind: K }>;
export type Ports = { [K in EffectKind]: (effect: EffectOf<K>) => unknown };

// ---------- the open games list ----------

export type Score = { A: number; B: number };
export type Entry = {
  made: number;
  players: number;
  watchers: number;
  seats: number;
  state: string;
  listed?: boolean;
  house?: string;
  level?: string;
  score?: Score;
  scene?: string;
  pin?: boolean;
  only?: boolean;
  variant?: string;
  game?: string;
  rec?: { tag: string | null; name: string | null; open: boolean };
  accts?: string[];
};
// One report of a pitch's entry, as its object sends it.
export type Report = {
  pitch: string;
  entry: Entry | null;
  at: number;
  seq?: number;
};
export type Revision = { at: number; seq: number };
export type LobbyRow = Revision & {
  pitch: string;
  exp: number;
  entry: Entry | null;
};
export type ListedRow = LobbyRow & { entry: Entry };
export type LobbyStore = {
  get(pitch: string): Revision | undefined;
  set(pitch: string, row: LobbyRow): void;
};
export type House = { level: string; pitches: string[] };

// ---------- the Worker ----------

export type RateLimiter = {
  limit(by: { key: string }): Promise<{ success: boolean }>;
};
export type Env = {
  // the two objects' namespaces; what their stubs answer is not typed
  PITCH?: any;
  LOBBY?: any;
  CONNECT_LIMIT?: RateLimiter;
  PITCHES_LIMIT?: RateLimiter;
} & { [Name in EnvText]?: string };
type EnvText =
  | "ACTS_BURST"
  | "ACTS_MAX"
  | "ACTS_PER_MINUTE"
  | "ALLOWED_ORIGINS"
  | "CARD_CITY"
  | "CARD_KEY"
  | "COMMIT"
  | "COMMIT_ORDER"
  | "DEV_KEY"
  | "DEV_WATCH_PREFIX"
  | "DEV_WRITE_FIRST_PREFIX"
  | "HOUSE_CODES_LOCAL"
  | "HOUSE_COPIES"
  | "HOUSE_PITCHES"
  | "LISTING_GAP_MS"
  | "LOG"
  | "OBSERVERS_MAX"
  | "PITCH_PIN"
  | "PLAYING_NOW"
  | "PUSHES_PER_DAY"
  | "PUSH_BYTES_PER_DAY"
  | "PUSH_SECRET"
  | "PUSH_TRIES_MAX"
  | "PUSH_URL"
  | "SOCKETS_MAX"
  | "STARTS_BURST"
  | "STARTS_PER_HOUR"
  | "UNKNOWN_PITCH"
  | "VERSION"
  | "WATCH_GAP_MS"
  | "WATCH_PUSH";
// The setting names that hold a number.
export type EnvName = EnvText;
