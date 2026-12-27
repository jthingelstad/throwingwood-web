#!/usr/bin/env bash
# The linters for the Python and shell scripts: mistakes only, no style, and no file is
# changed. The Python rules are in ruff.toml. pipx keeps the pinned versions in its own cache.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

fail=0
files() { git ls-files -z -co --exclude-standard -- "$@"; }

files '*.py' | xargs -0 pipx run --spec ruff==0.17.8 ruff check || fail=1
files '*.sh' | xargs -0 pipx run --spec shellcheck-py==0.12.0.1 shellcheck --severity=warning || fail=1
exit $fail
