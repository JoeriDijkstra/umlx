defmodule Umlx.Formats.JSON do
  @moduledoc """
  umlx's own format: the diagram model as pretty-printed JSON (`*.uml.json`). It holds
  everything the editor makes.

  Keys are written in a fixed order (the important ones first, the rest sorted), so
  a file diffs well in git whoever wrote it. Each file starts with a `"$schema"` link
  to `priv/static/schema/v1.json` (`schema_url/0`), so editors such as VS Code check
  it as you type.
  """

  @behaviour Umlx.Format

  @schema_url "https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/priv/static/schema/v1.json"

  @doc "Where the JSON Schema of this format is published."
  def schema_url, do: @schema_url

  @impl true
  def id, do: "json"

  @impl true
  def label, do: "umlx JSON"

  @impl true
  def extensions, do: [".uml.json"]

  @impl true
  def decode(bin) do
    case Jason.decode(bin) do
      # The link to the schema is the file's business, not the diagram's.
      {:ok, %{} = doc} -> {:ok, Map.delete(doc, "$schema")}
      {:ok, _} -> {:error, :not_a_diagram}
      {:error, _} -> {:error, :invalid_json}
    end
  end

  @impl true
  def encode(doc) do
    doc = Map.put(doc, "$schema", @schema_url)
    {:ok, [Jason.encode_to_iodata!(ordered(doc, :doc), pretty: true), "\n"]}
  end

  @order %{
    doc: ~w($schema version type name nodes edges),
    node: ~w(id kind x y w h name stereotype abstract shape attributes methods text),
    edge: ~w(id kind from to label fromLabel toLabel y points)
  }

  defp ordered(%{} = map, level) do
    first = @order[level]
    rest = map |> Map.keys() |> Enum.reject(&(&1 in first)) |> Enum.sort()

    values =
      for key <- first ++ rest, Map.has_key?(map, key) do
        {key, child(key, Map.fetch!(map, key), level)}
      end

    Jason.OrderedObject.new(values)
  end

  defp child("nodes", list, :doc) when is_list(list), do: Enum.map(list, &maybe(&1, :node))
  defp child("edges", list, :doc) when is_list(list), do: Enum.map(list, &maybe(&1, :edge))
  defp child(_key, value, _level), do: value

  defp maybe(%{} = map, level), do: ordered(map, level)
  defp maybe(other, _level), do: other
end
