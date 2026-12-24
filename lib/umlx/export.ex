defmodule Umlx.Export do
  @moduledoc """
  Renders diagrams to SVG or PNG without the editor open, for READMEs and CI.

  The drawing is the editor's own (`priv/static/js/export.js`), so an exported file looks
  exactly like an export from the editor. It runs in a headless Chromium-family browser
  that is already on the machine (Chrome, Chromium, Edge or Brave; `UMLX_BROWSER` names
  another): umlx serves a page with the diagram on a free local port, the browser draws
  it there and posts the result back, and umlx closes the browser.
  """

  @timeout 60_000

  @doc """
  Renders the diagram at `file` to `out`. Options: `format` ("svg" or "png"), `scale`
  (PNG pixels per point, default 2), `transparent` (PNG without the white background).
  """
  def run(file, out, opts \\ []) do
    format = opts[:format] || "svg"

    with {:ok, browser} <- browser(),
         {:ok, port} <- serve(),
         {:ok, bin} <- render(browser, port, file, format, opts) do
      File.mkdir_p!(Path.dirname(out))
      File.write!(out, bin)
      :ok
    end
  end

  # One server for every export of a command; the page reads the file through
  # Diagrams, so its root follows the file (see render/5).
  defp serve do
    case Process.get(:umlx_export_port) do
      nil ->
        spec =
          Supervisor.child_spec(
            {Bandit, plug: Umlx.Router, ip: {127, 0, 0, 1}, port: 0, startup_log: false},
            id: :export_web
          )

        with {:ok, pid} <- Supervisor.start_child(Umlx.Supervisor, spec),
             {:ok, {_ip, port}} <- ThousandIsland.listener_info(pid) do
          Process.put(:umlx_export_port, port)
          {:ok, port}
        end

      port ->
        {:ok, port}
    end
  end

  defp render(browser, port, file, format, opts) do
    file = Path.expand(file)
    Application.put_env(:umlx, :root, Path.dirname(file))
    # Only has to be unique here (the server answers local requests only).
    token = "#{System.unique_integer([:positive])}-#{:rand.uniform(1_000_000_000)}"
    {:ok, _} = Registry.register(Umlx.Subscribers, {:export, token}, nil)

    query =
      URI.encode_query(%{
        "path" => Path.basename(file),
        "format" => format,
        "scale" => opts[:scale] || 2,
        "transparent" => if(opts[:transparent], do: "1", else: "0"),
        "token" => token
      })

    url = "http://127.0.0.1:#{port}/render?#{query}"
    profile = Path.join(System.tmp_dir!(), "umlx-browser-#{token}")

    args =
      [
        "--headless",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-background-networking",
        "--disable-sync",
        "--disable-component-update",
        "--password-store=basic",
        "--use-mock-keychain",
        "--hide-scrollbars",
        "--user-data-dir=#{profile}",
        url
      ] ++ if(root?(), do: ["--no-sandbox"], else: [])

    # The browser's own output (it is chatty) is read and dropped.
    port_ref =
      Port.open({:spawn_executable, browser}, [
        :binary,
        :exit_status,
        :stderr_to_stdout,
        args: args
      ])

    os_pid = Port.info(port_ref, :os_pid) |> elem(1)

    result = wait(token, port_ref, browser, file)

    stop(port_ref, os_pid)
    Registry.unregister(Umlx.Subscribers, {:export, token})
    File.rm_rf(profile)
    result
  end

  # The page's result, posted to the router (deliver/2), or the browser giving up.
  defp wait(token, port_ref, browser, file) do
    receive do
      {:export_result, ^token, %{"out" => out}} ->
        case Base.decode64(out) do
          {:ok, bin} -> {:ok, bin}
          :error -> {:error, "the browser returned something unreadable for #{file}"}
        end

      {:export_result, ^token, %{"error" => error}} ->
        {:error, "#{file}: #{error}"}

      {^port_ref, {:data, _}} ->
        wait(token, port_ref, browser, file)

      {^port_ref, {:exit_status, code}} ->
        {:error, "the browser (#{browser}) stopped (exit code #{code}) before drawing #{file}"}
    after
      @timeout -> {:error, "the browser (#{browser}) took longer than #{div(@timeout, 1000)}s"}
    end
  end

  defp stop(port_ref, os_pid) do
    if Port.info(port_ref), do: Port.close(port_ref)

    case :os.type() do
      {:win32, _} ->
        System.cmd("taskkill", ["/PID", "#{os_pid}", "/T", "/F"], stderr_to_stdout: true)

      _ ->
        System.cmd("kill", ["#{os_pid}"], stderr_to_stdout: true)
    end

    # Its messages, if any came after.
    receive do
      {^port_ref, _} -> :ok
    after
      0 -> :ok
    end
  rescue
    _ -> :ok
  end

  @doc "Hands a page's result to the export waiting for `token` (from the router)."
  def deliver(token, result) do
    Registry.dispatch(Umlx.Subscribers, {:export, token}, fn entries ->
      for {pid, _} <- entries, do: send(pid, {:export_result, token, result})
    end)
  end

  defp root? do
    match?({:unix, _}, :os.type()) and System.get_env("USER") == "root"
  end

  @doc "The browser to draw with: `UMLX_BROWSER`, or the first Chromium-family one found."
  def browser do
    case System.get_env("UMLX_BROWSER") do
      path when is_binary(path) and path != "" ->
        if File.exists?(path) or System.find_executable(path),
          do: {:ok, System.find_executable(path) || path},
          else: {:error, "UMLX_BROWSER is set to #{path}, which doesn't exist"}

      _ ->
        found =
          Enum.find_value(candidates(), fn c ->
            if Path.type(c) == :absolute,
              do: File.exists?(c) && c,
              else: System.find_executable(c)
          end)

        if found,
          do: {:ok, found},
          else:
            {:error,
             "export needs Chrome, Chromium, Edge or Brave to draw with, and found none. " <>
               "Install one, or set UMLX_BROWSER to the path of one."}
    end
  end

  defp candidates do
    case :os.type() do
      {:unix, :darwin} ->
        for app <- [
              "Google Chrome",
              "Chromium",
              "Microsoft Edge",
              "Brave Browser",
              "Google Chrome Canary"
            ],
            do: "/Applications/#{app}.app/Contents/MacOS/#{app}"

      {:win32, _} ->
        dirs =
          [
            System.get_env("ProgramFiles"),
            System.get_env("ProgramFiles(x86)"),
            System.get_env("LOCALAPPDATA")
          ]
          |> Enum.reject(&is_nil/1)

        for dir <- dirs,
            exe <- [
              "Google/Chrome/Application/chrome.exe",
              "Microsoft/Edge/Application/msedge.exe",
              "Chromium/Application/chrome.exe",
              "BraveSoftware/Brave-Browser/Application/brave.exe"
            ],
            do: Path.join(dir, exe)

      _ ->
        ~w(google-chrome google-chrome-stable chromium chromium-browser microsoft-edge microsoft-edge-stable brave-browser chrome)
    end
  end

  @doc "Where `file` exports to by default: beside it, with the format's ending."
  def default_out(file, format), do: Umlx.Formats.strip(file) <> "." <> format
end
