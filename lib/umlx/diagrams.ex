defmodule Umlx.Diagrams do
  @moduledoc """
  The diagram files of the served directory: one file per diagram, anywhere below the
  root, in any format `Umlx.Formats` knows (`*.uml.json` to begin with). Paths given
  to this module are relative to the root and never leave it.

  This module only deals in files; what is in them is the format's business: each
  read and write goes through the format `Umlx.Formats.route/2` picks for the path.

  A file's version is a hash of its bytes: a save names the version it was based on,
  and is refused when the file has changed on disk since (someone edited it by hand,
  a `git pull`, another tab).
  """

  alias Umlx.Formats

  @types ~w(class usecase component state activity sequence)
  @skip ~w(.git _build deps node_modules .elixir_ls .venv target dist burrito_out)
  @max_depth 12

  def types, do: @types

  def root, do: Application.fetch_env!(:umlx, :root)

  @doc """
  Every diagram below the root, sorted by path:
  `[%{path, name, type, format, writable, mtime, size}]`.
  """
  def list(root \\ root()) do
    root |> paths() |> Enum.map(&entry(root, &1)) |> Enum.reject(&is_nil/1)
  end

  @doc "The path of every diagram file below the root, sorted, readable or not."
  def paths(root \\ root()), do: root |> walk("", 0) |> Enum.sort()

  defp walk(root, rel, depth) when depth <= @max_depth do
    case File.ls(Path.join(root, rel)) do
      {:ok, names} ->
        Enum.flat_map(names, fn name ->
          path = if rel == "", do: name, else: rel <> "/" <> name
          full = Path.join(root, path)

          cond do
            String.starts_with?(name, ".") or name in @skip -> []
            File.dir?(full) -> walk(root, path, depth + 1)
            Formats.diagram_file?(name) -> [path]
            true -> []
          end
        end)

      {:error, _} ->
        []
    end
  end

  defp walk(_root, _rel, _depth), do: []

  # The type and name are read from the file; a broken one still shows up, so it can
  # be opened (and fixed) or deleted.
  defp entry(root, path) do
    full = Path.join(root, path)

    with {:ok, stat} <- File.stat(full, time: :posix),
         {:ok, bin} <- File.read(full),
         {:ok, format} <- Formats.route(path, bin) do
      {type, name} =
        case Formats.decode(format, bin) do
          {:ok, %{} = doc} -> {doc["type"] || "class", doc["name"] || basename(path)}
          _ -> {"broken", basename(path)}
        end

      %{
        path: path,
        name: name,
        type: type,
        format: format.id(),
        writable: Formats.writable?(format),
        mtime: stat.mtime,
        size: stat.size
      }
    else
      _ -> nil
    end
  end

  defp basename(path), do: path |> Path.basename() |> Formats.strip()

  @doc "The relative path, made safe, or :error for one that would leave the root."
  def safe_path(path, root \\ root())

  def safe_path(path, root) when is_binary(path) do
    path = path |> String.trim() |> String.replace("\\", "/") |> String.trim_leading("/")

    with true <- Formats.diagram_file?(path),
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

  @doc "Reads a diagram: `{:ok, %{path, doc, version, format, writable}}`."
  def read(path, root \\ root()) do
    with {:ok, rel} <- safe_path(path, root),
         {:ok, bin} <- File.read(Path.join(root, rel)),
         {:ok, format} <- Formats.route(rel, bin),
         {:ok, %{} = doc} <- Formats.decode(format, bin) do
      {:ok,
       %{
         path: rel,
         doc: doc,
         version: version(bin),
         format: format.id(),
         writable: Formats.writable?(format)
       }}
    else
      :error -> {:error, :bad_path}
      {:error, :enoent} -> {:error, :not_found}
      {:error, reason} -> {:error, reason}
      {:ok, _} -> {:error, :not_a_diagram}
    end
  end

  @doc """
  Saves `doc` to `path`, in the format of its ending. `base` is the version the client
  edited, or nil to write whatever is there. Returns `{:ok, version}` or
  `{:error, :conflict, current}`.
  """
  def write(path, doc, base, root \\ root()) do
    with {:ok, rel} <- safe_path(path, root),
         :ok <- validate(doc),
         full = Path.join(root, rel),
         current = current(full),
         {:ok, format} <- Formats.route(rel, current && current.bin),
         :ok <- check_writable(format) do
      if base && current && base != current.version do
        {:error, :conflict, current.version}
      else
        with {:ok, data} <- Formats.encode(format, doc) do
          bin = IO.iodata_to_binary(data)
          :ok = File.mkdir_p(Path.dirname(full))
          :ok = atomic_write(full, bin)
          {:ok, version(bin)}
        end
      end
    else
      :error -> {:error, :bad_path}
      {:error, reason} -> {:error, reason}
    end
  end

  defp current(full) do
    case File.read(full) do
      {:ok, bin} -> %{bin: bin, version: version(bin)}
      {:error, _} -> nil
    end
  end

  defp check_writable(format),
    do: if(Formats.writable?(format), do: :ok, else: {:error, :read_only})

  @doc """
  Creates a new diagram, empty or from the example of its type (`template`: "blank"
  or "example"). Its format follows from the path's ending. Fails when the file exists.
  """
  def create(path, type, name, template \\ "blank", root \\ root()) do
    type = if type in @types, do: type, else: "class"

    with {:ok, rel} <- safe_path(path, root) do
      full = Path.join(root, rel)

      if File.exists?(full) do
        {:error, :exists}
      else
        {nodes, edges} = Umlx.Templates.nodes_and_edges(type, template)

        doc = %{
          "version" => 1,
          "type" => type,
          "name" => name || basename(rel),
          "nodes" => nodes,
          "edges" => edges
        }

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

  @doc """
  Renames or moves a diagram. `to` without a diagram ending keeps the old one; with
  another format's ending, the diagram is converted to that format.
  """
  def rename(from, to, root \\ root()) do
    to =
      if is_binary(to) and is_binary(from) and not Formats.diagram_file?(to),
        do: to <> (Formats.extension(from) || ""),
        else: to

    with {:ok, from} <- safe_path(from, root),
         {:ok, to} <- safe_path(to, root) do
      src = Path.join(root, from)
      dst = Path.join(root, to)

      cond do
        not File.exists?(src) ->
          {:error, :not_found}

        File.exists?(dst) ->
          {:error, :exists}

        Formats.route(from, File.read!(src)) == Formats.route(to) ->
          File.mkdir_p!(Path.dirname(dst))
          with :ok <- File.rename(src, dst), do: {:ok, to}

        true ->
          convert(from, to, root)
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  defp convert(from, to, root) do
    with {:ok, %{doc: doc}} <- read(from, root),
         :ok <- File.mkdir_p(Path.dirname(Path.join(root, to))),
         {:ok, _version} <- write(to, doc, nil, root),
         :ok <- delete(from, root) do
      {:ok, to}
    end
  end

  @doc "A folder's relative path, made safe (no diagram ending needed), or :error."
  def safe_dir(path, root \\ root())

  def safe_dir(path, root) when is_binary(path) do
    path =
      path |> String.trim() |> String.replace("\\", "/") |> String.trim("/")

    with false <- path == "",
         false <- String.contains?(path, <<0>>),
         {:ok, rel} <- Path.safe_relative(path, root),
         parts = Path.split(rel),
         false <- Enum.any?(parts, &(String.starts_with?(&1, ".") or &1 in @skip)),
         false <- Formats.diagram_file?(rel) do
      {:ok, rel}
    else
      _ -> :error
    end
  end

  def safe_dir(_, _root), do: :error

  @doc "Makes a folder (and the folders above it)."
  def mkdir(path, root \\ root()) do
    with {:ok, rel} <- safe_dir(path, root) do
      full = Path.join(root, rel)

      cond do
        File.exists?(full) -> {:error, :exists}
        true -> with :ok <- File.mkdir_p(full), do: {:ok, rel}
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  @doc "Renames or moves a folder, with everything in it."
  def rename_dir(from, to, root \\ root()) do
    with {:ok, from} <- safe_dir(from, root),
         {:ok, to} <- safe_dir(to, root) do
      src = Path.join(root, from)
      dst = Path.join(root, to)

      cond do
        not File.dir?(src) ->
          {:error, :not_found}

        File.exists?(dst) ->
          {:error, :exists}

        String.starts_with?(to <> "/", from <> "/") ->
          {:error, :bad_path}

        true ->
          with :ok <- File.mkdir_p(Path.dirname(dst)), :ok <- File.rename(src, dst), do: {:ok, to}
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  @doc """
  Deletes a folder, but only one without files in it (folders in it are fine): diagrams
  are deleted one by one, on purpose.
  """
  def rmdir(path, root \\ root()) do
    with {:ok, rel} <- safe_dir(path, root) do
      full = Path.join(root, rel)

      cond do
        not File.dir?(full) -> {:error, :not_found}
        has_files?(full) -> {:error, :not_empty}
        true -> with {:ok, _} <- File.rm_rf(full), do: :ok
      end
    else
      :error -> {:error, :bad_path}
    end
  end

  defp has_files?(dir) do
    case File.ls(dir) do
      {:ok, names} ->
        Enum.any?(names, fn n ->
          full = Path.join(dir, n)
          # A link is a file here: rm_rf would only remove the link, but say no anyway.
          match?({:ok, %{type: :symlink}}, File.lstat(full)) or not File.dir?(full) or
            has_files?(full)
        end)

      _ ->
        true
    end
  end

  @doc "The folders below the root that hold diagrams, or could: for the wizards and the tree."
  def folders(root \\ root()), do: ["" | dirs(root, "", 0)]

  defp dirs(root, rel, depth) when depth < @max_depth do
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

  @doc """
  A file name for a diagram called `name`, in `format` (the default one if not given):
  `Order flow` -> `order-flow.uml.json`.
  """
  def file_name(name, format \\ Formats.default()) do
    slug =
      name
      |> String.downcase()
      |> String.replace(~r/[^a-z0-9\/]+/u, "-")
      |> String.replace(~r/-*\/-*/, "/")
      |> String.trim("-")

    if(slug == "", do: "diagram", else: slug) <> hd(format.extensions())
  end

  defp validate(%{} = doc) do
    if is_list(doc["nodes"]) and is_list(doc["edges"]), do: :ok, else: {:error, :invalid_diagram}
  end

  defp validate(_), do: {:error, :invalid_diagram}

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
