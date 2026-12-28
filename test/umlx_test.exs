defmodule UmlxTest do
  use ExUnit.Case, async: false
  import Plug.Test
  import Plug.Conn

  alias Umlx.Diagrams

  @moduletag :tmp_dir

  setup %{tmp_dir: dir} do
    Application.put_env(:umlx, :root, dir)
    :ok
  end

  describe "diagram files" do
    test "create, list, read, write, rename and delete", %{tmp_dir: dir} do
      assert {:ok, %{path: "orders.uml.json"}} =
               Diagrams.create("orders.uml.json", "class", "Orders", "example", dir)

      assert {:error, :exists} =
               Diagrams.create("orders.uml.json", "class", "Orders", "blank", dir)

      assert [%{path: "orders.uml.json", name: "Orders", type: "class"}] = Diagrams.list(dir)

      {:ok, %{doc: doc, version: v1}} = Diagrams.read("orders.uml.json", dir)
      assert length(doc["nodes"]) > 0
      # The JSON format writes keys in a fixed order: the file diffs well.
      assert File.read!(Path.join(dir, "orders.uml.json")) =~
               ~r/\A\{\n  "\$schema": "https:\/\/[^"]+\/schema\/v1.json",\n  "version": 1,\n  "type": "class",\n  "name": "Orders",\n  "nodes": \[\n    \{\n      "id": "c1",\n      "kind": "class",\n      "x": /

      doc = put_in(doc["name"], "Orders 2")
      assert {:ok, v2} = Diagrams.write("orders.uml.json", doc, v1, dir)
      assert v2 != v1
      assert {:error, :conflict, ^v2} = Diagrams.write("orders.uml.json", doc, v1, dir)

      assert {:ok, "models/orders.uml.json"} =
               Diagrams.rename("orders.uml.json", "models/orders.uml.json", dir)

      assert [%{path: "models/orders.uml.json"}] = Diagrams.list(dir)
      assert :ok = Diagrams.delete("models/orders.uml.json", dir)
      assert [] = Diagrams.list(dir)
    end

    test "every type has an example that references its own nodes", %{tmp_dir: dir} do
      for type <- Diagrams.types() do
        {:ok, %{path: path}} = Diagrams.create("#{type}.uml.json", type, type, "example", dir)
        {:ok, %{doc: doc}} = Diagrams.read(path, dir)
        ids = MapSet.new(doc["nodes"], & &1["id"])
        assert MapSet.size(ids) == length(doc["nodes"])

        for e <- doc["edges"],
            do: assert(e["from"] in ids and e["to"] in ids, "#{type}: #{e["id"]}")
      end
    end

    test "paths never leave the root", %{tmp_dir: dir} do
      for bad <- [
            "../x.uml.json",
            "/etc/passwd",
            "a/../../x.uml.json",
            "x.json",
            ".hidden/x.uml.json",
            ".uml.json"
          ] do
        assert :error = Diagrams.safe_path(bad, dir), bad
      end

      assert {:ok, "a/b.uml.json"} = Diagrams.safe_path("/a/b.uml.json", dir)
    end

    test "file names from names" do
      assert Diagrams.file_name("Order flow") == "order-flow.uml.json"
      assert Diagrams.file_name("Billing / Invoices") == "billing/invoices.uml.json"
      assert Diagrams.file_name("!!!") == "diagram.uml.json"
    end
  end

  describe "folders" do
    test "make, rename and delete", %{tmp_dir: dir} do
      assert {:ok, "a/b"} = Diagrams.mkdir("a/b/", dir)
      assert "a/b" in Diagrams.folders(dir)
      assert {:error, :exists} = Diagrams.mkdir("a/b", dir)

      for bad <- ["../x", ".git", "a/.hidden", "", "x.uml.json", "node_modules"],
          do: assert({:error, :bad_path} = Diagrams.mkdir(bad, dir), bad)

      {:ok, _} = Diagrams.create("a/b/one.uml.json", "class", "One", "blank", dir)
      assert {:error, :bad_path} = Diagrams.rename_dir("a", "a/b/c", dir)
      assert {:ok, "z"} = Diagrams.rename_dir("a", "z", dir)
      assert File.exists?(Path.join(dir, "z/b/one.uml.json"))
      assert {:error, :not_empty} = Diagrams.rmdir("z", dir)

      :ok = Diagrams.delete("z/b/one.uml.json", dir)
      File.write!(Path.join(dir, "z/b/notes.txt"), "keep me")
      assert {:error, :not_empty} = Diagrams.rmdir("z", dir)
      File.rm!(Path.join(dir, "z/b/notes.txt"))
      assert :ok = Diagrams.rmdir("z", dir)
      refute File.exists?(Path.join(dir, "z"))
      assert {:error, :not_found} = Diagrams.rmdir("z", dir)
    end
  end

  describe "the JSON Schema" do
    setup do
      schema =
        Umlx.schema_path() |> File.read!() |> Jason.decode!() |> ExJsonSchema.Schema.resolve()

      %{schema: schema}
    end

    defp file(dir, path), do: dir |> Path.join(path) |> File.read!() |> Jason.decode!()

    test "every example and blank diagram, as written, is valid", %{schema: schema, tmp_dir: dir} do
      for type <- Diagrams.types(), template <- ~w(example blank) do
        path = "#{type}-#{template}.uml.json"
        {:ok, _} = Diagrams.create(path, type, "#{type} #{template}", template, dir)
        assert :ok = ExJsonSchema.Validator.validate(schema, file(dir, path)), path
      end
    end

    test "the files in examples/ are valid", %{schema: schema} do
      for path <- Path.wildcard("examples/**/*.uml.json") do
        assert :ok =
                 ExJsonSchema.Validator.validate(schema, path |> File.read!() |> Jason.decode!()),
               path
      end
    end

    test "catches mistakes", %{schema: schema} do
      base = %{"version" => 1, "type" => "class", "nodes" => [], "edges" => []}
      node = %{"id" => "a", "kind" => "class", "x" => 0, "y" => 0}
      edge = %{"id" => "e", "kind" => "association", "from" => "a", "to" => "a"}
      invalid? = &match?({:error, _}, ExJsonSchema.Validator.validate(schema, &1))

      assert ExJsonSchema.Validator.validate(schema, %{
               base
               | "nodes" => [node],
                 "edges" => [edge]
             }) == :ok

      assert invalid?.(Map.delete(base, "nodes"))
      assert invalid?.(%{base | "type" => "gantt"})
      assert invalid?.(%{base | "nodes" => [Map.put(node, "kind", "lifeline")]})
      assert invalid?.(%{base | "nodes" => [Map.put(node, "colour", "red")]})
      assert invalid?.(%{base | "nodes" => [Map.delete(node, "x")]})
      assert invalid?.(%{base | "edges" => [Map.put(edge, "points", [[1, 2, 3]])]})
      # Sequence messages need their height, and only take message kinds.
      seq = %{base | "type" => "sequence", "nodes" => [%{node | "kind" => "lifeline"}]}
      assert invalid?.(%{seq | "edges" => [%{edge | "kind" => "sync"}]})
      assert invalid?.(%{seq | "edges" => [Map.put(edge, "y", 100)]})

      assert ExJsonSchema.Validator.validate(schema, %{
               seq
               | "edges" => [Map.merge(edge, %{"kind" => "sync", "y" => 100})]
             }) == :ok
    end
  end

  describe "formats" do
    # A made-up text format, read-only like Mermaid would start out:
    #   class Order
    #   Order --> Customer
    defmodule TextFormat do
      @behaviour Umlx.Format
      def id, do: "text"
      def label, do: "Plain text"
      def extensions, do: [".uml.txt", ".txt"]
      def writable?, do: false
      def detect?(bin), do: String.starts_with?(bin, "class ")

      def decode(bin) do
        lines = String.split(bin, "\n", trim: true)

        nodes =
          for "class " <> name <- lines,
              do: %{"id" => name, "kind" => "class", "name" => name, "x" => 0, "y" => 0}

        edges =
          for line <- lines,
              [a, b] <- [String.split(line, " --> ")],
              do: %{"id" => a <> b, "kind" => "directed", "from" => a, "to" => b}

        {:ok, %{"type" => "class", "name" => "From text", "nodes" => nodes, "edges" => edges}}
      end

      def encode(_doc), do: {:error, :read_only}
    end

    # Another format on `.txt`, told apart by content.
    defmodule NotesFormat do
      @behaviour Umlx.Format
      def id, do: "notes"
      def label, do: "Notes"
      def extensions, do: [".txt"]
      def detect?(bin), do: String.starts_with?(bin, "note ")

      def decode("note crash"), do: raise("a bug in the format")

      def decode("note " <> text),
        do:
          {:ok,
           %{
             "type" => "class",
             "name" => "Notes",
             "nodes" => [%{"id" => "n", "kind" => "note", "text" => text, "x" => 0, "y" => 0}],
             "edges" => []
           }}

      def encode(%{"nodes" => [%{"text" => text} | _]}), do: {:ok, "note " <> text}
    end

    setup do
      Application.put_env(:umlx, :formats, [Umlx.Formats.JSON, TextFormat, NotesFormat])
      on_exit(fn -> Application.put_env(:umlx, :formats, [Umlx.Formats.JSON]) end)
    end

    test "files go to the format of their ending, the longest first" do
      assert {:ok, Umlx.Formats.JSON} = Umlx.Formats.route("a/b.uml.json")
      assert {:ok, TextFormat} = Umlx.Formats.route("b.uml.txt")
      assert {:error, :unknown_format} = Umlx.Formats.route("b.json")
      assert Umlx.Formats.strip("a/b.uml.txt") == "a/b"
    end

    test "formats on the same ending are told apart by content" do
      assert {:ok, NotesFormat} = Umlx.Formats.route("x.txt", "note hello")
      assert {:ok, TextFormat} = Umlx.Formats.route("x.txt", "class A")
    end

    test "a format that crashes makes a broken file, not a broken list", %{tmp_dir: dir} do
      File.write!(Path.join(dir, "bad.txt"), "note crash")
      assert [%{path: "bad.txt", type: "broken"}] = Diagrams.list(dir)
      assert {:error, {:format_failed, NotesFormat}} = Diagrams.read("bad.txt", dir)
    end

    test "a plugged-in format is listed, read, and read-only", %{tmp_dir: dir} do
      File.write!(
        Path.join(dir, "shop.uml.txt"),
        "class Order\nclass Customer\nOrder --> Customer\n"
      )

      assert [%{path: "shop.uml.txt", format: "text", writable: false, name: "From text"}] =
               Diagrams.list(dir)

      assert {:ok, %{doc: doc, format: "text", writable: false}} =
               Diagrams.read("shop.uml.txt", dir)

      assert [%{"from" => "Order", "to" => "Customer"}] = doc["edges"]
      assert {:error, :read_only} = Diagrams.write("shop.uml.txt", doc, nil, dir)
    end

    test "renaming to another format's ending converts the file", %{tmp_dir: dir} do
      File.write!(Path.join(dir, "shop.uml.txt"), "class Order\n")
      assert {:ok, "shop.uml.json"} = Diagrams.rename("shop.uml.txt", "shop.uml.json", dir)
      refute File.exists?(Path.join(dir, "shop.uml.txt"))

      assert {:ok, %{format: "json", doc: %{"nodes" => [%{"name" => "Order"}]}}} =
               Diagrams.read("shop.uml.json", dir)

      # Without an ending, the format stays.
      assert {:ok, "models/shop.uml.json"} = Diagrams.rename("shop.uml.json", "models/shop", dir)
    end
  end

  describe "the web server" do
    defp call(conn), do: Umlx.Router.call(conn, Umlx.Router.init([]))

    defp json(method, path, body \\ nil) do
      conn(method, path, body && Jason.encode!(body))
      |> put_req_header("content-type", "application/json")
      |> Map.put(:host, "localhost")
      |> call()
    end

    test "creates, saves and refuses a stale save" do
      conn =
        json(:post, "/api/diagram", %{
          name: "Shop",
          type: "usecase",
          template: "blank",
          folder: "uc"
        })

      assert conn.status == 201
      assert %{"path" => "uc/shop.uml.json", "version" => v1} = Jason.decode!(conn.resp_body)

      conn = json(:get, "/api/diagram?path=uc/shop.uml.json")
      assert %{"doc" => %{"type" => "usecase"} = doc} = Jason.decode!(conn.resp_body)

      doc =
        Map.put(doc, "nodes", [
          %{"id" => "a", "kind" => "actor", "x" => 0, "y" => 0, "name" => "User"}
        ])

      conn = json(:put, "/api/diagram", %{path: "uc/shop.uml.json", doc: doc, base: v1})
      assert conn.status == 200

      assert json(:put, "/api/diagram", %{path: "uc/shop.uml.json", doc: doc, base: v1}).status ==
               409

      assert %{"files" => [%{"path" => "uc/shop.uml.json"}]} =
               Jason.decode!(json(:get, "/api/tree").resp_body)

      assert %{"types" => [_ | _], "folders" => ["", "uc"]} =
               Jason.decode!(json(:get, "/api/wizard").resp_body)
    end

    test "answers to an allowed host, and to no other" do
      Application.put_env(:umlx, :allowed_hosts, ["pc.example.net"])
      on_exit(fn -> Application.delete_env(:umlx, :allowed_hosts) end)

      status = fn host, origin ->
        conn = conn(:get, "/api/tree") |> Map.put(:host, host)
        conn = if origin, do: put_req_header(conn, "origin", origin), else: conn
        call(conn).status
      end

      assert status.("pc.example.net", nil) == 200
      assert status.("PC.example.net", "https://pc.example.net") == 200
      assert status.("localhost", nil) == 200
      assert status.("pc.example.net", "https://evil.example") == 403
      assert status.("pc.example.net", "null") == 403
      assert status.("x.pc.example.net", nil) == 403
      assert status.("evil.example", "https://pc.example.net") == 403
    end

    test "allowed hosts are plain names, or URLs pasted whole" do
      assert Umlx.Router.allowed_host("PC.example.net") == {:ok, "pc.example.net"}
      assert Umlx.Router.allowed_host("https://pc.example.net:443/x") == {:ok, "pc.example.net"}

      for bad <- ["", "*", "*.example.net", "a b", "https://"],
          do: assert(Umlx.Router.allowed_host(bad) == :error, bad)

      err =
        ExUnit.CaptureIO.capture_io(:stderr, fn ->
          assert Umlx.CLI.main(["serve", "--allow-host", "*"]) == {:error, 1}
        end)

      assert err =~ "needs a host name"
    end

    test "only answers local requests" do
      conn = conn(:get, "/api/tree") |> Map.put(:host, "evil.example") |> call()
      assert conn.status == 403

      conn =
        conn(:get, "/api/tree")
        |> Map.put(:host, "localhost")
        |> put_req_header("origin", "https://evil.example")
        |> call()

      assert conn.status == 403
    end
  end
end
