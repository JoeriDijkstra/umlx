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
      spawn(&prune_old_runtimes/0)

      case Umlx.CLI.main(Burrito.Util.Args.argv()) do
        :serve -> Process.sleep(:infinity)
        :halt -> System.halt(0)
        {:error, code} -> System.halt(code)
      end
    end

    result
  end

  # The single binary unpacks its runtime once per version, beside the ones before it
  # (`~/.local/share/.burrito/umlx_erts-16.1_1.0.0` and so on, about 60 MB each). The
  # running version removes those of older versions, never a newer one's. Best effort.
  defp prune_old_runtimes do
    current = :code.root_dir() |> to_string() |> Path.expand()
    parent = Path.dirname(current)

    mine = Application.spec(:umlx, :vsn) |> to_string() |> Version.parse!()

    for name <- File.ls!(parent),
        [_, vsn] <- [Regex.run(~r/\Aumlx_erts-[\d.]+_(\d+\.\d+\.\d+(?:-[\w.]+)?)\z/, name)],
        {:ok, v} <- [Version.parse(vsn)],
        Version.compare(v, mine) == :lt,
        path = Path.join(parent, name),
        path != current,
        File.dir?(path),
        do: File.rm_rf(path)
  rescue
    _ -> :ok
  end
end
