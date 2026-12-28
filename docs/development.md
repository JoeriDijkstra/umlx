# Development

```sh
mix deps.get
mix test
mix umlx serve examples
```

`mix umlx ARGS` runs any command from source. The editor's files are served as they are
from `priv/static`, so a reload shows changes; changes to Elixir code need a restart.

## Layout

| Path | |
|---|---|
| `lib/umlx/cli.ex` | The commands and the wizard |
| `lib/umlx/router.ex` | The HTTP API and the local-only checks (Plug + Bandit) |
| `lib/umlx/diagrams.ex` | Files and folders: listing, reading, saving, renaming |
| `lib/umlx/format.ex`, `formats.ex`, `formats/` | [File formats](formats.md) |
| `lib/umlx/verify.ex` | The checks of `umlx verify` |
| `lib/umlx/watcher.ex`, `socket.ex` | Noticing changes on disk and telling open editors |
| `lib/umlx/templates.ex` | Blank diagrams and examples |
| `priv/static/js/` | The editor: plain ES modules, no build step |
| `priv/static/schema/v1.json` | The [JSON Schema](file-format.md) |

In the editor, `editor.js` is the canvas, `render.js` draws SVG, `geometry.js` routes
connectors, `model.js` defines the shapes and connectors, and `main.js` is the rest of
the page.

## CI

[`ci.yml`](../.github/workflows/ci.yml) runs on every push and pull request:

| Job | |
|---|---|
| Test | `mix format --check-formatted`, `mix compile --warnings-as-errors`, `mix test` |
| Check the editor's JavaScript | Parses every module and the JSON Schema |
| Build the binaries | On pushes to `main`: builds every target, runs the Linux one, keeps them as an artifact for a week |

## Releasing

1. Bump `version` in `mix.exs` and commit.
2. Tag and push: `git tag v0.2.0 && git push origin v0.2.0`.

[`release.yml`](../.github/workflows/release.yml) then:

1. checks that the tag matches `mix.exs`, and runs the tests;
2. builds every binary and packs them with a `checksums.txt` (`scripts/package.sh`);
3. publishes them as a GitHub release;
4. installs the release with `install.sh`, to check the script;
5. writes `Formula/umlx.rb` to [JoeriDijkstra/homebrew-tools](https://github.com/JoeriDijkstra/homebrew-tools)
   (`scripts/formula.sh`).

The last step needs a `HOMEBREW_TAP_TOKEN` repository secret: a fine-grained token with
*Contents: read and write* on the tap repository only. Without it the release still
goes out, and the workflow warns that the formula needs updating by hand:

```sh
gh release download v0.2.0 -p checksums.txt
scripts/formula.sh 0.2.0 checksums.txt > ../homebrew-tools/Formula/umlx.rb
```

If a release fails after it was published (say, at the formula), fix the cause and run the
workflow by hand for the same tag: `gh workflow run release.yml -f tag=v0.2.0`, or Actions →
Release → Run workflow. It keeps the published files and their checksums, and redoes the
steps after them.
