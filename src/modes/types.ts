// What the modes hand each other. Types only: nothing here is in the page.

// The shell a mode's parts talk to (ctx in src/game/mode-host.ts, where each is described):
// the page it draws on, whose turn it is, and what it may ask of the game.
export type ModeContext = {
  act?: any;
  actions?: any;
  mySide?: any;
  need?: any;
  reduced?: any;
  root?: any;
  screenOf?: any;
  side?: any;
  view?: any;
  [part: string]: any;
};
