# umlx

UML diagrams as plain JSON files, edited in your browser.

`umlx serve` starts a small local web server for a folder. Every `*.uml.json` file in it
(and its subfolders) is a diagram you can open in a smooth canvas editor: pan, zoom,
drag, connect, bend connectors, undo, copy and paste, and export to SVG or PNG. Every
change is written straight back to the file, so diagrams live next to your code and diff
well in git. No accounts, no database.

```
umlx serve docs/diagrams
```

## Install

One self-contained binary: no Erlang or Elixir needed. Builds for macOS and Linux (Intel
and ARM) and Windows.

**Homebrew** (macOS and Linux):

```sh
brew install JoeriDijkstra/tap/umlx
```

**Install script** (macOS and Linux; checks the download against the release's checksums
and puts `umlx` in `~/.local/bin`):

```sh
curl -fsSL https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.sh | sh
```

`UMLX_VERSION=0.1.0` picks a version and `UMLX_INSTALL_DIR=/usr/local/bin` another folder
(pass them to `sh`: `… | UMLX_INSTALL_DIR=~/bin sh`).

**By hand**: download the archive for your system from
[the releases](https://github.com/JoeriDijkstra/umlx/releases) (the `.zip` on Windows) and
put `umlx` on your `PATH`.

The binary unpacks its runtime once, into a cache folder per version
(`umlx maintenance directory` shows it; `umlx maintenance uninstall` removes it).

### Building it yourself

```sh
MIX_ENV=prod BURRITO_TARGET=linux mix release   # → burrito_out/umlx_linux
cp burrito_out/umlx_linux ~/.local/bin/umlx
```

Targets: `linux`, `linux_arm`, `macos`, `macos_arm`, `windows` (see `mix.exs`). Building
needs Zig 0.16.0 and `xz` (`.tool-versions` pins Zig for asdf), and `7z` for Windows.
After rebuilding the *same* version, clear the cache with `umlx maintenance uninstall`,
or bump the version in `mix.exs`.

From a checkout you can also run everything through Mix: `mix umlx serve examples`.

## Commands

```
umlx [serve] [DIR] [--port N] [--no-open]   Edit the diagrams in DIR (default: .)
umlx new                                    Create a diagram with a step-by-step wizard
umlx new NAME [-t TYPE] [-d DIR] [-e] [-f FORMAT]
                                            Create one directly (-e: start from an example)
umlx list [DIR]                             List the diagrams in DIR
umlx schema                                 Print the JSON Schema of the .uml.json files
umlx help | --version
```

`serve` listens on 127.0.0.1 (port 4848, or the next free one) and opens your browser.
The same New diagram wizard is in the editor's sidebar.

## Diagram types

| Type        | Shapes                                                     | Connectors |
|-------------|------------------------------------------------------------|------------|
| `class`     | class, interface, enum, package, note                      | association, directed, generalization, realization, dependency, aggregation, composition |
| `usecase`   | actor, use case, system boundary, note                     | association, include, extend, generalization, dependency |
| `component` | component, provided interface, node, database, package, note | dependency, association, directed, realization |
| `state`     | start, state, choice, fork/join, end, note                 | transition |
| `activity`  | start, action, decision, fork/join, partition, end, flow end, note | transition |
| `sequence`  | participant (box, actor, database), fragment (alt, loop, …), note | synchronous, asynchronous, reply, create |

Every shape from the free-form diagram types can be added to any of them (right-click
or double-click the canvas). Try the files in [`examples/`](examples).

## The editor

Modelled on the canvas in bedrock's data model editor.

- **Move around**: drag the canvas or scroll to pan; Ctrl/⌘+scroll or pinch to zoom at
  the pointer; Space+drag pans from anywhere. `1` centres everything, `2` zooms to the
  selection, `0` is 100%, `M` shows an overview map.
- **Add**: drag a shape from the dock on the left, or double-click / right-click the
  canvas and search.
- **Connect**: hover a shape and drag one of its dots onto another shape. Let go on empty
  canvas to create and connect a new shape in one go. The toolbar picks the kind of new
  connectors.
- **Route**: connectors are orthogonal. Drag a segment to bend it, drag an end to attach
  it to another shape, and right-click → Reset route to straighten it.
- **Sequence diagrams**: drag from one lifeline to another to send a message; drag a
  message up or down to reorder it.
- **Edit text**: double-click a name or compartment (or press Enter). Tab moves to the
  next compartment; Ctrl+Enter finishes a list. The panel on the right edits everything
  about the selection.
- **Select**: click, Shift+click, or Shift+drag an area. Moving a package, system or
  fragment moves what's inside it. Align and distribute from the panel.
- Undo/redo, copy/cut/paste (also between tabs and diagrams), duplicate, nudge with the
  arrow keys, light and dark themes. `?` lists every shortcut.

### Files and folders

- **Ctrl+K** (⌘K on a Mac) jumps to any diagram: type a few letters of its name or path
  (they needn't be next to each other); Shift+Enter opens it in a new tab.
- The sidebar shows the served folder as a tree, empty folders included. Right-click a
  diagram to open it (also in a new tab), rename or move it, duplicate it, copy its path
  or delete it; right-click a folder to make a diagram or a folder in it, or to rename,
  move or delete it (only folders without files in them can be deleted). The folder
  button next to "Diagrams" makes a new folder.

### Files on disk

The editor saves a moment after each change. If a file changes on disk while it's open
(a text editor, `git pull`, another tab), the editor reloads it, or asks which version to
keep when you have unsaved changes of your own. Saves are atomic (write, then rename).

## File format

The `.uml.json` format is described by a JSON Schema:
[`priv/static/schema/v1.json`](priv/static/schema/v1.json), published at
`https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/priv/static/schema/v1.json`.
`umlx schema` prints it, and a running `umlx serve` serves it at `/schema.json`. Every
file links to it with `"$schema"`, so VS Code and other editors check diagrams as you
type and complete their fields.

```json
{
  "$schema": "https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/priv/static/schema/v1.json",
  "version": 1,
  "type": "class",
  "name": "Order model",
  "nodes": [
    {"id": "c1", "kind": "class", "x": 96, "y": 64, "name": "Customer",
     "attributes": ["- id: UUID"], "methods": ["+ placeOrder(): Order"]}
  ],
  "edges": [
    {"id": "e1", "kind": "association", "from": "c1", "to": "c2",
     "label": "places", "fromLabel": "1", "toLabel": "0..*", "points": [[400, 48]]}
  ]
}
```

- Nodes: `id`, `kind`, `x`, `y`, and as the kind needs: `name`, `stereotype`,
  `attributes`, `methods`, `abstract`, `text` (notes, fragment guards), `shape`
  (sequence participants), and `w`/`h` as a minimum size.
- Edges: `id`, `kind`, `from`, `to`, and optionally `label`, `fromLabel`/`toLabel`
  (multiplicities), `points` (bend points) and, for sequence messages, `y`.

Keys are written in a fixed order and files are pretty-printed, so diffs stay small.

## Other file formats

Reading and writing files is done by format adapters, so umlx can learn other formats
(Mermaid, PlantUML, …) without touching the editor:

- `Umlx.Format` is the behaviour. An adapter has an `id`, a `label` and the file
  `extensions` it handles, and converts between file contents and the diagram model
  (`decode/1`, `encode/1`). It can be read-only (`writable?/0`) and can recognise its
  own files when it shares an extension with another format (`detect?/1`).
- `Umlx.Formats` is the router. It picks the format for a file by its extension (the
  longest match first), then by content when that's ambiguous. A crashing adapter only
  breaks its own files.
- `Umlx.Formats.JSON` is the built-in `.uml.json` format.

Register formats in `mix.exs` (`env: [formats: [...]]`; the first one is the default for
new files):

```elixir
defmodule Umlx.Formats.Mermaid do
  @behaviour Umlx.Format
  def id, do: "mermaid"
  def label, do: "Mermaid"
  def extensions, do: [".mmd"]
  def writable?, do: false                  # read-only to start with
  def decode(text), do: {:ok, %{"type" => "class", "nodes" => [...], "edges" => [...]}}
  def encode(_diagram), do: {:error, :read_only}
end
```

The editor opens files of a read-only format with a banner and a "Save a copy as umlx
JSON" button. Files of every format show up in the sidebar, with a badge for formats
other than JSON. Renaming a file to another format's extension converts it, and the New
diagram wizards (`umlx new --format ID`) let you pick among the formats that can be
written.

## Security

There's no authentication: the server binds to 127.0.0.1 and only answers requests
addressed to `localhost` from a local page. Another website open in your browser can't
read or change your files (no DNS rebinding, no cross-site requests). Paths can't leave
the served folder.

## Development

```sh
mix deps.get
mix test
mix umlx serve examples     # the editor's files in priv/static are served as they are: reload to see changes
```

CI (`.github/workflows/ci.yml`) runs the tests, checks formatting, warnings and the
editor's JavaScript, and builds the binaries on every push to `main`.

### Releasing

1. Bump `version` in `mix.exs` and commit.
2. Tag it: `git tag v0.2.0 && git push origin v0.2.0`.

The release workflow builds every binary (`scripts/package.sh`), publishes them with a
`checksums.txt` as a GitHub release, checks the install script against it, and writes
`Formula/umlx.rb` to [JoeriDijkstra/homebrew-tap](https://github.com/JoeriDijkstra/homebrew-tap)
(`scripts/formula.sh`). That last step needs a `HOMEBREW_TAP_TOKEN` secret: a
fine-grained token with *Contents: read and write* on the tap repository only.

The server is Plug + Bandit (`lib/umlx`). The editor is plain ES modules with no build
step (`priv/static/js`): `editor.js` is the canvas, `render.js` draws SVG, `geometry.js`
routes connectors, `model.js` defines the shapes and connectors.
