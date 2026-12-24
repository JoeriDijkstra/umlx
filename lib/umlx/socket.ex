defmodule Umlx.Socket do
  @moduledoc "The editor's WebSocket: it only listens for changes on disk."

  @behaviour WebSock

  @impl true
  def init(_) do
    {:ok, _} = Umlx.Watcher.subscribe()
    {:ok, %{}}
  end

  @impl true
  def handle_in({"ping", _}, state), do: {:push, {:text, ~s({"event":"pong"})}, state}
  def handle_in(_, state), do: {:ok, state}

  @impl true
  def handle_info({:umlx, :changed, path, version}, state) do
    push(%{event: "changed", path: path, version: version}, state)
  end

  def handle_info({:umlx, :tree}, state), do: push(%{event: "tree"}, state)
  def handle_info(_, state), do: {:ok, state}

  defp push(msg, state), do: {:push, {:text, Jason.encode!(msg)}, state}
end
