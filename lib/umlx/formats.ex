defmodule Umlx.Formats do
  @moduledoc """
  The router from files to formats: which `Umlx.Format` reads and writes a file.

  The formats are the `:formats` of the `:umlx` application, the first being the
  default for new diagrams. A file goes to the format whose extension it ends with,
  the longest ending first (`.uml.json` before `.json`). When several formats share
  that ending, the first whose `detect?/1` accepts the file's contents wins.
  """

  @default [Umlx.Formats.JSON]

  @doc "The configured formats, the default first."
  def all, do: Application.get_env(:umlx, :formats, @default)

  def default, do: hd(all())

  def get(id) when is_binary(id), do: Enum.find(all(), &(&1.id() == id))
  def get(_), do: nil

  def writable?(format) do
    if exports?(format, :writable?, 0), do: format.writable?(), else: true
  end

  @doc "Every ending a diagram file can have."
  def extensions, do: all() |> Enum.flat_map(& &1.extensions()) |> Enum.uniq()

  @doc "The ending of `path` that makes it a diagram file, or nil."
  def extension(path) do
    name = String.downcase(path)

    extensions()
    |> Enum.sort_by(&byte_size/1, :desc)
    |> Enum.find(&(String.ends_with?(name, &1) and byte_size(name) > byte_size(&1)))
  end

  def diagram_file?(path), do: extension(path) != nil

  @doc """
  The format for `path`: `{:ok, format}` or `{:error, :unknown_format}`. With the
  file's `contents`, formats sharing its ending are told apart by `detect?/1`.
  """
  def route(path, contents \\ nil) do
    ext = extension(path)
    candidates = if ext, do: Enum.filter(all(), &(ext in &1.extensions())), else: []

    found =
      case candidates do
        [] -> nil
        [one] -> one
        many when is_binary(contents) -> Enum.find(many, &detects?(&1, contents)) || hd(many)
        [first | _] -> first
      end

    if found, do: {:ok, found}, else: {:error, :unknown_format}
  end

  defp detects?(format, contents) do
    if exports?(format, :detect?, 1), do: format.detect?(contents), else: true
  end

  # Optional callbacks: the module may not be loaded yet.
  defp exports?(mod, fun, arity),
    do: Code.ensure_loaded?(mod) and function_exported?(mod, fun, arity)

  @doc "`path` without its diagram ending: `orders/model.uml.json` -> `orders/model`."
  def strip(path) do
    case extension(path) do
      nil -> path
      ext -> binary_part(path, 0, byte_size(path) - byte_size(ext))
    end
  end

  @doc """
  `format.decode(bin)`, where a crash in the format is an error like any other: one
  broken adapter or file never takes the list of diagrams down with it.
  """
  def decode(format, bin), do: guard(format, fn -> format.decode(bin) end)

  @doc "`format.encode(doc)`, guarded like `decode/2`."
  def encode(format, doc), do: guard(format, fn -> format.encode(doc) end)

  defp guard(format, fun) do
    case fun.() do
      {:ok, _} = ok -> ok
      {:error, _} = error -> error
      _ -> {:error, {:format_failed, format}}
    end
  rescue
    _ -> {:error, {:format_failed, format}}
  end

  @doc "What the API and wizards say about a format."
  def describe(format) do
    %{
      id: format.id(),
      label: format.label(),
      extension: hd(format.extensions()),
      writable: writable?(format)
    }
  end
end
