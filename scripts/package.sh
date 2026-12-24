#!/usr/bin/env bash
# Builds the umlx binaries with Burrito and packs them for a release:
#
#   dist/umlx_<version>_<os>_<arch>.tar.gz   (macOS and Linux: one `umlx` inside)
#   dist/umlx_<version>_windows_amd64.zip    (one `umlx.exe` inside)
#   dist/checksums.txt                       (sha256 of each, `sha256sum -c` format)
#
# Usage: scripts/package.sh VERSION   (needs Zig, xz and 7z: see the README)
set -euo pipefail

version="${1:?usage: scripts/package.sh VERSION}"
cd "$(dirname "$0")/.."

MIX_ENV=prod mix release umlx --overwrite

rm -rf dist
mkdir -p dist
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

# Burrito's target name, and the name the release uses (as GoReleaser does).
for pair in linux:linux_amd64 linux_arm:linux_arm64 macos:darwin_amd64 macos_arm:darwin_arm64 windows:windows_amd64; do
  target="${pair%%:*}"
  name="umlx_${version}_${pair#*:}"
  rm -f "$stage"/umlx "$stage"/umlx.exe

  if [ "$target" = windows ]; then
    cp "burrito_out/umlx_windows.exe" "$stage/umlx.exe"
    (cd "$stage" && 7z a -tzip -bso0 -bsp0 "$OLDPWD/dist/$name.zip" umlx.exe)
  else
    cp "burrito_out/umlx_$target" "$stage/umlx"
    chmod 755 "$stage/umlx"
    tar -czf "dist/$name.tar.gz" -C "$stage" umlx
  fi
done

(cd dist && sha256sum umlx_* > checksums.txt)
cat dist/checksums.txt
