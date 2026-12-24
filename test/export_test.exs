defmodule Umlx.ExportTest do
  use ExUnit.Case, async: false
  import ExUnit.CaptureIO

  alias Umlx.Diagrams

  @moduletag :tmp_dir

  setup %{tmp_dir: dir} do
    {:ok, _} = Diagrams.create("orders.uml.json", "class", "Orders", "example", dir)
    {:ok, _} = Diagrams.create("flow.uml.json", "sequence", "Flow", "example", dir)
    :ok
  end

  defp run(args), do: capture_io(:stderr, fn -> send(self(), {:result, Umlx.CLI.main(args)}) end)

  defp result do
    assert_received {:result, r}
    r
  end

  test "argument mistakes are explained", %{tmp_dir: dir} do
    assert run(["export"]) =~ "needs a diagram file"
    assert result() == {:error, 1}

    assert run(["export", Path.join(dir, "nope.uml.json")]) =~ "is not a file"
    assert result() == {:error, 1}

    files = [Path.join(dir, "orders.uml.json"), Path.join(dir, "flow.uml.json")]
    assert run(["export" | files] ++ ["-o", Path.join(dir, "one.png")]) =~ "must be a folder"
    assert result() == {:error, 1}

    assert run(["export", hd(files), "-f", "gif"]) =~ "unknown format gif"
    assert result() == {:error, 1}
  end

  test "a browser that isn't there is reported", %{tmp_dir: dir} do
    before = System.get_env("UMLX_BROWSER")
    System.put_env("UMLX_BROWSER", Path.join(dir, "no-browser"))

    on_exit(fn ->
      if before,
        do: System.put_env("UMLX_BROWSER", before),
        else: System.delete_env("UMLX_BROWSER")
    end)

    assert run(["export", Path.join(dir, "orders.uml.json")]) =~ "UMLX_BROWSER is set to"
    assert result() == {:error, 1}
  end

  test "default output paths" do
    assert Umlx.Export.default_out("docs/orders.uml.json", "svg") == "docs/orders.svg"
    assert Umlx.Export.default_out("orders.uml.json", "png") == "orders.png"
  end

  # Draws for real when a Chromium-family browser is on this machine (as on CI's runners);
  # test_helper.exs leaves it out otherwise.
  describe "with a browser" do
    @tag :browser
    test "SVG and PNG, one and several", %{tmp_dir: dir} do
      orders = Path.join(dir, "orders.uml.json")
      flow = Path.join(dir, "flow.uml.json")

      capture_io(fn -> assert Umlx.CLI.main(["export", orders]) == :halt end)
      svg = File.read!(Path.join(dir, "orders.svg"))
      assert svg =~ ~r/\A<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/
      assert svg =~ "<title>Orders</title>"

      out = Path.join(dir, "images")

      capture_io(fn ->
        assert Umlx.CLI.main(["export", orders, flow, "-o", out, "-f", "png"]) == :halt
      end)

      for name <- ["orders.png", "flow.png"] do
        assert <<0x89, "PNG", _::binary>> = File.read!(Path.join(out, name))
      end
    end
  end
end
