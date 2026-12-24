# umlx

[![CI](https://github.com/JoeriDijkstra/umlx/actions/workflows/ci.yml/badge.svg)](https://github.com/JoeriDijkstra/umlx/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JoeriDijkstra/umlx)](https://github.com/JoeriDijkstra/umlx/releases/latest)

**UML diagrams as plain files, edited in your browser.**

Point `umlx` at a folder and every `*.uml.json` in it opens in a fast canvas editor:
class, use case, component, state, activity and sequence diagrams. Changes are written
straight back to the files, so your diagrams live next to your code and diff well in git.
One binary, no accounts, no database.

![The umlx editor with a class diagram](docs/images/editor.png)

## Install

| How | Command |
|---|---|
| Homebrew (macOS, Linux) | `brew install JoeriDijkstra/tools/umlx` |
| Install script (macOS, Linux) | `curl -fsSL https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.sh \| sh` |
| By hand (also Windows) | Download from [Releases](https://github.com/JoeriDijkstra/umlx/releases/latest) and put `umlx` on your `PATH` |

The install script checks the download against the release's checksums and installs to
`~/.local/bin`; see [Installing](docs/installing.md) for its options and for building from
source.

## Use

```sh
umlx serve docs/diagrams     # open the editor for a folder (default: the current one)
umlx new                     # make a diagram, step by step
umlx list                    # what's here
```

The editor opens in your browser. Drag shapes from the dock, drag the dots on a shape to
connect it, double-click to edit text, `Ctrl/⌘ K` to jump to a diagram, `?` for every
shortcut. Try it on the [`examples/`](examples) folder.

## Documentation

- [Installing](docs/installing.md): every way to install, platforms, building from source
- [Commands](docs/commands.md): `serve`, `new`, `list`, `schema`
- [The editor](docs/editor.md): diagram types, shapes, connectors and shortcuts
- [File format](docs/file-format.md): the `.uml.json` format and its JSON Schema
- [Other formats](docs/formats.md): adding readers and writers (Mermaid, …)
- [Development](docs/development.md): working on umlx, CI and releasing

## License

Public domain ([the Unlicense](LICENSE)): do whatever you like with it.
