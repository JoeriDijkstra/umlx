defmodule Umlx.CLI do
  @moduledoc "The `umlx` command."

  alias Umlx.Diagrams

  @version Mix.Project.config()[:version]
  @default_port 4848

  @help """
  umlx #{@version}: UML diagrams as JSON files, edited in your browser.

  Usage:
    umlx [serve] [DIR] [options]   Edit the diagrams in DIR (default: the current directory)
    umlx new                       Create a diagram with a step-by-step wizard
    umlx new NAME [options]        Create a diagram file directly
    umlx list [DIR]                List the diagrams in DIR
    umlx export FILE... [options]  Save diagrams as SVG or PNG images
    umlx verify [PATH...]          Check diagram files, or all of them in a folder
    umlx schema                    Print the JSON Schema of the .uml.json files
    umlx help | --version

  Options for serve:
    -p, --port PORT    Port to listen on (default #{@default_port}, or the next free one)
    --no-open          Don't open the browser
    --allow-host NAME  Also answer to this host name, for a tunnel or private network
                       (Tailscale, ngrok) to this port; repeat it for more. umlx has no
                       login: everyone who can reach that name can change your files

  Options for new:
    -t, --type TYPE    class (default), usecase, component, state, activity, sequence
    -d, --dir DIR      Where to put it (default: the current directory)
    -e, --example      Start from an example instead of an empty diagram
    -f, --format ID    The file format (default: the first configured, json)
    -i, --wizard       Ask for everything (the default when no NAME is given)

  Options for export:
    -o, --output PATH  The image (default: beside the diagram); a folder for several
    -f, --format FMT   svg (default) or png; an -o ending in .png means png
    --scale N          PNG pixels per point (default 2)
    --transparent      PNG without the white background

  Export draws with Chrome, Chromium, Edge or Brave, headless; set UMLX_BROWSER to
  use another. Example: umlx export docs/*.uml.json -o docs/images

  Options for verify:
    --json             Print the result as JSON, for scripts and agents

  Verify exits with 1 when it finds a problem, else 0. Without a PATH it checks the
  current directory.

  Diagrams are *.uml.json files: one per diagram, in DIR and its subfolders.
  """

  @doc "Runs the command. Returns `:serve` when the server is left running, else `:halt`."
  def main(argv) do
    # `umlx export --help` and the like: the help, which covers every command.
    help? = match?([_, _ | _], argv) and Enum.any?(tl(argv), &(&1 in ["-h", "--help"]))
    argv = if help?, do: ["help"], else: argv

    case argv do
      ["serve" | rest] ->
        serve(rest)

      ["new" | rest] ->
        new(rest)

      ["list" | rest] ->
        list(rest)

      ["export" | rest] ->
        export(rest)

      ["verify" | rest] ->
        verify(rest)

      ["schema" | _] ->
        say(File.read!(Umlx.schema_path()))

      [cmd | _] when cmd in ["help", "-h", "--help"] ->
        say(@help)

      [cmd | _] when cmd in ["version", "-v", "--version"] ->
        say("umlx #{@version}")

      rest ->
        serve(rest)
    end
  end

  defp serve(args) do
    {opts, rest, invalid} =
      OptionParser.parse(args,
        strict: [port: :integer, open: :boolean, allow_host: :keep],
        aliases: [p: :port]
      )

    with :ok <- check_invalid(invalid),
         {:ok, hosts} <- allowed_hosts(Keyword.get_values(opts, :allow_host)),
         {:ok, dir} <- dir(rest) do
      Application.put_env(:umlx, :allowed_hosts, hosts)
      start_server(dir, opts, nil)
    end
  end

  defp allowed_hosts(names) do
    Enum.reduce_while(names, {:ok, []}, fn name, {:ok, hosts} ->
      case Umlx.Router.allowed_host(name) do
        {:ok, host} ->
          {:cont, {:ok, Enum.uniq(hosts ++ [host])}}

        :error ->
          {:halt, fail("--allow-host needs a host name like my-pc.example.net, not #{name}")}
      end
    end)
  end

  # `diagram`: the path of one to open in the browser at once.
  defp start_server(dir, opts, diagram) do
    port = opts[:port] || @default_port
    fixed = opts[:port] != nil

    case Umlx.Server.start(dir, port, fixed) do
      {:ok, port} ->
        base = "http://localhost:#{port}"
        url = if diagram, do: base <> "/#" <> URI.encode(diagram), else: base
        count = length(Diagrams.list(dir))

        IO.puts("""

          #{IO.ANSI.bright()}umlx#{IO.ANSI.reset()} is serving #{dir}
          #{count} diagram#{if count == 1, do: "", else: "s"} · #{IO.ANSI.cyan()}#{url}#{IO.ANSI.reset()}

          Press Ctrl+C to stop.
        """)

        case Application.get_env(:umlx, :allowed_hosts, []) do
          [] ->
            :ok

          hosts ->
            IO.puts("""
              Also answering to #{Enum.join(hosts, ", ")}.
              umlx has no login: everyone who can reach it there can change these files.
            """)
        end

        if Keyword.get(opts, :open, true), do: open_browser(url)
        :serve

      {:error, reason} ->
        fail("could not start the server: #{inspect(reason)}")
    end
  end

  defp new(args) do
    {opts, rest, invalid} =
      OptionParser.parse(args,
        strict: [
          type: :string,
          dir: :string,
          example: :boolean,
          wizard: :boolean,
          format: :string
        ],
        aliases: [t: :type, d: :dir, e: :example, i: :wizard, f: :format]
      )

    with :ok <- check_invalid(invalid),
         {:ok, dir} <- new_dir(opts[:dir]) do
      type = opts[:type] || "class"
      template = if opts[:example], do: "example", else: "blank"
      format = if opts[:format], do: Umlx.Formats.get(opts[:format]), else: Umlx.Formats.default()

      cond do
        format == nil or not Umlx.Formats.writable?(format) ->
          fail(
            "unknown or read-only format #{opts[:format]}; use one of #{Enum.join(writable_ids(), ", ")}"
          )

        rest == [] or opts[:wizard] ->
          wizard(dir, Enum.join(rest, " "), opts[:format] && format)

        type not in Diagrams.types() ->
          fail("unknown type #{type}; use one of #{Enum.join(Diagrams.types(), ", ")}")

        true ->
          name = Enum.join(rest, " ")
          file = Diagrams.file_name(name, format)

          case Diagrams.create(file, type, name, template, dir) do
            {:ok, %{path: path}} -> say("Created #{Path.join(dir, path)}")
            {:error, :exists} -> fail("#{file} already exists")
            {:error, reason} -> fail(inspect(reason))
          end
      end
    end
  end

  defp writable_ids, do: for(f <- Umlx.Formats.all(), Umlx.Formats.writable?(f), do: f.id())

  # `umlx new` without a name: asks for the type, name, folder and starting point,
  # and the format when there is more than one to pick from.
  defp wizard(dir, name, format) do
    types = Umlx.Templates.types()

    IO.puts("""

      #{IO.ANSI.bright()}New UML diagram#{IO.ANSI.reset()} in #{dir}
    """)

    for {t, i} <- Enum.with_index(types, 1) do
      IO.puts(
        "    #{i}) #{String.pad_trailing(t.label, 18)} #{IO.ANSI.faint()}#{t.about}#{IO.ANSI.reset()}"
      )
    end

    with {:ok, i} <- choose("\n  Kind of diagram", length(types), 1),
         type = Enum.at(types, i - 1),
         {:ok, name} <- ask_name(name, type),
         {:ok, folder} <-
           ask("  Folder, relative to #{Path.basename(dir)}/ (Enter for the top level)", ""),
         {:ok, start} <- choose("  Start from  1) an empty diagram  2) an example", 2, 1),
         {:ok, format} <- ask_format(format) do
      template = if start == 2, do: "example", else: "blank"
      path = folder |> String.trim("/") |> Path.join(Diagrams.file_name(name, format))

      case Diagrams.create(path, type.id, name, template, dir) do
        {:ok, %{path: path}} ->
          IO.puts("\n  #{IO.ANSI.green()}✓#{IO.ANSI.reset()} Created #{Path.join(dir, path)}")

          case ask("  Open it in the editor now? [Y/n]", "y") do
            {:ok, yes} when yes in ["y", "Y", "yes"] -> start_server(dir, [], path)
            _ -> say("  Open it later with: umlx serve #{dir}")
          end

        {:error, :exists} ->
          fail("#{path} already exists")

        {:error, :bad_path} ->
          fail("#{path} is not a valid place for a diagram")

        {:error, reason} ->
          fail(inspect(reason))
      end
    end
  end

  defp ask_format(nil) do
    case for f <- Umlx.Formats.all(), Umlx.Formats.writable?(f), do: f do
      [only] ->
        {:ok, only}

      formats ->
        list =
          formats
          |> Enum.with_index(1)
          |> Enum.map_join("  ", fn {f, i} -> "#{i}) #{f.label()} (#{hd(f.extensions())})" end)

        with {:ok, i} <- choose("  Format  #{list}", length(formats), 1),
             do: {:ok, Enum.at(formats, i - 1)}
    end
  end

  defp ask_format(format), do: {:ok, format}

  defp ask_name("", type) do
    case ask("  Name", type.label) do
      {:ok, ""} -> {:ok, type.label}
      other -> other
    end
  end

  defp ask_name(name, _type), do: {:ok, name}

  defp ask(prompt, default) do
    hint = if default in ["", "y"], do: "", else: " (#{default})"

    case IO.gets(prompt <> hint <> ": ") do
      answer when is_binary(answer) ->
        case String.trim(answer) do
          "" -> {:ok, default}
          answer -> {:ok, answer}
        end

      _ ->
        fail("no input; give a name instead: umlx new NAME")
    end
  end

  defp choose(prompt, max, default) do
    with {:ok, answer} <- ask(prompt <> " [1-#{max}]", to_string(default)) do
      case Integer.parse(to_string(answer)) do
        {n, ""} when n in 1..max//1 ->
          {:ok, n}

        _ ->
          IO.puts("  Pick a number from 1 to #{max}.")
          choose(prompt, max, default)
      end
    end
  end

  defp export(args) do
    {opts, files, invalid} =
      OptionParser.parse(args,
        strict: [output: :string, format: :string, scale: :float, transparent: :boolean],
        aliases: [o: :output, f: :format]
      )

    out = opts[:output]
    ext = out && out |> Path.extname() |> String.trim_leading(".") |> String.downcase()
    format = if ext in ["svg", "png"], do: ext, else: opts[:format] || "svg"
    many = length(files) > 1
    missing = Enum.find(files, &(not File.regular?(&1)))

    cond do
      invalid != [] ->
        check_invalid(invalid)

      files == [] ->
        fail("export needs a diagram file: umlx export FILE [-o OUT.svg]")

      format not in ["svg", "png"] ->
        fail("unknown format #{format}: use svg or png")

      missing ->
        fail("#{missing} is not a file")

      (many and out) && ext in ["svg", "png"] ->
        fail("-o must be a folder when exporting several diagrams")

      true ->
        export_all(files, out, many, format, opts)
    end
  end

  defp export_all(files, out, many, format, opts) do
    results =
      Enum.map(files, fn file ->
        target =
          cond do
            out == nil ->
              Umlx.Export.default_out(file, format)

            many or File.dir?(out) ->
              Path.join(out, Path.basename(Umlx.Export.default_out(file, format)))

            true ->
              out
          end

        case Umlx.Export.run(file, target, Keyword.put(opts, :format, format)) do
          :ok ->
            IO.puts("#{file} -> #{target}")
            :ok

          {:error, reason} ->
            IO.puts(:stderr, "umlx: #{if is_binary(reason), do: reason, else: inspect(reason)}")
            :error
        end
      end)

    if Enum.all?(results, &(&1 == :ok)), do: :halt, else: {:error, 1}
  end

  defp verify(args) do
    {opts, paths, invalid} = OptionParser.parse(args, strict: [json: :boolean])
    paths = if paths == [], do: ["."], else: paths

    with :ok <- check_invalid(invalid) do
      results =
        paths
        |> Enum.flat_map(&diagram_files/1)
        |> Enum.uniq()
        |> Enum.map(&%{path: &1, problems: Umlx.Verify.file(&1)})

      ok? = Enum.all?(results, &(&1.problems == []))
      if opts[:json], do: verify_json(results, ok?), else: verify_text(results, paths)
      if ok?, do: :halt, else: {:error, 1}
    end
  end

  # A folder stands for the diagrams in it; anything else is checked as a file, which
  # also reports one that isn't there.
  defp diagram_files(path) do
    cond do
      not File.dir?(path) -> [path]
      path == "." -> Diagrams.paths(path)
      true -> path |> Diagrams.paths() |> Enum.map(&Path.join(path, &1))
    end
  end

  defp verify_json(results, ok?) do
    files = for r <- results, do: %{path: r.path, ok: r.problems == [], problems: r.problems}
    IO.puts(Jason.encode!(%{ok: ok?, files: files}, pretty: true))
  end

  defp verify_text([], paths), do: IO.puts("No diagrams in #{Enum.join(paths, ", ")}.")

  defp verify_text(results, _paths) do
    bad = Enum.reject(results, &(&1.problems == []))

    for r <- bad do
      IO.puts(r.path)

      for p <- r.problems do
        id = if p.id, do: " (#{p.id})", else: ""
        place = if p.path == "", do: "", else: "#{p.path}#{id}: "
        IO.puts("  #{place}#{p.message}")
      end

      IO.puts("")
    end

    checked = "Checked #{count(length(results), "diagram")}: "
    problems = bad |> Enum.map(&length(&1.problems)) |> Enum.sum()

    IO.puts(
      checked <>
        if(bad == [],
          do: "no problems.",
          else: "#{count(problems, "problem")} in #{count(length(bad), "file")}."
        )
    )
  end

  defp count(1, noun), do: "1 #{noun}"
  defp count(n, noun), do: "#{n} #{noun}s"

  defp list(args) do
    with {:ok, dir} <- dir(args) do
      case Diagrams.list(dir) do
        [] ->
          say("No diagrams in #{dir}. Create one with: umlx new NAME")

        files ->
          width = files |> Enum.map(&String.length(&1.path)) |> Enum.max()

          for f <- files do
            IO.puts(
              "#{String.pad_trailing(f.path, width)}  #{String.pad_trailing(f.type, 9)}  #{f.name}"
            )
          end

          :halt
      end
    end
  end

  defp dir([]), do: dir(["."])

  defp dir([dir]) do
    dir = Path.expand(dir)

    if File.dir?(dir), do: {:ok, dir}, else: fail("#{dir} is not a directory")
  end

  defp dir(_), do: fail("give one directory\n\n" <> @help)

  # Where `new` puts a diagram: made when it isn't there yet.
  defp new_dir(nil), do: dir([])

  defp new_dir(dir) do
    full = Path.expand(dir)

    cond do
      File.dir?(full) -> {:ok, full}
      File.exists?(full) -> fail("#{full} is not a directory")
      File.mkdir_p(full) == :ok -> {:ok, full}
      true -> fail("could not make #{full}")
    end
  end

  defp check_invalid([]), do: :ok
  defp check_invalid([{flag, _} | _]), do: fail("unknown option #{flag}\n\n" <> @help)

  defp say(text) do
    IO.puts(text)
    :halt
  end

  defp fail(text) do
    IO.puts(:stderr, "umlx: " <> text)
    {:error, 1}
  end

  # Best effort; the URL is printed either way.
  defp open_browser(url) do
    cmd =
      cond do
        System.get_env("WSL_DISTRO_NAME") && System.find_executable("wslview") ->
          {"wslview", [url]}

        System.get_env("WSL_DISTRO_NAME") && System.find_executable("cmd.exe") ->
          {"cmd.exe", ["/c", "start", url]}

        match?({:win32, _}, :os.type()) ->
          {"cmd", ["/c", "start", url]}

        match?({:unix, :darwin}, :os.type()) ->
          {"open", [url]}

        System.find_executable("xdg-open") ->
          {"xdg-open", [url]}

        true ->
          nil
      end

    with {exe, args} <- cmd do
      spawn(fn ->
        try do
          System.cmd(exe, args, stderr_to_stdout: true)
        rescue
          _ -> :ok
        end
      end)
    end
  end
end
