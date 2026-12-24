defmodule Umlx do
  @moduledoc """
  UML diagrams as files, edited in the browser. See the README, `Umlx.CLI` for the
  command, `Umlx.Diagrams` for the files and `Umlx.Format` for file formats.
  """

  @doc "The JSON Schema of umlx's diagram files (published with the repository)."
  def schema_path, do: Path.join(:code.priv_dir(:umlx), "static/schema/v1.json")
end
