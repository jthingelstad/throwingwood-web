// Every mode open, whatever the live policy (backend/pitch-server/mode-policy.mjs) has
// paused. The api's setup and the pitch server's harness use it unless a test names its
// own, so a pause changes one line and fails no test of the modes themselves.
import { modePolicy } from "../backend/pitch-server/mode-policy.mjs";
import { VARIANTS } from "../backend/pitch-server/variants.mjs";

export const OPEN_MODES = modePolicy({ publicModes: VARIANTS });
