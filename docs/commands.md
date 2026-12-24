# Commands

| Command | |
|---|---|
| `umlx [serve] [DIR]` | Open the editor for the diagrams in `DIR` (default: the current folder) |
| `umlx new` | Make a diagram, step by step |
| `umlx new NAME [options]` | Make a diagram directly |
| `umlx list [DIR]` | List the diagrams in `DIR` |
| `umlx export FILE... [options]` | Save diagrams as SVG or PNG images |
| `umlx schema` | Print the [JSON Schema](file-format.md) of `.uml.json` files |
| `umlx help` | Show help |
| `umlx --version` | Show the version |

## serve

```sh
umlx serve docs/diagrams
```

Starts the editor's server and opens it in your browser. Every diagram below `DIR` shows
up in the sidebar, in any subfolder. Ctrl+C stops it.

| Option | |
|---|---|
| `-p`, `--port N` | Use port `N`. Without it umlx uses 4848, or the next free port after it |
| `--no-open` | Don't open a browser |

The server only listens on `127.0.0.1` and has no login: see [Security](#security).

## new

Without a name, `umlx new` asks for everything: the type of diagram, its name, the
folder, whether to start blank or from an example, and whether to open it right away.
The **New diagram** button in the editor does the same.

With a name, it makes the file directly:

```sh
umlx new "Order model" -t class -d docs/diagrams -e
```

| Option | |
|---|---|
| `-t`, `--type TYPE` | `class` (default), `usecase`, `component`, `state`, `activity` or `sequence` |
| `-d`, `--dir DIR` | The folder to put it in (default: the current one); made if needed |
| `-e`, `--example` | Start from an example instead of a blank diagram |
| `-f`, `--format ID` | The [file format](formats.md), when more than one can be written |
| `-i`, `--wizard` | Ask for the rest, step by step |

The file name follows from the name: `Order model` becomes `order-model.uml.json`.

## list

```sh
umlx list docs/diagrams
```

Prints each diagram's path, type and name.

## export

```sh
umlx export docs/diagrams/orders.uml.json            # docs/diagrams/orders.svg
umlx export docs/diagrams/*.uml.json -o docs/images   # one SVG each, in docs/images
umlx export orders.uml.json -o orders.png --scale 3   # a PNG, three pixels per point
```

Draws diagrams the way the editor's **Export** does, without opening the editor: for a
README, a wiki, or a CI step that keeps images next to their `.uml.json` files.

| Option | |
|---|---|
| `-o`, `--output PATH` | The image. Default: beside the diagram, named after it. With several diagrams, a folder |
| `-f`, `--format FMT` | `svg` (default) or `png`. An `-o` ending in `.png` or `.svg` decides it too |
| `--scale N` | PNG pixels per point (default 2) |
| `--transparent` | PNG without the white background |

Export draws with a Chromium-family browser that is already installed (Chrome,
Chromium, Edge or Brave), headless, in the background. Set `UMLX_BROWSER` to the path of
another, or of one umlx doesn't find by itself. GitHub's hosted runners have Chrome, so
this works in GitHub Actions as it is:

```yaml
- run: umlx export docs/diagrams/*.uml.json -o docs/images
```

## schema

Prints the JSON Schema of the `.uml.json` format; see [File format](file-format.md).

## Security

`umlx serve` has no authentication, by design:

- It listens on `127.0.0.1` only, so other machines can't reach it.
- It only answers requests addressed to `localhost` and sent from its own pages, so other
  websites open in your browser can't read or change your files (no DNS rebinding, no
  cross-site requests).
- Paths can't leave the served folder, and hidden files and folders are left alone.
