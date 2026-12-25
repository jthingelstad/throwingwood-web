// Every mode open, whatever the live policy (backend/pitch-server/mode-policy.ts) has
// paused. The api's setup and the pitch server's harness use it unless a test names its
// own, so a pause changes one line and fails no test of the modes themselves.
import { modePolicy } from "../backend/pitch-server/mode-policy.ts";
import { VARIANTS } from "../backend/pitch-server/variants.ts";

export const OPEN_MODES = modePolicy({ publicModes: VARIANTS });
