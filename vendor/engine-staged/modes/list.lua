-- The game modes this engine carries (4.0.0; docs/MODES.md): one line each, the only place
-- outside a mode's folder that names it. Each file calls tw.modes.define (core/modes).
-- Removing a mode is deleting its folder, its tests and its line here.
import "core/modes"
import "modes/baseball/mode"
import "modes/power/mode"
import "modes/speed/mode"
