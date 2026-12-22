// What shot.mjs takes of each step in fixtures.js: ms after the step begins.
export const WHEN = {
  "Tied after six": 900,
  "Walk-off": 500,
  "Final, throw-off": 2600,
};
export const EXTRA = [
  // [name, step's label, ms after it begins]
  ["walkoff-word", "Walk-off", 2300],
  ["survivors-card", "Middle, survivors", 1900],
  ["early-card", "Early king", 2900],
  ["final-late", "Walk-off", 5200],
];
