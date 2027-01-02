// The api's own shapes: a request and its answer, the accounts table's rows, the two
// stores, and the few things handed from file to file. Types only: nothing here is in the
// built api. API.md "The accounts table" says what each row is for. What the api answers a
// client is src/net/api-answers.ts.
//
// A row is read by its key, so its key says its type: `store.get(pk, "card")` is a
// `CardRow`, and `store.query(pk, "log#")` a list of `LogRow`. A key the compiler cannot
// see (a variable that is only a string) answers `Row`, whose fields are not checked.

import type { memoryStore } from "./memory-store.ts";

export type Side = "A" | "B";
export type Sides<T> = { A: T; B: T; [side: string]: T };

// ---------- a request ----------

export type ApiRequest = {
  method: string;
  path: string;
  query: Record<string, any>;
  headers: Record<string, any>;
  body: Buffer;
  ip?: string | null;
};
export type Headed = Pick<ApiRequest, "headers">;
export type ApiReply = {
  status: number;
  headers: Record<string, any>;
  body: string;
};
// What a client sent, read from its JSON and not checked yet: any field may be anything.
export type Message = Record<string, any>;

// ---------- the accounts table's rows ----------

type Key = { pk: string; sk: string };
type Kept = Key & { exp?: number };
type Expiring = Key & { exp: number };
export type Row = Kept & { [field: string]: any };

export type AtRow = Kept & { at: number };
export type CountRow = Expiring & { n: number };
export type Spot = [lat: number, lon: number] | number[];

export type ActiveRow = Kept & {
  gen?: number;
  pitchside?: string | null;
  primary?: string | null;
  tv?: string | null;
  use?: string;
  useAt?: number;
  useN?: number;
  usePitches?: string[];
};
// an Apple or a Steam login on its account
export type LinkRow = Kept & {
  closing?: boolean;
  epoch?: string;
  identity: string;
  inactive?: boolean;
};
export type Levels = { [level: string]: number };
export type BadgeRow = Kept & {
  changed: number;
  count: number;
  earned: Levels;
  id: string;
  level?: string;
  rev?: number;
};
export type BadgesRow = Kept & {
  adornment?: number;
  at?: number;
  // each badge's level and count, for the card token
  b?: { [badge: string]: any[] };
  levels?: number;
  rev?: number;
};
export type CardCity = {
  country: string;
  lat: number;
  lon: number;
  name: string;
  region: string;
};
export type CardRow = Kept & {
  changed: number;
  city: CardCity | null;
  country: string | null;
  king: string;
  name: string;
  point: Spot | null;
};
export type Parts = {
  beta?: number;
  played: number;
  standing: number;
  streak: number;
  won: number;
};
export type LedgerRow = Kept & {
  amount: number;
  at: number;
  badge?: string;
  emote?: string;
  gift?: string;
  kind: string;
  level?: string;
  opponent?: string | null;
  parts?: Parts;
  standing?: number | null;
  won?: boolean;
};
export type ChipsRow = Kept & {
  badges?: string[];
  balance: number;
  ends?: number;
  n?: number;
  rev: number;
  streak?: number;
  tz?: string;
};
export type ChipsStopRow = Kept & { at: number; reason: string };
export type DeviceRow = Kept & {
  at: number;
  // a browser's two keys (webpush.ts)
  auth?: string;
  p256dh?: string;
  modeTurns?: boolean;
  platform: string;
  sandbox?: boolean;
  token: string;
};
export type EmailRow = Kept & {
  created: number;
  email: string;
  listed?: boolean;
  newsletter?: boolean;
};
// how often each emote was sent, by its id
export type EmoteUseRow = Kept & { [emote: string]: any };
export type EmotesRow = Kept & { fav?: string[]; owned: string[]; rev: number };
export type FirstRow = Kept & { at: number; late?: boolean };
export type GiftRow = Kept & {
  chips: number;
  emote?: string | null;
  from?: number | string;
  id: string;
  made?: number;
  message: string;
  paid?: number;
  title: string;
  until?: number | string;
};
export type GiftedRow = Kept & {
  at: number;
  chips: number;
  emote: string | null;
  gift: string;
  message: string;
  own?: boolean;
  seen?: number;
  title: string;
};
export type LanguageRow = Kept & { deviceLanguage?: string; language?: string };
// one seat of a kept game: whose it was, never both an account and a bot
export type LoggedSeat = {
  acct?: string;
  bot?: string;
  name?: string;
  tag?: string | null;
};
export type LogRow = Kept & {
  at: number;
  gtag?: string | null;
  kind: string;
  made?: number;
  n?: number;
  pitch?: string;
  record?: string;
  rev?: number;
  seats: Sides<LoggedSeat[]>;
  side?: string | null;
  won?: boolean | null;
};
// What one seat did in a finished match (the engine's badges.facts), with what the api
// adds to it before it counts.
export type SeatFacts = {
  accounts?: number;
  acct?: string | null;
  base?: number;
  beta?: boolean;
  bot?: boolean;
  commit?: string;
  countries?: string[];
  counts?: any;
  date?: string;
  doubles?: number;
  earlyResign?: boolean;
  field?: number;
  full?: boolean;
  host?: boolean;
  how?: string;
  key?: string;
  kid?: boolean;
  king?: boolean;
  level?: string;
  name?: string;
  opponent?: string | null;
  opponents?: any[];
  pitch?: string;
  resigned?: boolean;
  result?: string | null;
  scene?: string;
  season?: string;
  seat: number;
  side: Side;
  standing?: number | null;
  surface?: string;
  throws?: number;
  triples?: number;
  turns?: number;
  vsBot?: string;
  where?: string;
};
export type MatchRow = Kept & {
  at: number;
  ledger?: string;
  once?: string;
  paid?: number;
  rec: SeatFacts;
  // when the match ended (since 2026-12-10)
  t?: number;
};
export type ModeBadgeRow = Kept & {
  changed: number;
  count: number | null;
  earned: Levels;
  id: string;
  level?: string;
  rev: number;
  told?: { [level: string]: string };
};
export type ModeChipsRow = Kept & {
  ends: number;
  n: number;
  rev: number;
  streak: number;
};
export type ModeGameRow = Kept & {
  actions?: number;
  asked?: number;
  asks?: number;
  at?: number;
  badges?: { id: string; level: string }[];
  checked?: boolean;
  engine?: string;
  // the mode's own words for how a seat did (src/modes/)
  facts?: any;
  game?: string;
  home?: string;
  how?: string | null;
  made?: number;
  n?: number | null;
  old?: boolean;
  options?: any;
  over: boolean;
  paid?: number;
  parts?: any;
  pitch?: string | null;
  record?: string;
  rev?: number;
  seats: Sides<LoggedSeat[]>;
  side: Side;
  started: number;
  variant: string;
  winner?: string | null;
};
export type ModesRow = Kept & {
  at: number;
  ended?: { [mode: string]: number };
  modes: string[];
};
// the engines on trial an account may play (engines-flag.ts)
export type EnginesRow = Kept & { at: number; engines: string[] };
export type RecoveryRow = Kept & { email: string };
export type RecoveryCodeRow = Expiring & {
  ch: string;
  email: string;
  session: string;
  th: string;
  tries: number;
};
export type SeasonRow = Kept & {
  base: number;
  doubles: number;
  field: number;
  kings: number;
  matches: number;
  season: string;
  throws: number;
  triples: number;
  won: number;
};
export type SessionRow = Expiring & {
  appleProof?: string;
  emailAddress?: string;
  emailProof?: boolean;
  gen?: number;
  linked?: boolean;
  made: number;
  method?: string;
  multi?: boolean;
  pitchside?: boolean;
  proofAt?: number;
  providerEpoch?: string;
  providerIdentity?: string;
  slotted?: boolean;
  tv?: boolean;
  used: number;
};
export type SheetRow = Kept & {
  at: number;
  name: string;
  tag: string;
  text: string;
};
export type TaggedRow = Kept & { at?: number; tag: string };
export type TurnNoticesRow = Kept & { off: boolean };
export type WatchRow = Kept & { at: number; auto?: boolean; pin?: boolean };
export type FriendRow = Kept & { games: number; last: number; tag?: string };
export type ClaimRow = Kept & {
  acct: string;
  at: number;
  beta?: boolean;
  pending?: boolean;
};
export type FactsRow = Kept & {
  countries?: string[];
  host?: string | null;
  seated?: Sides<(string | null)[]>;
  seats: SeatFacts[];
};
export type PlaceRow = Kept & {
  // a player's own pitch (backyard.ts), and when they were last in the game
  backyard?: boolean;
  seen?: number;
  area?: string | null;
  changed?: number;
  faded?: number;
  game?: string;
  games?: number;
  last?: number | null;
  listed?: boolean;
  made?: number;
  maker?: string;
  mode?: string;
  name?: string | null;
  opened?: number;
  pin?: string;
  pinHash?: string;
  pinSalt?: string;
  point?: Spot | null;
  quick?: boolean;
  regulars?: number;
  reopened?: number;
  scene?: string;
  tag?: string;
  town?: any;
  unlisted?: boolean;
  variant?: string;
  // when a host last picked what is played (API.md "What a pitch plays")
  picked?: number;
};
export type RegularRow = Kept & {
  counted?: boolean;
  first: number;
  games: number;
  last: number;
};
export type WatcherRow = Kept & { at: number; pushed?: number };
export type LoginRow = Expiring & {
  ch?: string;
  createVia?: string;
  email?: string;
  intent?: string;
  newsletter?: boolean;
  proofAt?: number;
  th: string;
  tries?: number;
};
// What a tag names ("Tags"): `gone` once its account is deleted.
export type Tagged = {
  acct?: string;
  code?: string;
  gone?: number;
  kind: string;
  made?: number;
  mk?: string;
  n?: number;
};

// The rows by sk. A key with more after its # is written with the rest open.
export interface Rows {
  active: ActiveRow;
  apple: LinkRow;
  badges: BadgesRow;
  card: CardRow;
  chips: ChipsRow;
  "chips-stop": ChipsStopRow;
  email: EmailRow;
  "emote-use": EmoteUseRow;
  emotes: EmotesRow;
  engines: EnginesRow;
  language: LanguageRow;
  link: LoginRow;
  modes: ModesRow;
  place: PlaceRow;
  recovery: RecoveryRow;
  "recovery-code": RecoveryCodeRow;
  steam: LinkRow;
  "turn-notices": TurnNoticesRow;
  [badge: `badge#${string}`]: BadgeRow;
  [channel: `channel#${string}`]: AtRow;
  [paid: `chips#${string}`]: LedgerRow;
  [claim: `claim#${string}`]: ClaimRow;
  [device: `device#${string}`]: DeviceRow;
  [facts: `facts#${string}`]: FactsRow;
  [first: `first#${string}`]: FirstRow;
  [gift: `gift#${string}`]: GiftRow;
  [got: `gifted#${string}`]: GiftedRow;
  [tag: `gtag#${string}`]: TaggedRow;
  [game: `log#${string}`]: LogRow;
  [made: `made#${string}`]: AtRow;
  [match: `match#${string}`]: MatchRow;
  [badge: `mode-badge#${string}`]: ModeBadgeRow;
  [mode: `mode-chips#${string}`]: ModeChipsRow;
  [game: `mode-game#${string}`]: ModeGameRow;
  [made: `mode-made#${string}`]: AtRow;
  [played: `mode-played#${string}`]: AtRow;
  [played: `played#${string}`]: AtRow;
  [regular: `player#${string}`]: RegularRow;
  [season: `season#${string}`]: SeasonRow;
  [session: `session#${string}`]: SessionRow;
  [sheet: `sheet#${string}`]: SheetRow;
  [code: `unwatched#${string}`]: AtRow;
  [code: `watch#${string}`]: WatchRow;
  [id: `watcher#${string}`]: WatcherRow;
  [friend: `with#${string}`]: FriendRow;
}
export type RowAt<S extends string> = S extends keyof Rows ? Rows[S] : Row;

// ---------- the stores ----------

export type Fields = Record<string, any>;
// One write of several that go together or not at all (accounts-store.ts "atomic").
export type Op = {
  pk?: string;
  sk?: string;
  put?: Row;
  remove?: boolean;
  set?: Fields;
  unset?: string[];
  add?: Record<string, number>;
  absent?: boolean;
  present?: boolean;
  live?: boolean;
  missing?: string[];
  equals?: Fields;
  below?: Record<string, number>;
};
export type AccountsStore = {
  get<S extends string>(pk: string, sk: S): Promise<RowAt<S> | null>;
  put(
    item: Row,
    how?: { ifAbsent?: boolean; ifPresent?: boolean; guard?: Op | null },
  ): Promise<boolean>;
  take<S extends string>(pk: string, sk: S): Promise<RowAt<S> | null>;
  del(pk: string, sk: string): Promise<void>;
  query<S extends string = string>(pk: string, prefix?: S): Promise<RowAt<S>[]>;
  page<S extends string>(
    pk: string,
    prefix: S,
    which?: { before?: string | null; limit?: number },
  ): Promise<RowAt<S>[]>;
  count(pk: string, sk: string, cap: number, exp: number): Promise<boolean>;
  addTry(
    pk: string,
    sk: string,
    max: number,
    th: string,
  ): Promise<number | null>;
  tally(
    pk: string,
    sk: string,
    change?: { add?: Record<string, number>; set?: Fields },
    how?: { ifPresent?: boolean; atLeast?: Record<string, number> },
  ): Promise<boolean>;
  claim(
    pk: string,
    sk: string,
    field: string,
    notAfter: number,
    value: number,
  ): Promise<boolean>;
  takePlace(place: {
    mark: Row;
    line: Key;
    cap: number;
    award: Row;
    guard?: Op | null;
  }): Promise<boolean>;
  countOnce(
    mark: Key & { flag: string },
    counter: Key & { field: string },
  ): Promise<boolean>;
  edit<S extends string>(
    pk: string,
    sk: S,
    change?: { set?: Fields; unset?: string[] },
    how?: { equals?: Fields; missing?: string[]; ifPresent?: boolean },
  ): Promise<{ old: RowAt<S> | null } | null>;
  atomic(ops: Op[]): Promise<boolean>;
};
// The pitches table's store: dynamo-store.ts is held to the one in memory.
export type PitchStore = Omit<
  ReturnType<typeof memoryStore>,
  "items" | "writes"
>;

// ---------- handed from file to file ----------

// Who a signed-in account proved to be, for a change to how it signs in (accounts.ts).
export type SignInProof = {
  action: string;
  appleProof?: string;
  emailAddress?: string;
  epoch?: string;
  gen: number;
  id: string;
  legacy: boolean;
  proofAt: number;
  sk: string;
};
// A login Apple or Steam vouched for, on its way to an account.
export type Provider = {
  credential?: string;
  email?: string | null;
  epoch?: string;
  identity: string;
  issuedAt?: number;
  method: string;
};
// What Apple's token said once it was checked (apple-provider.ts).
export type Verified = {
  audience?: string;
  credential?: string;
  issuedAt?: number;
  issuer: string;
  subject: string;
  token?: string;
  verifiedAt?: number;
  verifiedEmail?: string | null;
};

// An action of a match as a client or the pitch server sends it.
export type GameAction = { type: string; [field: string]: any };
// An action in a match's log: `h` the engine's hash after it, `ts` when.
export type LoggedAction = {
  a: GameAction;
  by?: number;
  h?: string;
  ts?: number;
};
// A match played on one device, as it is sent to be kept (API.md "A device match").
export type DeviceGame = {
  actions: GameAction[];
  engine: string;
  file?: string;
  final?: string | null;
  hashes?: any[] | null;
  mode: string;
  name?: string;
  options?: Record<string, any>;
  positions?: any[][];
  start: string;
};
// A kept match as the pitches table gives it back (memory-store.ts replayOf).
export type KeptMatch = {
  accounts: Sides<(string | null)[]> | null;
  badge: any;
  checked: { ok: boolean; old?: boolean; v: number } | null;
  cpu: string | null;
  data: string | null;
  emotes: any;
  exp: number;
  level: string | null;
  made: number;
  n: number;
  sealed: boolean;
  started?: number | null;
  v: number;
  variant?: string;
};
// A finished match's line in its pitch's list of games (push.ts gameLine).
export type GameLine = {
  checked?: boolean;
  n: number;
  names: Sides<string | null>;
  turn: number | null;
  v: number;
  variant?: string;
  winner: string | null;
};
// A push from the pitch server, its signature checked (push.ts).
export type Push = {
  body: Message;
  k: string;
  made: number;
  pitch: string;
  sent: number;
  topic: string;
};
// A day's caps on one kind of record, and the size of the one asking.
export type Caps = {
  bytes: number;
  bytesCap: number | null;
  cap: number | null;
};

// A function's environment: a name it was not given is undefined.
export type Env = Record<string, string | undefined>;

// Which game modes are open to whom (../pitch-server/mode-policy.ts).
export type ModePolicy = {
  client: {
    beta: string[];
    disabled: string[];
    engine: string;
    public: string[];
  };
  disabled: Record<string, any>;
  listed: string[];
};
// What a game mode's match was set up with, as its engine takes it.
export type ModeSetup = {
  computer?: string;
  cpu?: string;
  game?: string;
  mode?: string;
  seed?: number;
  start?: {
    day: number;
    hour: number;
    min: number;
    month: number;
    utcOffset: number;
    year: number;
  };
  teams: Sides<any>;
  variant: string;
  variantOptions?: Record<string, any>;
  variantRev?: number;
};
// How a game mode's match from Home was started.
export type HomeStart = {
  bot?: string;
  bots?: { [lane: string]: string };
  opts?: ModeSetup;
  side?: string;
  started: number;
  variant: string;
};
// A game mode's match as its record holds it.
export type ModeMeta = {
  engine?: string;
  h0?: string;
  hash?: string;
  log?: LoggedAction[];
  n?: number;
  removed?: boolean;
  setup: ModeSetup;
  snap?: string;
};
// How one seat of a game mode's match came out, by the mode (src/modes/).
export type SeatResult = {
  cpu?: boolean;
  how?: string;
  ownClock?: boolean;
  resigned?: boolean;
  result: string;
  runs?: number;
  time?: number;
  vsBot?: string;
};
export type ModePlayed = {
  engine?: string;
  old?: boolean;
  rev?: number;
  seats?: { [side: string]: SeatResult };
  variant?: string;
};
// A game that counts for a mode's badges.
export type CountedGame = {
  at: number;
  facts: any;
  game: any;
  people: string[];
  sk: string;
  variant: string;
};
// A mode's badge as mode-badges.json words it, and how it is counted.
export type BadgeRule = {
  field?: string;
  how: string;
  prefix?: string;
  same?: string;
  where?: Record<string, any>;
};
export type ModeBadge = {
  count: BadgeRule;
  group: string;
  id: string;
  levels: Levels;
  live?: boolean;
  name: string;
  unit?: string[];
  words: string;
};
export type ModeBadgeGroup = {
  game?: string;
  id: string;
  name: string;
  variant?: string;
};
// A gift as the api's config offers it (gifts.ts).
export type GiftOffer = {
  chips: number;
  emote?: string;
  extra?: number;
  from?: string;
  id: string;
  message: string;
  title: string;
  until?: string;
  who?: string;
};
export type ShopEmote = {
  collection: string;
  defaultAvailable: boolean;
  id: string;
  n: number;
  tier: string | null;
};
