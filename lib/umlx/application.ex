defmodule Umlx.Application do
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    children = [
      {Registry, keys: :duplicate, name: Umlx.Subscribers}
    ]

    result = Supervisor.start_link(children, strategy: :one_for_one, name: Umlx.Supervisor)

    # As the single binary, the command runs here, while the app starts. Burrito
    # boots the VM with `-s elixir start_cli`, which would afterwards read our
    # arguments as an Elixir script to run (`umlx list` -> "No file named list"):
    # so a command halts when it's done, and `serve` never returns. Under Mix
    # (`mix umlx ...`, tests) the Mix task runs the command instead.
    if Burrito.Util.running_standalone?() do
      case Umlx.CLI.main(Burrito.Util.Args.argv()) do
        :serve -> Process.sleep(:infinity)
        :halt -> System.halt(0)
        {:error, code} -> System.halt(code)
      end
    end

    result
  end
end
