#!/usr/bin/env bash
# Prints the Homebrew formula for a release, from its checksums.txt:
#
#   scripts/formula.sh 0.2.0 dist/checksums.txt > ../homebrew-tap/Formula/umlx.rb
#
# The release workflow runs this and pushes the result to JoeriDijkstra/homebrew-tap.
set -euo pipefail

version="${1:?usage: scripts/formula.sh VERSION CHECKSUMS}"
checksums="${2:?usage: scripts/formula.sh VERSION CHECKSUMS}"
repo="${UMLX_REPO:-JoeriDijkstra/umlx}"

sha() {
  local file="umlx_${version}_$1.tar.gz"
  awk -v f="$file" '$2 == f || $2 == "*" f { print $1 }' "$checksums" | grep . ||
    { echo "no checksum for $file in $checksums" >&2; exit 1; }
}

url() { echo "https://github.com/$repo/releases/download/v$version/umlx_${version}_$1.tar.gz"; }

cat <<EOF
# typed: false
# frozen_string_literal: true

# Written by the release workflow of https://github.com/$repo: don't edit by hand.
class Umlx < Formula
  desc "UML diagrams as JSON files, edited in a canvas editor in your browser"
  homepage "https://github.com/$repo"
  version "$version"
  license "Unlicense"

  on_macos do
    if Hardware::CPU.arm?
      url "$(url darwin_arm64)"
      sha256 "$(sha darwin_arm64)"
    else
      url "$(url darwin_amd64)"
      sha256 "$(sha darwin_amd64)"
    end
  end

  on_linux do
    if Hardware::CPU.arm? && Hardware::CPU.is_64_bit?
      url "$(url linux_arm64)"
      sha256 "$(sha linux_arm64)"
    elsif Hardware::CPU.intel? && Hardware::CPU.is_64_bit?
      url "$(url linux_amd64)"
      sha256 "$(sha linux_amd64)"
    end
  end

  def install
    bin.install "umlx"
  end

  def caveats
    <<~TEXT
      Serve a folder of diagrams and open the editor:
        umlx serve [DIR]
      umlx unpacks its runtime on first run (into ~/.local/share/.burrito or
      ~/Library/Application Support/.burrito); \`umlx maintenance uninstall\`
      removes that again.
    TEXT
  end

  test do
    assert_match "umlx #{version}", shell_output("#{bin}/umlx --version")
    system bin/"umlx", "new", "Test", "-t", "class", "-d", testpath
    assert_path_exists testpath/"test.uml.json"
  end
end
EOF
