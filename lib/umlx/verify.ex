defmodule Umlx.Verify do
  @moduledoc """
  Checks diagram files, for `umlx verify`: that a file can be read, that it follows the
  JSON Schema (`Umlx.schema_path/0`, the one source of what a diagram may hold), and what
  a schema can't say: ids are unique, connectors join shapes that exist, and messages
  run between participants.

  Every problem is a map, which `umlx verify --json` prints as it is:

      %{code: "unknown_node", path: "edges[0].to", id: "e1", message: "..."}

  `path` is the place in the diagram ("" for the whole file) and `id` that of the shape or
  connector it is in, or nil. A JSON syntax error has a `line` and `column` too.
  """

  alias ExJsonSchema.Validator.Error
  alias Umlx.Formats

  @doc "The problems in the file at `path`, in the order of the file; `[]` for a valid one."
  def file(path) do
    with {:ok, bin} <- File.read(path),
         {:ok, format} <- Formats.route(path, bin),
         {:ok, doc} <- decode(format, bin) do
      doc(doc)
    else
      {:error, :unknown_format} ->
        endings = Enum.join(Formats.extensions(), ", ")
        [problem("unknown_format", "not a diagram file: its name must end in #{endings}")]

      {:error, %Jason.DecodeError{} = error} ->
        [syntax_error(error)]

      {:error, reason} when is_atom(reason) ->
        [problem("unreadable", "can't read the file: #{:file.format_error(reason)}")]

      {:error, reason} ->
        [problem("unreadable", "can't read the diagram: #{inspect(reason)}")]
    end
  end

  # umlx's own files are checked exactly as they are. Another format's adapter may leave
  # out what the editor fills in: the version, and the places of shapes.
  defp decode(Formats.JSON, bin), do: Jason.decode(bin)

  defp decode(format, bin) do
    case Formats.decode(format, bin) do
      {:ok, %{} = doc} ->
        place = fn
          %{} = node -> Map.merge(%{"x" => 0, "y" => 0}, node)
          other -> other
        end

        doc = Map.put_new(doc, "version", 1)
        nodes = doc["nodes"]
        {:ok, if(is_list(nodes), do: %{doc | "nodes" => Enum.map(nodes, place)}, else: doc)}

      {:ok, _} ->
        {:error, {:not_a_diagram, format.id()}}

      # Wrapped: a bare atom would read as a file error.
      {:error, reason} ->
        {:error, {format.id(), reason}}
    end
  end

  @doc "The problems in a decoded diagram."
  def doc(doc) do
    schema = Umlx.schema_path() |> File.read!() |> Jason.decode!()

    (schema_problems(doc, schema) ++ id_problems(doc) ++ edge_problems(doc))
    |> Enum.sort_by(fn {keys, _} -> order(keys) end)
    |> Enum.map(fn {keys, problem} ->
      %{problem | path: path(keys), id: id_at(doc, keys)}
    end)
  end

  defp problem(code, message), do: %{code: code, path: "", id: nil, message: message}

  # --- The JSON Schema ---------------------------------------------------------------

  defp schema_problems(doc, schema) do
    case ExJsonSchema.Validator.validate(ExJsonSchema.Schema.resolve(schema), doc,
           error_formatter: false
         ) do
      :ok ->
        []

      {:error, errors} ->
        # Which kinds are allowed depends on the type: without a valid one, all that the
        # schema says about kinds is a guess.
        typed? = is_map(doc) and doc["type"] in schema["properties"]["type"]["enum"]

        errors
        |> Enum.flat_map(&flatten(&1, typed?))
        |> Enum.flat_map(&explain(&1, doc, schema))
        |> Enum.uniq()
    end
  end

  # The rules per type sit in an allOf with an if/then/else: their errors, unwrapped.
  defp flatten(%Error{error: %Error.AllOf{invalid: invalid}}, typed?),
    do: Enum.flat_map(invalid, fn i -> Enum.flat_map(i.errors, &flatten(&1, typed?)) end)

  defp flatten(%Error{error: %Error.IfThenElse{errors: errors}}, typed?),
    do: if(typed?, do: Enum.flat_map(errors, &flatten(&1, typed?)), else: [])

  defp flatten(error, _typed?), do: [error]

  defp explain(%Error{error: error, path: pointer}, doc, schema) do
    keys = keys(pointer)
    value = value_at(doc, keys)

    case error do
      %Error.Required{missing: missing} ->
        for key <- missing, do: {keys, problem("missing_key", "#{inspect(key)} is missing")}

      %Error.AdditionalProperties{} ->
        key = List.last(keys)
        hint = suggest(key, known_keys(keys, schema))
        [{keys, problem("unknown_key", "#{inspect(key)} is not a key umlx knows#{hint}")}]

      %Error.Type{expected: expected, actual: actual} ->
        text =
          "must be #{expected |> List.wrap() |> Enum.map_join(" or ", &a/1)}, not #{a(actual)}"

        [{keys, problem("wrong_type", text)}]

      %Error.Enum{} ->
        allowed = allowed(keys, doc, schema)
        text = "#{show(value)} is not allowed here#{suggest(value, allowed)}"
        [{keys, problem("bad_value", text <> "; use one of: " <> Enum.join(allowed, ", "))}]

      %Error.Const{expected: expected} ->
        [{keys, problem("bad_value", "must be #{show(expected)}, not #{show(value)}")}]

      %Error.MinLength{} ->
        [{keys, problem("bad_value", "must not be empty")}]

      %Error.Minimum{expected: min} ->
        [{keys, problem("bad_value", "must be at least #{min}, not #{show(value)}")}]

      %module{} when module in [Error.MinItems, Error.MaxItems] ->
        # Only bend points have a fixed length.
        [{keys, problem("bad_value", "must be two numbers, [x, y], not #{show(value)}")}]

      other ->
        [{keys, problem("bad_value", to_string(other))}]
    end
  end

  defp known_keys(["nodes", _ | _], schema), do: properties(schema["definitions"]["node"])
  defp known_keys(["edges", _ | _], schema), do: properties(schema["definitions"]["edge"])
  defp known_keys(_, schema), do: properties(schema)

  defp properties(schema), do: Map.keys(schema["properties"])

  defp allowed(["type"], _doc, schema), do: schema["properties"]["type"]["enum"]

  defp allowed([list, _, "kind"], doc, %{"definitions" => defs}) do
    case {list, doc["type"]} do
      {"nodes", "sequence"} -> defs["sequenceNodeKind"]["enum"]
      {"nodes", _} -> defs["freeNodeKind"]["enum"]
      {"edges", "sequence"} -> defs["message"]["properties"]["kind"]["enum"]
      {"edges", _} -> defs["connectorKind"]["enum"]
    end
  end

  defp allowed(["nodes", _, key], _doc, schema),
    do: schema["definitions"]["node"]["properties"][key]["enum"] || []

  defp allowed(_, _, _), do: []

  # --- What a schema can't say -------------------------------------------------------

  defp id_problems(doc) do
    items = for list <- ["nodes", "edges"], {item, i} <- items(doc, list), do: {[list, i], item}

    {problems, _seen} =
      Enum.reduce(items, {[], %{}}, fn {keys, item}, {problems, seen} ->
        id = item["id"]

        cond do
          not name?(id) ->
            {problems, seen}

          first = seen[id] ->
            text = "#{show(id)} is already the id of #{path(first)}; ids must be unique"
            {[{keys ++ ["id"], problem("duplicate_id", text)} | problems], seen}

          true ->
            {problems, Map.put(seen, id, keys)}
        end
      end)

    problems
  end

  defp edge_problems(doc) do
    kinds = for {node, _} <- items(doc, "nodes"), into: %{}, do: {node["id"], node["kind"]}
    ids = kinds |> Map.keys() |> Enum.filter(&name?/1)

    for {edge, i} <- items(doc, "edges"),
        key <- ["from", "to"],
        id = edge[key],
        name?(id),
        problem = end_problem(id, kinds, ids, doc["type"]),
        do: {["edges", i, key], problem}
  end

  defp end_problem(id, kinds, ids, type) do
    case kinds do
      %{^id => kind} when type == "sequence" and kind in ["note", "fragment"] ->
        problem(
          "not_a_participant",
          "#{show(id)} is a #{kind}; messages run between participants (kind lifeline)"
        )

      %{^id => _} ->
        nil

      _ ->
        problem("unknown_node", "no node has the id #{show(id)}#{suggest(id, ids)}")
    end
  end

  defp items(%{} = doc, list) do
    case doc[list] do
      items when is_list(items) ->
        for {%{} = item, i} <- Enum.with_index(items), do: {item, i}

      _ ->
        []
    end
  end

  defp items(_, _), do: []

  defp name?(id), do: is_binary(id) and id != ""

  # --- Places ------------------------------------------------------------------------

  # "#/nodes/0/name" -> ["nodes", 0, "name"]. A key may itself hold a slash; only
  # numbers after a list's key are indexes.
  defp keys("#"), do: []

  defp keys("#/" <> pointer) do
    case Regex.run(~r/\A(nodes|edges)\/(\d+)(?:\/(.*))?\z/s, pointer) do
      [_, list, i] -> [list, String.to_integer(i)]
      [_, list, i, rest] -> [list, String.to_integer(i) | rest(rest)]
      nil -> [pointer]
    end
  end

  defp rest(rest) do
    case Regex.run(~r/\A(attributes|methods|points)((?:\/\d+)+)\z/, rest) do
      [_, key, indexes] ->
        [key | indexes |> String.split("/", trim: true) |> Enum.map(&String.to_integer/1)]

      nil ->
        [rest]
    end
  end

  defp path(keys) do
    Enum.reduce(keys, "", fn
      i, path when is_integer(i) -> "#{path}[#{i}]"
      key, "" -> key
      key, path -> "#{path}.#{key}"
    end)
  end

  # By place in the file: the diagram itself, its nodes, its edges.
  defp order(["nodes" | rest]), do: {1, rest}
  defp order(["edges" | rest]), do: {2, rest}
  defp order(keys), do: {0, keys}

  defp value_at(value, []), do: value
  defp value_at(%{} = map, [key | rest]), do: value_at(map[key], rest)

  defp value_at(list, [i | rest]) when is_list(list) and is_integer(i),
    do: value_at(Enum.at(list, i), rest)

  defp value_at(_, _), do: nil

  defp id_at(doc, [list, i | _]) when is_integer(i) do
    case value_at(doc, [list, i, "id"]) do
      id when is_binary(id) and id != "" -> id
      _ -> nil
    end
  end

  defp id_at(_doc, _keys), do: nil

  # --- Words -------------------------------------------------------------------------

  defp syntax_error(%Jason.DecodeError{position: position, data: data}) do
    before = binary_part(data, 0, position)
    lines = :binary.split(before, "\n", [:global])
    line = length(lines)
    column = String.length(List.last(lines)) + 1

    what =
      case binary_part(data, position, byte_size(data) - position) do
        "" when position == 0 -> "the file is empty"
        "" -> "the file ends too early"
        rest -> "unexpected #{rest |> String.first() |> inspect()}"
      end

    "invalid_json"
    |> problem("not valid JSON at line #{line}, column #{column}: #{what}")
    |> Map.merge(%{line: line, column: column})
  end

  defp a(type) when type in ["array", "object", "integer"], do: "an #{type}"
  defp a("null"), do: "null"
  defp a(type), do: "a #{type}"

  defp show(value) do
    text = Jason.encode!(value)
    if String.length(text) > 60, do: String.slice(text, 0, 57) <> "...", else: text
  end

  defp suggest(value, options) when is_binary(value) do
    best = Enum.max_by(options, &String.jaro_distance(value, &1), fn -> nil end)

    if best && String.jaro_distance(value, best) > 0.8,
      do: " (did you mean #{show(best)}?)",
      else: ""
  end

  defp suggest(_, _), do: ""
end
