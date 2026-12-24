defmodule Umlx.MixProject do
  use Mix.Project

  def project do
    [
      app: :umlx,
      version: "0.1.3",
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      deps: deps(),
      releases: releases()
    ]
  end

  def application do
    [
      extra_applications: [:logger, :crypto],
      mod: {Umlx.Application, []},
      # The diagram file formats (`Umlx.Format`), the first the default for new files.
      env: [formats: [Umlx.Formats.JSON]]
    ]
  end

  defp deps do
    [
      {:bandit, "~> 1.5"},
      {:plug, "~> 1.16"},
      {:websock_adapter, "~> 0.5"},
      {:jason, "~> 1.4"},
      {:burrito, "~> 1.0"},
      {:ex_json_schema, "~> 0.11", only: :test}
    ]
  end

  # `MIX_ENV=prod mix release` builds one self-contained executable per target in
  # burrito_out/. Set BURRITO_TARGET=linux (or macos, macos_arm, windows) to build one.
  defp releases do
    [
      umlx: [
        steps: [:assemble, &Burrito.wrap/1],
        burrito: [
          targets: [
            linux: [os: :linux, cpu: :x86_64],
            linux_arm: [os: :linux, cpu: :aarch64],
            macos: [os: :darwin, cpu: :x86_64],
            macos_arm: [os: :darwin, cpu: :aarch64],
            windows: [os: :windows, cpu: :x86_64]
          ]
        ]
      ]
    ]
  end
end
