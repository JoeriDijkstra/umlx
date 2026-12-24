defmodule Umlx.Diagrams do
  @moduledoc """
  The diagram files of the served directory: one `*.uml.json` file per diagram,
  anywhere below the root. Paths given to this module are relative to the root and
  never leave it.

  A file's version is a hash of its bytes: a save names the version it was based on,
  and is refused when the file has changed on disk since (someone edited it by hand,
  a `git pull`, another tab).
  """

  @ext ".uml.json"
  @types ~w(class usecase component state activity sequence)
  @skip ~w(.git _build deps node_modules .elixir_ls .venv target dist burrito_out)
  @max_depth 12

  def ext, do: @ext
  def types, do: @types

  def root, do: Application.fetch_env!(:umlx, :root)

  @doc "Every diagram below the root: `[%{path, name, type, mtime}]`, sorted by path."
  def list(root \\ root()) do
    root
    |> walk("", 0)
    |> Enum.sort_by(& &1.path)
  end

  defp walk(root, rel, depth) when depth <= @max_depth do
    case File.ls(Path.join(root, rel)) do
      {:ok, names} ->
        Enum.flat_map(names, fn name ->
          path = if rel == "", do: name, else: rel <> "/" <> name
          full = Path.join(root, path)

          cond do
            String.starts_with?(name, ".") or name in @skip -> []
            File.dir?(full) -> walk(root, path, depth + 1)
            String.ends_with?(name, @ext) -> [entry(root, path)]
            true -> []
          end
        end)

      {:error, _} ->
        []
    end
  end

  defp walk(_root, _rel, _depth), do: []

  defp entry(root, path) do
    full = Path.join(root, path)
    stat = File.stat!(full, time: :posix)

    # The type and name are read from the file; a broken one still shows up, so it
    # can be opened (and fixed) or deleted.
    {type, name} =
      with {:ok, bin} <- File.read(full),
           {:ok, %{} = doc} <- Jason.decode(bin) do
        {doc["type"] || "class", doc["name"] || basename(path)}
      else
        _ -> {"broken", basename(path)}
      end

    %{path: path, name: name, type: type, mtime: stat.mtime, size: stat.size}
  end

  defp basename(path), do: path |> Path.basename() |> String.replace_suffix(@ext, "")

  @doc "The relative path, made safe, or :error for one that would leave the root."
  def safe_path(path, root \\ root())

  def safe_path(path, root) when is_binary(path) do
    path = path |> String.trim() |> String.replace("\\", "/") |> String.trim_leading("/")

    with true <- String.ends_with?(path, @ext) and byte_size(path) > byte_size(@ext),
         false <- String.contains?(path, <<0>>),
         {:ok, rel} <- Path.safe_relative(path, root),
         false <- rel |> Path.split() |> Enum.any?(&String.starts_with?(&1, ".")) do
      {:ok, rel}
    else
      _ -> :error
    end
  end

  def safe_path(_, _root), do: :error

  def version(bin),
    do: :crypto.hash(:sha256, bin) |> Base.encode16(case: :lower) |> binary_part(0, 16)

  @doc "Reads a diagram: `{:ok, %{doc, version}}`."
  def read(path, root \\ root()) do
    with {:ok, rel} <- safe_path(path, root),
         {:ok, bin} <- File.read(Path.join(root, rel)) do
      case Jason.decode(bin, objects: :ordered_objects) do
        {:ok, doc} -> {:ok, %{path: rel, doc: doc, version: version(bin)}}
        {:error, _} -> {:error, :invalid_json}
      end
    else
      :error -> {:error, :bad_path}
      {:error, :enoent} -> {:error, :not_found}
      {:error, reason} -> {:error, reason}
    end
  end

  @doc """
  Saves `doc` to `path`. `base` is the version the client edited, or nil to write
  whatever is there. Returns `{:ok, version}` or `{:error, :conflict, current}`.
  """
  def write(path, doc, base, root \\ root()) do
    with {:ok, rel} <- safe_path(path, root),
         :ok <- validate(doc) do
      full = Path.join(root, rel)

      current =
        case File.read(full) do
          {:ok, bin} -> version(bin)
          {:error, _} -> nil
        end

      if base && current && base != current do
        {:error, :conflict, current}
      else
        bin = Jason.encode_to_iodata!(doc, pretty: true) |> IO.iodata_to_binary()
        :ok = atomic_write(full, bin <> "\n")
        {:ok, version(bin <> "\n")}
      end
    else
      :error -> {:error, :bad_path}
      {:error, reason} -> {:error, reason}
    end
  end

  @doc """
  Creates a new diagram, empty or from the example of its type (`template`: "blank"
  or "example"). Fails when the file exists.
  """
  def create(path, type, name, template \\ "blank", root \\ root()) do
    type = if type in @types, do: type, else: "class"

    with {:ok, rel} <- safe_path(path, root) do
      full = Path.join(root, rel)

      if File.exists?(full) do
        {:error, :exists}
      else
        {nodes, edges} = Umlx.Templates.nodes_and_edges(type, template)

        doc =
          Umlx.Templates.object(
            version: 1,
            type: type,
            name: name || basename(rel),
            nodes: nodes,
            edges: edges
          )

        File.mkdir_p!(Path.dirname(full))

        with {:ok, version} <- write(rel, doc, nil, root),
             do: {:ok, %{path: rel, version: version}}
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  def delete(path, root \\ root()) do
    with {:ok, rel} <- safe_path(path, root) do
      case File.rm(Path.join(root, rel)) do
        :ok -> :ok
        {:error, :enoent} -> {:error, :not_found}
        error -> error
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  def rename(from, to, root \\ root()) do
    with {:ok, from} <- safe_path(from, root),
         {:ok, to} <- safe_path(to, root) do
      src = Path.join(root, from)
      dst = Path.join(root, to)

      cond do
        not File.exists?(src) ->
          {:error, :not_found}

        File.exists?(dst) ->
          {:error, :exists}

        true ->
          File.mkdir_p!(Path.dirname(dst))
          with :ok <- File.rename(src, dst), do: {:ok, to}
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  @doc "The folders below the root that hold diagrams, or could: for the wizards."
  def folders(root \\ root()), do: ["" | dirs(root, "", 0)]

  defp dirs(root, rel, depth) when depth < 4 do
    case File.ls(Path.join(root, rel)) do
      {:ok, names} ->
        names
        |> Enum.sort()
        |> Enum.flat_map(fn name ->
          path = if rel == "", do: name, else: rel <> "/" <> name

          if String.starts_with?(name, ".") or name in @skip or
               not File.dir?(Path.join(root, path)),
             do: [],
             else: [path | dirs(root, path, depth + 1)]
        end)

      _ ->
        []
    end
  end

  defp dirs(_, _, _), do: []

  @doc "A file name for a diagram called `name`: `Order flow` -> `order-flow.uml.json`."
  def file_name(name) do
    slug =
      name
      |> String.downcase()
      |> String.replace(~r/[^a-z0-9\/]+/u, "-")
      |> String.replace(~r/-*\/-*/, "/")
      |> String.trim("-")

    if(slug == "", do: "diagram", else: slug) <> @ext
  end

  defp validate(doc) do
    nodes = get(doc, "nodes")
    edges = get(doc, "edges")

    if is_list(nodes) and is_list(edges), do: :ok, else: {:error, :invalid_diagram}
  end

  defp get(%Jason.OrderedObject{} = obj, key), do: obj[key]
  defp get(%{} = map, key), do: Map.get(map, key)
  defp get(_, _), do: nil

  # Written next to the file and renamed over it: a crash never leaves half a file.
  defp atomic_write(full, bin) do
    tmp =
      Path.join(
        Path.dirname(full),
        ".#{Path.basename(full)}.#{System.unique_integer([:positive])}.tmp"
      )

    with :ok <- File.write(tmp, bin),
         :ok <- File.rename(tmp, full) do
      :ok
    else
      error ->
        File.rm(tmp)
        error
    end
  end
end
