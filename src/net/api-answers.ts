// What the api answers, by route (backend/api/API.md is the contract). Types only: nothing
// here is in the page. tests/contract/api-answers.test.mjs holds every answer recorded in
// contract/api-exchanges.json to these, field by field, so a route that changes fails there
// until this file says the same. A field that may be missing is `?`; one the api sends as
// null is `| null`. A client still reads an answer as something that may be damaged or from
// an api a version ahead: a type here is no reason to drop a check.

export type City = {
  country: string;
  lat: number;
  lon: number;
  name: string;
  region: string;
};
export type Point = { lat: number; lon: number };
export type Card = { city: City | null; king: string; name: string };
export type EmoteCount = { count: number; id: string };

export type Account = {
  appleInactive?: boolean;
  card: Card | null;
  created: number;
  deviceLanguage?: string;
  email: string;
  emailDisabled?: boolean;
  emotes?: EmoteCount[];
  id: string;
  language?: string;
  linked?: string[];
  modes?: string[];
  modesEnded?: string[];
  newsletter: boolean;
  recoveryEmail?: string;
  // null only for an account the tags have not reached yet
  tag: string | null;
  turnNotices?: boolean;
};
export type AccountAnswer = { account: Account };
// `made`: this sign-in made the account
export type SignedIn = { account: Account; made: boolean };

export type BadgeLevels = {
  beginner?: number;
  club?: number;
  one?: number;
  pro?: number;
};
export type OwnBadge = {
  best?: boolean;
  count: number | null;
  earned: BadgeLevels;
  group?: string;
  icon?: string;
  id: string;
  level: string | null;
  levels?: BadgeLevels;
  name?: string;
  unit?: string[];
  words?: string;
};
export type BadgeGroup = {
  game?: string;
  id: string;
  name: string;
  variant?: string;
};
export type Badges = {
  adornment?: number;
  badges: OwnBadge[];
  groups?: BadgeGroup[];
  levels: number;
};

export type GiftNews = {
  at: number;
  chips: number;
  emote: string | null;
  id: string;
  kind: string;
  message: string;
  title: string;
};
export type News = { balance: number; news: GiftNews[] };

export type Payment = {
  amount: number;
  at: number;
  badge?: string;
  emote?: string | null;
  gift?: string;
  kind: string;
  level?: string;
  n?: number;
  opponent?: string | null;
  parts?: { played: number; standing: number; streak: number; won: number };
  pitch?: string;
  standing?: number | null;
  variant?: string;
  won?: boolean;
};
// `until`: when the day's count starts again, or null before the first of the day
export type ChipDay = { of: number; paid: number; until: number | null };
export type Chips = {
  balance: number;
  modes?: { streak: number; today: ChipDay; variant: string }[];
  news?: GiftNews[];
  payments?: Payment[];
  preview?: boolean;
  recent?: Payment[];
  streak: number;
  today: ChipDay;
  variant?: string;
  zone: string;
};
export type MatchChips = {
  amount?: number;
  balance?: number;
  preview?: boolean;
  status: string;
};

export type Emotes = {
  balance: number;
  catalogRevision: string;
  fav: string[];
  owned: string[];
  prices: { beginner: number; club: number; flags: number; pro: number };
  used: Record<string, number>;
};

// Who else was in a game: `bot` is a computer's level, `gone` an account that was deleted.
export type GamePlayer = {
  bot: string | null;
  gone: boolean;
  king: string | null;
  name: string | null;
  tag: string | null;
};
export type OwnGame = {
  actions?: number;
  at: number;
  badges?: { id: string; level: string }[] | null;
  checked?: boolean | null;
  chips?: number | null;
  game?: string | null;
  how?: string | null;
  id?: string | null;
  kind?: string;
  n?: number | null;
  old?: boolean;
  options?: Record<string, string | number | boolean>;
  over?: boolean;
  pitch: {
    code: string;
    faded: boolean;
    name: string | null;
    scene: string | null;
    tag: string | null;
  } | null;
  side?: string;
  split?: number;
  started?: number;
  tag?: string | null;
  time?: number;
  turn?: string | null;
  variant?: string;
  vs: GamePlayer[];
  with: GamePlayer[];
  won: boolean | null;
};

export type PitchPlayer = {
  games: number;
  king: string | null;
  name: string | null;
  tag: string;
};
// A pitch's own row, as every route that answers one gives it.
export type PitchRow = {
  // a player's Backyard, and whether they are in the game now
  backyard?: boolean;
  here?: boolean;
  code: string;
  faded: number | null;
  games: number;
  last: number | null;
  listed: boolean;
  made: number | null;
  mine: boolean;
  mode: string;
  name: string | null;
  open: boolean;
  pin: boolean;
  pinCode?: string;
  point: Point | null;
  quick: boolean;
  regulars: number;
  scene: string;
  tag: string | null;
  variant?: string;
};
export type MadePitch = PitchRow & { game?: string };
export type PitchRecord = PitchRow & {
  game?: string | null;
  emotes: EmoteCount[];
  maker: { king: string | null; name: string | null; tag: string } | null;
  on: number | null;
  players: PitchPlayer[];
  playersHidden?: boolean;
  you?: { games: number };
};
// The player's own Backyard (API.md "Backyards").
export type Backyard = PitchRow & { hidden: boolean };
export type OwnPitch = PitchRow & {
  fadesAt: number | null;
  followed: boolean;
  // how many each mode takes, on a call that names a mode ("What a pitch plays")
  modes?: Record<string, number>;
  played: boolean;
  plays: number;
};
export type Place = {
  code: string;
  games: number;
  last: number | null;
  listed: boolean;
  mine: boolean;
  name: string | null;
  point: Point | null;
  regulars: number;
  scene: string;
  tag: string | null;
};
export type NearPitch = {
  code: string;
  games: number;
  km: number;
  last: number | null;
  name: string | null;
  regulars: number;
  scene: string;
  tag: string | null;
};
export type ListedPitch = {
  backyard?: boolean;
  here?: boolean;
  code: string;
  faded: boolean;
  fadesAt: number | null;
  followed: boolean;
  free: number | null;
  friends: { name: string | null; tag: string }[];
  games: number;
  house: boolean;
  km?: number;
  last: number | null;
  level: string | null;
  made: number | null;
  mine: boolean;
  mode: string;
  name: string | null;
  pin: boolean;
  played: boolean;
  playedAt?: number;
  players: number;
  quick: boolean;
  scene: string;
  score: { A: number; B: number } | null;
  seats: number | null;
  state: string;
  tag: string | null;
  watchers: number;
  why: string;
};
export type Watched = {
  at: number;
  auto: boolean;
  code: string;
  name: string | null;
  scene: string | null;
  tag: string | null;
};

// A kept match: the start, every action and the hash after it. The engine reads `setup`
// and each action, never this page, so they stay as they come.
export type KeptMatch = {
  cpu?: string;
  engine?: string;
  h0: string;
  hash: string;
  log: { a: any; h: string; ts?: number }[];
  n: number;
  players?: Record<"A" | "B", { id: string; name: string }[]>;
  removed?: boolean;
  setup?: any;
  snap: string;
  v?: number;
};
export type Sides<T> = { A: T; B: T };
export type KeptGame = {
  n: number;
  names: Sides<string | null>;
  tag?: string | null;
  turn: number | null;
  v: number;
  variant?: string;
  winner: string | null;
};
export type KeptResult = {
  computer: { level: string; side: string } | null;
  how: string | null;
  teams: Sides<string> | null;
  turn: number | null;
  winner: string | null;
};
export type Replay = {
  at: number | null;
  emotes?: { by: string; d: number; id: string; s: number; seat?: number }[];
  expired?: boolean;
  games: KeptGame[];
  n?: number;
  pitch: string;
  replay: KeptMatch | null;
  result?: KeptResult;
  sealed: boolean;
  tag?: string | null;
  v: number;
  variant?: string;
};

export type TaggedGame = {
  at: number;
  expired: boolean;
  n: number | null;
  pitch: { name: string | null; tag: string } | null;
  players: {
    bot: boolean;
    gone?: boolean;
    level?: string;
    name: string | null;
    side: string;
    tag: string | null;
    withYou?: number;
  }[];
  result: KeptResult;
  sealed: boolean;
  tag: string;
};
export type TaggedPitch = {
  code?: string;
  emotes: EmoteCount[];
  faded: number | null;
  games: number;
  join: boolean;
  last: number | null;
  listed: boolean;
  made: number;
  mode: string;
  name: string | null;
  open: boolean;
  pin: boolean;
  players: PitchPlayer[];
  playersHidden?: boolean;
  quick: boolean;
  regulars: number;
  scene: string;
  tag: string;
  variant?: string;
};
export type TaggedPlayer = {
  adorn?: number;
  backyard?: { code: string; here: boolean; tag: string | null };
  // a badge's id to what is known of it: levels, or a place in a line
  badges?: Record<string, (string | number)[]>;
  city?: { name: string; region: string | null };
  country: string | null;
  earned?: Record<string, number>;
  emotes: EmoteCount[];
  king: string | null;
  name: string | null;
  pitchList: {
    code: string;
    games: number;
    made: boolean;
    name: string | null;
    scene: string;
    tag: string | null;
  }[];
  pitches: string[];
  pitchesTotal: number;
  tag: string;
  withYou?: number;
};
export type Tagged = {
  game?: TaggedGame;
  kind: string;
  pitch?: TaggedPitch;
  player?: TaggedPlayer;
  replay?: KeptMatch | null;
  tag: string;
};

// A code to type on another device, asked after every `every` seconds until `expires`.
export type PairStart = {
  code: string;
  every: number;
  expires: number;
  poll: string;
};

export type Modes = {
  beta: string[];
  disabled: string[];
  engine: string;
  public: string[];
};
export type GamesPage = { games: OwnGame[]; next: string | null };
// What Home shows, in one call: signed out it is `account` and `modes` alone, and a part
// that could not be read is null (API.md "Home in one call").
export type Home = {
  account: Account | null;
  backyard?: Backyard | null;
  badges?: Badges | null;
  chips?: Chips | null;
  games?: Record<string, GamesPage> | null;
  here?: boolean;
  modeBadges?: Badges | null;
  modes: Modes;
  pitches?: OwnPitch[] | null;
};

export type ApiAnswers = {
  "GET /account": { account: Account; here: boolean };
  "GET /account/badges": Badges;
  "GET /account/chips": Chips;
  "GET /account/device/web-key": { key: string };
  "GET /account/emotes": Emotes;
  // the whole of what is kept, for a file the player saves: read by nobody here
  "GET /account/export": Record<string, any>;
  "GET /account/games": GamesPage;
  "GET /account/home": Home;
  "GET /account/link": { email: string };
  "GET /account/news": News;
  "GET /account/pitches": { pitches: OwnPitch[] };
  "GET /account/sheet": { name: string; tag: string; text: string };
  "GET /account/watch": { watching: Watched[] };
  "GET /health": { bundle: string | null; commit: string | null; ok: boolean };
  "GET /modes": Modes;
  "GET /pitch/{code}": { pitch: PitchRecord };
  "GET /pitch/{code}/place": { place: Place };
  "GET /pitch/{code}/players": {
    hidden?: boolean;
    next: string | null;
    players: (PitchPlayer & {
      last: number | null;
      maker: boolean;
      you: boolean;
    })[];
    total: number;
  };
  "GET /pitches/list": {
    fallback: ListedPitch | null;
    next: string | null;
    pitches: ListedPitch[];
    total: number;
  };
  "GET /pitches/near": { pitches: NearPitch[] };
  "GET /places": { places: City[] };
  "GET /replay": Replay;
  "GET /tag/{tag}": Tagged;
  "POST /account/apple/cancel": { cancelled: boolean };
  "POST /account/apple/challenge": {
    audience: string;
    expires: number;
    nonce: string;
    redirectUri?: string;
    state: string;
    verifier: string;
  };
  "POST /account/apple/create": SignedIn;
  "POST /account/apple/link": { linked: boolean };
  // signed in; or no player is linked, and what may be done about it
  "POST /account/apple/verify": {
    account?: Account | string;
    canCreate?: boolean;
    confirm?: boolean;
    made?: boolean;
    unlinked?: boolean;
  };
  "POST /account/card-token": { card: string; expires: number };
  "POST /account/chips/match": MatchChips;
  "POST /account/claim": Partial<Badges> & {
    claimed: boolean;
    pending: boolean;
  };
  "POST /account/create": SignedIn;
  "POST /account/disconnect": AccountAnswer;
  "POST /account/disconnect/check": { ready: boolean; reason?: string };
  "POST /account/emotes/buy": Emotes & { bought: boolean };
  "POST /account/news/seen": News;
  "POST /account/games/match": { game: OwnGame | null };
  "POST /account/recovery/start": { sent: boolean };
  "POST /account/recovery/verify": AccountAnswer;
  "POST /account/start": { sent: boolean };
  "POST /account/steam": SignedIn;
  "POST /account/steam/link": { linked: boolean };
  "POST /account/steam/pair/approve": { approved: boolean; expires: number };
  "POST /account/steam/pair/cancel": { cancelled: boolean };
  "POST /account/steam/pair/finish": { linked: boolean };
  "POST /account/steam/pair/poll": {
    name?: string | null;
    tag?: string;
    waiting?: boolean;
  };
  "POST /account/steam/pair/start": PairStart;
  "POST /account/tv": PairStart;
  "POST /account/tv/confirm": { confirmed: boolean };
  "POST /account/tv/poll": Partial<SignedIn> & { waiting?: boolean };
  "POST /account/use-here": { here: boolean };
  "POST /account/verify": SignedIn;
  "POST /game": {
    id?: string;
    ok: boolean;
    reward?: { amount: number; balance: number; preview: boolean };
    tag?: string;
  };
  "POST /pitch/{code}/open-again": { pitch: PitchRecord };
  "POST /pitches": { pitch: MadePitch };
  "POST /push": {
    duplicate?: boolean;
    kept?: boolean;
    ok: boolean;
    pitch?: {
      faded: boolean;
      fixed: boolean;
      game?: string;
      name: string | null;
      open: boolean;
      opened: number | null;
      pin: { hash: string; salt: string } | null;
      quick: boolean;
      scene: string;
      tag: string;
      variant?: string;
    } | null;
    why?: string;
  };
  "POST /reel": { pitch: string; reel: null; v: number; why: string };
  "POST /report": { ok: boolean };
  "POST /share": { code: string | null; tag?: string; v: number; why?: string };
  "PUT /account/backyard": { backyard: Backyard };
  "PUT /account/card": AccountAnswer;
  "PUT /account/emotes/fav": Emotes;
  "PUT /account/language": AccountAnswer;
  "PUT /account/newsletter": AccountAnswer;
  "PUT /account/turn-notices": AccountAnswer;
  "PUT /account/watch/{code}": { watch: { at: number; code: string } };
  "PUT /pitch/{code}/place": { place: Place };
  "PUT /pitch/{code}/scene": { pitch: PitchRow };
};
