# Changelog

All notable changes to umlx. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and umlx uses
[semantic versioning](https://semver.org): from 1.0.0 on, the `.uml.json` format
([schema v1](priv/static/schema/v1.json)) and the commands only change in a compatible way
within a major version.

## Unreleased

### Added

- `umlx serve --allow-host NAME`: also answer to another host name, to use the editor on
  another device through a private network or tunnel (Tailscale, ngrok).
- The editor works by touch: pinch to zoom, two fingers to pan, hold for the context menu,
  double-tap to edit, and bigger handles and buttons.
- On tablets and in narrow windows, the list of diagrams stays out of the way until you open
  it, and the details panel comes and goes with the selection.

### Fixed

- Icons in small buttons are centred in Safari.
- The canvas's dots stay in place while zooming and panning in Safari.

## 1.1.0

### Added

- `umlx verify [PATH...] [--json]`: checks diagram files against the JSON Schema, and for
  duplicate ids and connectors to shapes that don't exist. It says what is wrong and
  where, and exits with 1, for CI, git hooks and agents that write diagrams.

### Fixed

- The Windows install script stopped with "no checksum for umlx_…_windows_amd64.zip".

## 1.0.0

The first stable release.

### Added

- `umlx export FILE... [-o PATH] [-f svg|png] [--scale N] [--transparent]`: diagrams to
  SVG or PNG without opening the editor, drawn exactly as the editor exports them. It uses
  a Chromium-family browser already on the machine (Chrome, Chromium, Edge or Brave), or
  the one `UMLX_BROWSER` names, and works as it is in GitHub Actions.
- A Windows install script: `irm https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.ps1 | iex`.
- Every release is now run on each platform it is built for (Linux x64 and ARM, macOS
  Apple silicon and Intel, Windows) before it is published.
- Browser tests of the editor, run in Chromium, Firefox and WebKit on every change.
- A grip above every shape, on hover and when selected, to drag it and right-click it.
  Useful for packages and fragments, whose inside belongs to the canvas, and small shapes.
- Double-click edits any shape: inside fragments, packages and boundaries, and on a
  participant's lifeline, too.
- Keyboard: Tab and Shift+Tab move the selection between shapes; the selection is
  announced to screen readers.
- Old versions' unpacked runtimes (about 60 MB each) are removed when a new version starts.

### Changed

- The canvas shows a plain background instead of the dot grid below 50% zoom.
- Release notes come from this changelog.

## 0.1.3

- Double-click works on every shape with text, and on connection dots.
- Notes keep their width and wrap their text, growing downwards; new notes start at
  192 × 64. Enter finishes editing text, Shift+Enter starts a new line.
- Inline editing on the canvas: one attribute or operation line at a time (Enter adds
  the next, with the same visibility), names in place, multiplicities at connector ends;
  in the diagram's font and colours.
- The panel lists attributes, operations, enum values and activities as rows to reorder,
  with visibility, static and abstract toggles, and an "edit as text" mode.
- Double-clicks are found from the pointer presses, so they work with a real mouse.

## 0.1.2

- The release workflow can be re-run for a published tag, to finish what failed after
  publishing.

## 0.1.1

- The Homebrew formula is updated by the release workflow.

## 0.1.0

- The first release: an editor for class, use case, component, state, activity and
  sequence diagrams, kept as one `.uml.json` file each, served from a folder with file
  watching; `umlx serve`, `new`, `list` and `schema`; SVG and PNG export from the editor;
  a JSON Schema; format adapters; Homebrew and `install.sh`.
