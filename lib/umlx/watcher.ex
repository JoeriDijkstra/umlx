defmodule Umlx.Watcher do
  @moduledoc """
  Polls the served directory for changed diagram files and tells every open editor.
  Polling, rather than inotify and friends, works the same on every platform and
  needs nothing installed; a scan only stats files, and reads the ones that changed.

  Subscribers (the WebSocket handlers) get:

    * `{:umlx, :changed, path, version}` when a file's contents changed
    * `{:umlx, :tree}` when files appeared or went away
  """

  use GenServer

  @registry Umlx.Subscribers
  @interval 800

  def start_link(opts), do: GenServer.start_link(__MODULE__, opts, name: __MODULE__)

  def subscribe, do: Registry.register(@registry, :fs, nil)

  @doc "Scans now: after a save, so other tabs hear of it at once."
  def poke, do: GenServer.cast(__MODULE__, :scan)

  @impl true
  def init(opts) do
    root = Keyword.fetch!(opts, :root)

    {:ok, %{root: root, files: snapshot(root, %{}), folders: Umlx.Diagrams.folders(root)},
     {:continue, :schedule}}
  end

  @impl true
  def handle_continue(:schedule, state) do
    Process.send_after(self(), :tick, @interval)
    {:noreply, state}
  end

  @impl true
  def handle_info(:tick, state) do
    {:noreply, scan(state), {:continue, :schedule}}
  end

  @impl true
  def handle_cast(:scan, state), do: {:noreply, scan(state)}

  defp scan(%{root: root, files: old} = state) do
    new = snapshot(root, old)
    folders = Umlx.Diagrams.folders(root)

    for {path, {_, _, version}} <- new,
        match?({_, _, v} when v != version, old[path]) do
      broadcast({:umlx, :changed, path, version})
    end

    # Folders count too: an empty one shows in the tree.
    if Map.keys(new) != Map.keys(old) or tree_changed?(old, new) or folders != state.folders do
      broadcast({:umlx, :tree})
    end

    %{state | files: new, folders: folders}
  end

  # A renamed diagram (its "name" in the JSON) changes the tree too.
  defp tree_changed?(old, new) do
    Enum.any?(new, fn {path, {_, _, v}} -> match?({_, _, w} when w != v, old[path]) end)
  end

  # path => {mtime, size, version}; a file is only read again when its stat changed.
  defp snapshot(root, old) do
    for %{path: path, mtime: mtime, size: size} <- Umlx.Diagrams.list(root), into: %{} do
      case old[path] do
        {^mtime, ^size, _} = same ->
          {path, same}

        _ ->
          version =
            case File.read(Path.join(root, path)) do
              {:ok, bin} -> Umlx.Diagrams.version(bin)
              _ -> nil
            end

          {path, {mtime, size, version}}
      end
    end
  end

  defp broadcast(message) do
    Registry.dispatch(@registry, :fs, fn entries ->
      for {pid, _} <- entries, do: send(pid, message)
    end)
  end
end
