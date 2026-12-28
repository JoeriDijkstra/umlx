# Commands

| Command | |
|---|---|
| `umlx [serve] [DIR]` | Open the editor for the diagrams in `DIR` (default: the current folder) |
| `umlx new` | Make a diagram, step by step |
| `umlx new NAME [options]` | Make a diagram directly |
| `umlx list [DIR]` | List the diagrams in `DIR` |
| `umlx export FILE... [options]` | Save diagrams as SVG or PNG images |
| `umlx verify [PATH...]` | Check diagram files |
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
| `--allow-host NAME` | Also answer to this host name: see [From another device](#from-another-device). Repeat it for more names |

The server only listens on `127.0.0.1` and has no login: see [Security](#security).

### From another device

To use the editor on a tablet or another computer, let a private network or a tunnel pass
its traffic to umlx, and tell umlx the name it is reached by.

With [Tailscale](https://tailscale.com) on both devices, only your own network can reach it:

```sh
tailscale serve --bg 4848
umlx serve docs/diagrams --port 4848 --allow-host my-pc.my-tailnet.ts.net
```

Then open `https://my-pc.my-tailnet.ts.net` on the other device. Give the port, so umlx
doesn't pick another when 4848 is taken.

A public tunnel such as ngrok works the same way, with its host name. **Put a login in
front of it** (ngrok has its own): umlx has none, so anyone who finds the address could
read, change and delete your diagrams.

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

## verify

```sh
umlx verify                              # every diagram below the current folder
umlx verify docs/diagrams orders.uml.json # a folder and a file
umlx verify --json                       # the result as JSON
```

Checks that files are valid diagrams: the JSON itself, the [JSON Schema](file-format.md),
that ids are unique, that connectors join shapes that exist, and that the messages of a
sequence diagram run between participants. It only reads files, and needs no browser.

```
docs/orders.uml.json
  nodes[1].kind (c2): "clas" is not allowed here (did you mean "class"?); use one of: class, interface, …
  edges[0].to (e1): no node has the id "c9"

Checked 4 diagrams: 2 problems in 1 file.
```

It exits with 0 when everything is valid and 1 when something isn't (or a file isn't
there), so it works as a CI step or a git hook. A folder without diagrams is fine.

With `--json` it prints one object, for scripts and agents:

```json
{
  "ok": false,
  "files": [
    {
      "path": "docs/orders.uml.json",
      "ok": false,
      "problems": [
        {"code": "unknown_node", "path": "edges[0].to", "id": "e1", "message": "no node has the id \"c9\""}
      ]
    }
  ]
}
```

`path` is the place in the diagram (empty for the whole file) and `id` the shape or
connector it is in, or `null`. An `invalid_json` problem also has a `line` and `column`.

| Code | |
|---|---|
| `unreadable` | The file isn't there or can't be read |
| `unknown_format` | The file name doesn't have a diagram's ending |
| `invalid_json` | A JSON syntax error |
| `missing_key`, `unknown_key` | A required key is missing, or a key isn't part of the format |
| `wrong_type`, `bad_value` | A value of the wrong type, or one that isn't allowed |
| `duplicate_id` | Two shapes or connectors with the same id |
| `unknown_node` | A connector's `from` or `to` isn't the id of a node |
| `not_a_participant` | A message to or from a note or fragment |

An agent that writes diagrams can read `umlx schema` first, and run `umlx verify --json`
on the file after each change until `ok` is `true`.

## schema

Prints the JSON Schema of the `.uml.json` format; see [File format](file-format.md).

## Security

`umlx serve` has no authentication, by design:

- It listens on `127.0.0.1` only, so other machines can't reach it.
- `--allow-host` makes it answer to another name too. It still listens on `127.0.0.1`
  only, so something on your machine has to pass the traffic on, and whoever can reach
  that can change your files.
- It only answers requests addressed to `localhost` (or an `--allow-host` name) and sent
  from its own pages, so other websites open in your browser can't read or change your
  files (no DNS rebinding, no cross-site requests).
- Paths can't leave the served folder, and hidden files and folders are left alone.
