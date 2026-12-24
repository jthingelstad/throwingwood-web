// The engine's Lua as a page downloads it: the vendored sources without their comments
// and indentation, which are nearly half the download and nothing a phone runs. Every
// line keeps its number, so an error names the line it has in vendor/engine/. The
// compiled code is the same, byte for byte (tests/engine/lua-slim.test.mjs), so the
// throws are too.

// In order: a long comment, a comment, the two short strings, a long string, a line's
// end with the spaces round it. The strings are matched only to be left alone.
const TOKENS =
  /[ \t]*--\[(=*)\[[^]*?\]\1\]|[ \t]*--[^\n]*|"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|\[(=*)\[[^]*?\]\2\]|[ \t\r]*\n[ \t]*/g;

// One module's source, slimmed.
export const slimLua = (text) =>
  text.replace(TOKENS, (found) => {
    if (/^["'[]/.test(found)) return found;
    // a line's end, a long comment's own lines, or the space a comment was between words
    if (found.includes("\n")) return found.replace(/[^\n]/g, "");
    return / *--\[=*\[/.test(found) ? " " : "";
  });

// A module map's JSON ({ "core/world": "<source>", ... }), slimmed.
export const slimBundle = (json) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(JSON.parse(json)).map(([name, text]) => [
        name,
        slimLua(text),
      ]),
    ),
  );
