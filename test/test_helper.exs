# The export tests that draw need a Chromium-family browser (Umlx.Export.browser/0).
exclude = if match?({:ok, _}, Umlx.Export.browser()), do: [], else: [:browser]
ExUnit.start(exclude: exclude)
