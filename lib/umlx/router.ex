defmodule Umlx.Router do
  @moduledoc """
  The local web server: the editor (static files from priv/static), a small JSON API
  over the diagram files, and a WebSocket for changes on disk.

  There are no accounts. The server binds to 127.0.0.1, and it only answers requests
  addressed to a local host name from a local page, so another website open in the
  same browser can't read or change the files (DNS rebinding, cross-site requests).
  `umlx serve --allow-host` adds names to answer to, for a tunnel or private network that
  passes its traffic to this port (`allowed_host/1`, the `:allowed_hosts` setting).
  """

  use Plug.Router

  alias Umlx.Diagrams

  plug(:local_only)

  plug(Plug.Static,
    at: "/assets",
    from: {:umlx, "priv/static"},
    headers: %{"cache-control" => "no-cache"}
  )

  plug(:match)

  plug(Plug.Parsers,
    parsers: [:json],
    json_decoder: Jason,
    length: 20_000_000
  )

  plug(:dispatch)

  get "/" do
    conn
    |> put_resp_header("cache-control", "no-cache")
    |> put_resp_content_type("text/html")
    |> send_file(200, Path.join(:code.priv_dir(:umlx), "static/index.html"))
  end

  # A diagram drawn for `umlx export` (Umlx.Export): the page posts the SVG or PNG back
  # to /render/:token, where the export waits for it.
  get "/render" do
    q = conn.query_params

    case Diagrams.read(q["path"]) do
      {:ok, %{doc: doc}} ->
        opts = %{
          format: if(q["format"] == "png", do: "png", else: "svg"),
          scale: parse_scale(q["scale"]),
          transparent: q["transparent"] == "1",
          token: to_string(q["token"])
        }

        html = """
        <!DOCTYPE html>
        <html><head><meta charset="utf-8"><title>umlx</title>
        <script type="application/json" id="doc">#{Jason.encode!(doc, escape: :html_safe)}</script>
        <script type="application/json" id="opts">#{Jason.encode!(opts, escape: :html_safe)}</script>
        <script type="module" src="/assets/js/render-page.js"></script>
        </head><body></body></html>
        """

        conn |> put_resp_content_type("text/html") |> send_resp(200, html)

      {:error, reason} ->
        error(conn, reason)
    end
  end

  post "/render/:token" do
    Umlx.Export.deliver(token, conn.body_params)
    send_resp(conn, 204, "")
  end

  get "/ws" do
    conn
    |> WebSockAdapter.upgrade(Umlx.Socket, nil, timeout: :infinity)
    |> halt()
  end

  # The JSON Schema of the diagram files (also at /assets/schema/v1.json).
  get "/schema.json" do
    conn
    |> put_resp_content_type("application/schema+json")
    |> send_file(200, Umlx.schema_path())
  end

  get "/api/tree" do
    folders = Diagrams.folders() |> Enum.reject(&(&1 == ""))
    json(conn, 200, %{root: Diagrams.root(), files: Diagrams.list(), folders: folders})
  end

  # What the New diagram wizard offers.
  get "/api/wizard" do
    formats = for f <- Umlx.Formats.all(), Umlx.Formats.writable?(f), do: Umlx.Formats.describe(f)

    json(conn, 200, %{
      types: Umlx.Templates.types(),
      folders: Diagrams.folders(),
      formats: formats
    })
  end

  get "/api/diagram" do
    case Diagrams.read(conn.query_params["path"]) do
      {:ok, result} -> json(conn, 200, result)
      {:error, reason} -> error(conn, reason)
    end
  end

  put "/api/diagram" do
    %{"path" => path, "doc" => doc} = conn.body_params

    case Diagrams.write(path, doc, conn.body_params["base"]) do
      {:ok, version} ->
        Umlx.Watcher.poke()
        json(conn, 200, %{version: version})

      {:error, :conflict, current} ->
        json(conn, 409, %{error: "conflict", version: current})

      {:error, reason} ->
        error(conn, reason)
    end
  end

  post "/api/diagram" do
    params = conn.body_params
    name = params["name"] |> to_string() |> String.trim()
    name = if name == "", do: "Untitled", else: name
    format = Umlx.Formats.get(params["format"]) || Umlx.Formats.default()
    path = params["path"] || Path.join(params["folder"] || "", Diagrams.file_name(name, format))

    case Diagrams.create(path, params["type"], name, params["template"] || "blank") do
      {:ok, result} ->
        Umlx.Watcher.poke()
        json(conn, 201, result)

      {:error, reason} ->
        error(conn, reason)
    end
  end

  delete "/api/diagram" do
    case Diagrams.delete(conn.query_params["path"]) do
      :ok ->
        Umlx.Watcher.poke()
        json(conn, 200, %{ok: true})

      {:error, reason} ->
        error(conn, reason)
    end
  end

  post "/api/folder" do
    case Diagrams.mkdir(conn.body_params["path"]) do
      {:ok, path} -> folder_done(conn, 201, %{path: path})
      {:error, reason} -> error(conn, reason)
    end
  end

  post "/api/folder/rename" do
    case Diagrams.rename_dir(conn.body_params["from"], conn.body_params["to"]) do
      {:ok, path} -> folder_done(conn, 200, %{path: path})
      {:error, reason} -> error(conn, reason)
    end
  end

  delete "/api/folder" do
    case Diagrams.rmdir(conn.query_params["path"]) do
      :ok -> folder_done(conn, 200, %{ok: true})
      {:error, reason} -> error(conn, reason)
    end
  end

  post "/api/rename" do
    case Diagrams.rename(conn.body_params["from"], conn.body_params["to"]) do
      {:ok, path} ->
        Umlx.Watcher.poke()
        json(conn, 200, %{path: path})

      {:error, reason} ->
        error(conn, reason)
    end
  end

  match _ do
    json(conn, 404, %{error: "not_found"})
  end

  defp folder_done(conn, status, body) do
    Umlx.Watcher.poke()
    json(conn, status, body)
  end

  defp json(conn, status, body) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(status, Jason.encode!(body))
  end

  defp error(conn, reason) do
    status =
      case reason do
        :not_found -> 404
        :exists -> 409
        :not_empty -> 409
        :bad_path -> 400
        :invalid_json -> 422
        :invalid_diagram -> 422
        :not_a_diagram -> 422
        :unknown_format -> 400
        :read_only -> 403
        {:format_failed, _} -> 422
        _ -> 500
      end

    message =
      case reason do
        {:format_failed, format} ->
          "the #{format.label()} format could not read or write this file"

        reason when is_atom(reason) ->
          to_string(reason)

        reason ->
          inspect(reason)
      end

    json(conn, status, %{error: message})
  end

  defp parse_scale(s) do
    case Float.parse(to_string(s)) do
      {f, _} when f > 0 and f <= 8 -> f
      _ -> 2
    end
  end

  @local ~w(localhost 127.0.0.1 [::1] ::1)

  defp local_only(conn, _opts) do
    origin_ok =
      case get_req_header(conn, "origin") do
        [] -> true
        [origin] -> known_host?(URI.parse(origin).host)
        _ -> false
      end

    if known_host?(conn.host) and origin_ok do
      conn
    else
      conn |> send_resp(403, "umlx only answers local requests") |> halt()
    end
  end

  defp known_host?(host) when is_binary(host) do
    host = String.downcase(host)
    host in @local or host in Application.get_env(:umlx, :allowed_hosts, [])
  end

  defp known_host?(_), do: false

  @doc """
  A host name for `:allowed_hosts`, from what someone typed: a bare name or a URL pasted
  whole. Only exact names: no wildcards, so what umlx answers to is always spelled out.
  """
  def allowed_host(text) do
    text = String.trim(text)
    url = if String.contains?(text, "://"), do: text, else: "http://" <> text

    with {:ok, %URI{host: host}} when is_binary(host) <- URI.new(url),
         host = String.downcase(host),
         true <- host =~ ~r/\A[a-z0-9]([a-z0-9.-]*[a-z0-9])?\z/ do
      {:ok, host}
    else
      _ -> :error
    end
  end
end
