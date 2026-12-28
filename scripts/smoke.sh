#!/usr/bin/env bash
# Runs a built umlx binary the way a user would, on the machine it was built for:
#
#   scripts/smoke.sh path/to/umlx VERSION
#
# Checks --version, new, list, verify, schema, and serve (the editor page and the API). Used by
# CI and the release workflow on Linux, macOS and Windows (Git Bash).
set -euo pipefail

bin="${1:?usage: scripts/smoke.sh BINARY VERSION}"
version="${2:?usage: scripts/smoke.sh BINARY VERSION}"
work="$(mktemp -d)"
server=""
cleanup() {
  if [ -n "$server" ]; then
    # The binary starts the Erlang VM as a child: stop that too.
    command -v pkill > /dev/null && pkill -TERM -P "$server" 2>/dev/null
    kill "$server" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { printf 'smoke: %s\n' "$*" >&2; exit 1; }

step "version"
out="$("$bin" --version)"
echo "$out"
[ "$(echo "$out" | tr -d '\r')" = "umlx $version" ] || fail "expected 'umlx $version', got '$out'"

step "new"
"$bin" new "Smoke test" -t sequence -e -d "$work/diagrams/nested"
ls "$work/diagrams/nested/smoke-test.uml.json" > /dev/null || fail "new didn't write the file"

step "list"
"$bin" list "$work/diagrams" | tee "$work/list.txt"
grep -q "smoke-test" "$work/list.txt" || fail "list doesn't show the new diagram"

step "verify"
"$bin" verify "$work/diagrams" || fail "verify refused a diagram umlx made"
echo '{"version": 1}' > "$work/broken.uml.json"
if "$bin" verify "$work/broken.uml.json"; then fail "verify accepted a broken diagram"; fi

step "schema"
"$bin" schema > "$work/schema.json"
grep -q '"\$schema"' "$work/schema.json" || fail "schema printed nothing useful"

if "$bin" --help 2>&1 | grep -q "umlx export"; then
  step "export"
  if out=$("$bin" export "$work/diagrams/nested/smoke-test.uml.json" -o "$work/out.svg" 2>&1); then
    echo "$out"
    grep -q "<svg" "$work/out.svg" || fail "export didn't write an SVG"
  elif echo "$out" | grep -q "found none"; then
    echo "skipped: no Chromium-family browser on this machine"
  else
    echo "$out"
    fail "export failed"
  fi
fi

step "serve"
# A port nothing answers on yet, so an old server can't stand in for this one.
port=$((20000 + RANDOM % 20000))
while curl -s -o /dev/null "http://127.0.0.1:$port/"; do port=$((port + 1)); done
"$bin" serve "$work/diagrams" --no-open --port "$port" > "$work/serve.log" 2>&1 &
server=$!
# The first start unpacks the runtime, which can take a while on a cold machine.
for _ in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:$port/api/tree" -o "$work/tree.json" 2>/dev/null; then break; fi
  kill -0 "$server" 2>/dev/null || { cat "$work/serve.log"; fail "serve exited"; }
  sleep 1
done
[ -s "$work/tree.json" ] || { cat "$work/serve.log"; fail "serve never answered"; }
grep -q "smoke-test" "$work/tree.json" || fail "the API doesn't list the diagram"
curl -fsS "http://127.0.0.1:$port/" | grep -q "umlx" || fail "the editor page didn't load"
curl -fsS "http://127.0.0.1:$port/assets/js/main.js" > /dev/null || fail "the editor's scripts didn't load"

printf '\nsmoke: umlx %s works\n' "$version"
