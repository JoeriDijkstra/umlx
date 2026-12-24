#!/usr/bin/env bash
# Runs a built umlx binary the way a user would, on the machine it was built for:
#
#   scripts/smoke.sh path/to/umlx VERSION
#
# Checks --version, new, list, schema, and serve (the editor page and the API). Used by
# CI and the release workflow on Linux, macOS and Windows (Git Bash).
set -euo pipefail

bin="${1:?usage: scripts/smoke.sh BINARY VERSION}"
version="${2:?usage: scripts/smoke.sh BINARY VERSION}"
work="$(mktemp -d)"
port=4917
server=""
cleanup() {
  [ -n "$server" ] && kill "$server" 2>/dev/null || true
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

step "schema"
"$bin" schema > "$work/schema.json"
grep -q '"\$schema"' "$work/schema.json" || fail "schema printed nothing useful"

if "$bin" --help 2>&1 | grep -q "umlx export"; then
  step "export"
  "$bin" export "$work/diagrams/nested/smoke-test.uml.json" -o "$work/out.svg"
  grep -q "<svg" "$work/out.svg" || fail "export didn't write an SVG"
fi

step "serve"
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
