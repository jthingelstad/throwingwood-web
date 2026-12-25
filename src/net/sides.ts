// The seats a match's lists are kept by (`match.players`, a pitch's kept emotes): its two
// sides, or in a game with a lane for each player (Kubb 99, docs/MODES.md "With a friend")
// the lanes A to H it names.
export const LANE = /^[A-H]$/;
export const sidesIn = (lists: any) => [
  "A",
  "B",
  ...Object.keys(lists ?? {})
    .filter((k) => LANE.test(k) && k > "B")
    .sort(),
];
