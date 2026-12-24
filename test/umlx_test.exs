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
      # Keys stay in the order they were written.
      assert Enum.map(doc.values, &elem(&1, 0)) == ~w(version type name nodes edges)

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
