defmodule Umlx.VerifyTest do
  use ExUnit.Case, async: false
  import ExUnit.CaptureIO

  alias Umlx.{Diagrams, Verify}

  @moduletag :tmp_dir

  @node %{"id" => "a", "kind" => "class", "x" => 0, "y" => 0}
  @edge %{"id" => "e", "kind" => "association", "from" => "a", "to" => "a"}
  @doc_ %{"version" => 1, "type" => "class", "nodes" => [@node], "edges" => [@edge]}

  defp found(doc), do: for(p <- Verify.doc(doc), do: {p.code, p.path, p.id})

  defp verify(args) do
    out = capture_io(fn -> send(self(), {:result, Umlx.CLI.main(["verify" | args])}) end)
    assert_received {:result, result}
    {result, out}
  end

  test "templates and examples are valid", %{tmp_dir: dir} do
    for type <- Diagrams.types(), template <- ~w(example blank) do
      {:ok, _} = Diagrams.create("#{type}-#{template}.uml.json", type, "D", template, dir)
    end

    assert {:halt, out} = verify([dir, "examples"])
    assert out =~ ~r/\AChecked \d+ diagrams: no problems\.\n\z/
  end

  test "schema mistakes, each at its place" do
    assert found(@doc_) == []
    assert found([]) == [{"wrong_type", "", nil}]
    assert found(Map.delete(@doc_, "edges")) == [{"missing_key", "", nil}]
    assert found(%{@doc_ | "version" => 2}) == [{"bad_value", "version", nil}]
    assert found(%{@doc_ | "nodes" => 3, "edges" => []}) == [{"wrong_type", "nodes", nil}]
    # An unknown type says nothing about the kinds.
    assert found(%{@doc_ | "type" => "gantt"}) == [{"bad_value", "type", nil}]

    node = Map.merge(@node, %{"kind" => "clas", "x" => "0", "a/b" => 1, "methods" => ["m", 1]})

    assert Enum.sort(found(%{@doc_ | "nodes" => [node]})) == [
             {"bad_value", "nodes[0].kind", "a"},
             {"unknown_key", "nodes[0].a/b", "a"},
             {"wrong_type", "nodes[0].methods[1]", "a"},
             {"wrong_type", "nodes[0].x", "a"}
           ]

    edge = Map.merge(@edge, %{"id" => "", "points" => [[1, 2], [1, 2, 3]]})

    assert found(%{@doc_ | "edges" => [edge]}) == [
             {"bad_value", "edges[0].id", nil},
             {"bad_value", "edges[0].points[1]", nil}
           ]
  end

  test "messages name what was meant" do
    [p] = Verify.doc(%{@doc_ | "nodes" => [%{@node | "kind" => "clas"}]})
    assert p.message =~ ~s|"clas" is not allowed here (did you mean "class"?); use one of: class,|

    [p] = Verify.doc(%{@doc_ | "nodes" => [Map.put(@node, "atributes", [])]})
    assert p.message =~ ~s|did you mean "attributes"?|
  end

  test "ids and connector ends" do
    assert found(%{@doc_ | "edges" => [%{@edge | "id" => "a", "to" => "zz"}]}) == [
             {"duplicate_id", "edges[0].id", "a"},
             {"unknown_node", "edges[0].to", "a"}
           ]
  end

  test "messages run between participants" do
    doc = %{
      @doc_
      | "type" => "sequence",
        "nodes" => [%{@node | "kind" => "lifeline"}, %{@node | "id" => "n", "kind" => "note"}],
        "edges" => [Map.merge(@edge, %{"kind" => "sync", "to" => "n", "y" => 100})]
    }

    assert found(doc) == [{"not_a_participant", "edges[0].to", "e"}]
  end

  test "JSON syntax errors have a line and column", %{tmp_dir: dir} do
    path = Path.join(dir, "x.uml.json")

    for {text, line, column, message} <- [
          {"{\n  \"é\": x}", 2, 8, ~s(unexpected "x")},
          {"{\"a\": 1", 1, 8, "ends too early"},
          {"", 1, 1, "is empty"}
        ] do
      File.write!(path, text)
      assert [%{code: "invalid_json", line: ^line, column: ^column} = p] = Verify.file(path)
      assert p.message =~ message
    end
  end

  test "the command: text, exit code and files that aren't diagrams", %{tmp_dir: dir} do
    assert {:halt, "No diagrams in " <> _} = verify([dir])

    File.mkdir_p!(Path.join(dir, "sub"))
    bad = Path.join(dir, "sub/bad.uml.json")
    File.write!(bad, Jason.encode!(%{@doc_ | "edges" => [%{@edge | "to" => "b"}]}))
    {:ok, _} = Diagrams.create("good.uml.json", "class", "Good", "blank", dir)

    assert {{:error, 1}, out} = verify([dir])
    assert out =~ "#{bad}\n  edges[0].to (e): no node has the id \"b\"\n"
    assert out =~ "Checked 2 diagrams: 1 problem in 1 file."

    assert {{:error, 1}, out} = verify([Path.join(dir, "gone.uml.json")])
    assert out =~ "no such file"
    assert {{:error, 1}, out} = verify(["mix.exs"])
    assert out =~ "must end in .uml.json"
  end

  test "the command: JSON", %{tmp_dir: dir} do
    File.write!(Path.join(dir, "bad.uml.json"), "{")
    {:ok, _} = Diagrams.create("good.uml.json", "class", "Good", "blank", dir)

    assert {{:error, 1}, out} = verify([dir, "--json"])

    assert %{
             "ok" => false,
             "files" => [
               %{"ok" => false, "problems" => [%{"code" => "invalid_json", "id" => nil}]},
               %{"ok" => true, "problems" => []}
             ]
           } = Jason.decode!(out)

    assert {:halt, out} = verify([Path.join(dir, "good.uml.json"), "--json"])
    assert %{"ok" => true} = Jason.decode!(out)
  end

  defmodule Loose do
    @behaviour Umlx.Format
    def id, do: "loose"
    def label, do: "Loose"
    def extensions, do: [".loose"]
    def encode(_), do: {:error, :read_only}
    def decode("bad"), do: {:error, :nonsense}

    def decode(_),
      do:
        {:ok, %{"type" => "class", "nodes" => [%{"id" => "a", "kind" => "class"}], "edges" => []}}
  end

  test "other formats may leave out places and the version", %{tmp_dir: dir} do
    Application.put_env(:umlx, :formats, [Umlx.Formats.JSON, Loose])
    on_exit(fn -> Application.put_env(:umlx, :formats, [Umlx.Formats.JSON]) end)
    path = Path.join(dir, "x.loose")

    File.write!(path, "ok")
    assert Verify.file(path) == []
    File.write!(path, "bad")
    assert [%{code: "unreadable", message: message}] = Verify.file(path)
    assert message =~ "nonsense"
  end
end
