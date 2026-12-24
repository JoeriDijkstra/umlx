# Other formats

umlx reads and writes files through format adapters, so it can learn formats other than
its own (Mermaid, PlantUML, …) without changes to the editor.

| Module | |
|---|---|
| `Umlx.Format` | The behaviour an adapter implements |
| `Umlx.Formats` | The router: picks the adapter for each file |
| `Umlx.Formats.JSON` | The built-in `.uml.json` format |

## Writing an adapter

An adapter converts between a file's contents and the diagram model: a map with the
same keys as a [`.uml.json` file](file-format.md). Nodes may leave out `x` and `y`: the
editor lays them out.

```elixir
defmodule Umlx.Formats.Mermaid do
  @behaviour Umlx.Format

  def id, do: "mermaid"
  def label, do: "Mermaid"
  def extensions, do: [".mmd"]
  def writable?, do: false

  def decode(text), do: {:ok, %{"type" => "class", "nodes" => [...], "edges" => [...]}}
  def encode(_diagram), do: {:error, :read_only}
end
```

| Callback | |
|---|---|
| `id/0` | A short name, used by `umlx new --format` |
| `label/0` | The name people see |
| `extensions/0` | The file endings it handles; the first is used for new files |
| `decode/1` | File contents → `{:ok, diagram}` or `{:error, reason}` |
| `encode/1` | Diagram → `{:ok, iodata}` or `{:error, reason}` |
| `writable?/0` | Optional, default `true`. `false` makes the format read-only |
| `detect?/1` | Optional. Whether some contents are this format's, when it shares an ending with another |

Then list it in `mix.exs`; the first format is the default for new files:

```elixir
def application do
  [env: [formats: [Umlx.Formats.JSON, Umlx.Formats.Mermaid]], ...]
end
```

## How files are routed

1. By the longest matching ending: `.uml.json` beats `.json`.
2. When several formats share that ending, by `detect?/1` on the contents.

An adapter that raises or returns something unexpected only breaks its own files: they
show up as broken in the sidebar.

## In the editor

- Files of every format show up in the sidebar; other formats than umlx JSON get a badge.
- A read-only file opens with a banner and a **Save a copy as umlx JSON** button.
- Renaming a file to another format's ending converts it.
- The New diagram wizards offer every format that can be written.
