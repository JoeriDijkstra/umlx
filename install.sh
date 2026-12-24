#!/bin/sh
# Installs umlx: one self-contained binary, nothing else needed.
#
#   curl -fsSL https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.sh | sh
#
# Settings, as environment variables:
#   UMLX_VERSION=0.1.0       a version (default: the latest release)
#   UMLX_BIN_DIR=DIR         where it goes (default: ~/.local/bin)
#
# On Windows, download umlx_<version>_windows_amd64.zip from the releases page instead.
set -eu

repo="JoeriDijkstra/umlx"
dir="${UMLX_BIN_DIR:-$HOME/.local/bin}"

say() { printf '%s\n' "$*"; }
fail() { printf 'umlx install: %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

if has curl; then
  get() { curl -fsSL --retry 3 "$1" -o "$2"; }
  get_text() { curl -fsSL --retry 3 "$1"; }
elif has wget; then
  get() { wget -q "$1" -O "$2"; }
  get_text() { wget -q "$1" -O -; }
else
  fail "needs curl or wget"
fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  MINGW* | MSYS* | CYGWIN*) fail "on Windows, download the .zip from https://github.com/$repo/releases" ;;
  *) fail "no build for $(uname -s): see https://github.com/$repo for building from source" ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch=amd64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "no build for $(uname -m)" ;;
esac

# An Intel shell on an Apple silicon Mac (Rosetta) still gets the native build.
if [ "$os" = darwin ] && [ "$arch" = amd64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  arch=arm64
fi

version="${UMLX_VERSION:-}"
if [ -z "$version" ]; then
  # The latest release's tag, from where github.com/<repo>/releases/latest redirects.
  if has curl; then
    url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest")"
  else
    url="$(wget -q --spider -S "https://github.com/$repo/releases/latest" 2>&1 | sed -n 's/^ *[Ll]ocation: *//p' | tail -1)"
  fi
  version="${url##*/v}"
  case "$version" in
    [0-9]*) ;;
    *) fail "could not find the latest release (set UMLX_VERSION)" ;;
  esac
fi
version="${version#v}"

file="umlx_${version}_${os}_${arch}.tar.gz"
base="https://github.com/$repo/releases/download/v$version"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM

say "Downloading umlx $version for $os/$arch…"
get "$base/$file" "$tmp/$file" || fail "could not download $base/$file"

# Check it against the release's checksums.
expected="$(get_text "$base/checksums.txt" | awk -v f="$file" '$2 == f { print $1 }')"
[ -n "$expected" ] || fail "no checksum for $file"
if has sha256sum; then
  actual="$(sha256sum "$tmp/$file" | awk '{ print $1 }')"
elif has shasum; then
  actual="$(shasum -a 256 "$tmp/$file" | awk '{ print $1 }')"
else
  fail "needs sha256sum or shasum to check the download"
fi
[ "$actual" = "$expected" ] || fail "checksum mismatch for $file"

tar -xzf "$tmp/$file" -C "$tmp" umlx
mkdir -p "$dir"
# Replace rather than overwrite, so a running umlx isn't disturbed.
mv -f "$tmp/umlx" "$dir/umlx.new"
chmod 755 "$dir/umlx.new"
mv -f "$dir/umlx.new" "$dir/umlx"

# (UMLX_INSTALL_DIR would tell the binary where to unpack its runtime: not here.)
say "Installed $(env -u UMLX_INSTALL_DIR "$dir/umlx" --version) to $dir/umlx"
case ":$PATH:" in
  *":$dir:"*) say "Run: umlx serve [DIR]" ;;
  *)
    say ""
    say "$dir isn't on your PATH yet. Add this to your shell's profile:"
    say "  export PATH=\"$dir:\$PATH\""
    ;;
esac
