defmodule Mix.Tasks.Umlx do
  @shortdoc "Runs the umlx command: mix umlx serve DIR, mix umlx new NAME, ..."
  @moduledoc "Runs `umlx` from the project, with the same arguments as the binary."

  use Mix.Task

  @impl true
  def run(args) do
    Mix.Task.run("app.start")

    case Umlx.CLI.main(args) do
      :serve -> Process.sleep(:infinity)
      :halt -> :ok
      {:error, code} -> exit({:shutdown, code})
    end
  end
end
