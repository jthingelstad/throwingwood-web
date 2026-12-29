// The seats a match's lists are kept by (`match.players`, a pitch's kept emotes): its two
// sides, or in a game with a lane for each player (Kubb 99, docs/MODES.md "With a friend")
// the lanes A to L it names (twelve since engine 4.3; the pitch server's LANE is the same).
export const LANE = /^[A-L]$/;
export const sidesIn = (lists: any) => [
  "A",
  "B",
  ...Object.keys(lists ?? {})
    .filter((k) => LANE.test(k) && k > "B")
    .sort(),
];
