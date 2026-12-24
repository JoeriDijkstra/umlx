defmodule Umlx.Server do
  @moduledoc "Starts the watcher and the web server for a directory."

  @tries 20

  @doc "Serves `dir`; tries the next ports when `port` is taken, unless `fixed`."
  def start(dir, port, fixed) do
    Application.put_env(:umlx, :root, dir)

    with {:ok, _} <- Supervisor.start_child(Umlx.Supervisor, {Umlx.Watcher, root: dir}) do
      listen(port, if(fixed, do: 1, else: @tries))
    end
  end

  defp listen(_port, 0), do: {:error, :no_free_port}

  defp listen(port, tries) do
    spec =
      Supervisor.child_spec(
        {Bandit, plug: Umlx.Router, ip: {127, 0, 0, 1}, port: port, startup_log: false},
        id: :web
      )

    case Supervisor.start_child(Umlx.Supervisor, spec) do
      {:ok, _} ->
        {:ok, port}

      {:error, _} when tries > 1 ->
        Supervisor.delete_child(Umlx.Supervisor, :web)
        listen(port + 1, tries - 1)

      {:error, reason} ->
        Supervisor.delete_child(Umlx.Supervisor, :web)
        {:error, reason}
    end
  end
end
