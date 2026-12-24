defmodule Umlx.Format do
  @moduledoc """
  A diagram file format: how a file's text becomes a diagram, and back.

  The editor works with one diagram model, whatever the file it came from:

      %{"version" => 1, "type" => "class", "name" => "Orders",
        "nodes" => [%{"id", "kind", "x", "y", ...}],
        "edges" => [%{"id", "kind", "from", "to", ...}]}

  (string keys; see `Umlx.Templates` and priv/static/js/model.js for the fields of each
  kind). A format turns its files into that model (`decode/1`) and the model into its
  files (`encode/1`). `Umlx.Formats` picks the format for a file by its extension.

  To add one (say Mermaid), implement this behaviour and list the module in the
  `:formats` of the `:umlx` application (mix.exs, or `config :umlx, formats: [...]`).

  A format that can't hold everything the editor makes (Mermaid has no positions)
  can still be read: decode what there is, leave out `x` and `y` and the editor lays
  the nodes out; implement `writable?/0` returning `false` to open its files read-only,
  or encode what it can and drop the rest.
  """

  @type diagram :: %{optional(String.t()) => term()}

  @doc "A short, stable name: `\"json\"`, `\"mermaid\"`. Used in the API and `umlx new --format`."
  @callback id() :: String.t()

  @doc "What people call it: `\"umlx JSON\"`."
  @callback label() :: String.t()

  @doc """
  The file name endings it reads, the first also the one it writes new files with:
  `[\".uml.json\"]`. Include the leading dot; an ending may have more than one dot.
  """
  @callback extensions() :: [String.t(), ...]

  @doc "A file's contents as a diagram."
  @callback decode(binary()) :: {:ok, diagram()} | {:error, term()}

  @doc "A diagram as a file's contents."
  @callback encode(diagram()) :: {:ok, iodata()} | {:error, term()}

  @doc "Whether files of this format can be saved (default `true`)."
  @callback writable?() :: boolean()

  @doc """
  Whether a file's contents are of this format, for when more than one format claims
  the same ending (`.md` holding Mermaid, or not). Default `true`.
  """
  @callback detect?(binary()) :: boolean()

  @optional_callbacks writable?: 0, detect?: 1
end
