# Installing

umlx is one self-contained binary: Erlang and Elixir come inside it, so there's nothing
else to install.

## Homebrew

```sh
brew install JoeriDijkstra/tools/umlx
```

`brew upgrade umlx` updates it.

## Install script

```sh
curl -fsSL https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.sh | sh
```

The script picks the build for your system, checks it against the release's
`checksums.txt` and installs it. It reads two settings from the environment:

| Variable | Default | |
|---|---|---|
| `UMLX_VERSION` | the latest release | a version to install, e.g. `1.0.0` |
| `UMLX_BIN_DIR` | `~/.local/bin` | where to put `umlx` |

Pass them to `sh`, not to `curl`:

```sh
curl -fsSL https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.sh | UMLX_BIN_DIR=/usr/local/bin sh
```

Run it again to update.

## Windows

In PowerShell:

```powershell
irm https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.ps1 | iex
```

It checks the download against the release's checksums, puts `umlx.exe` in
`%LOCALAPPDATA%\Programs\umlx` and adds that folder to your user `PATH` (open a new
terminal afterwards). `UMLX_VERSION` and `UMLX_BIN_DIR` work as for the script above. Run
it again to update. Windows 11 on ARM runs the x86-64 build.

## By hand

Download the archive for your system from
[Releases](https://github.com/JoeriDijkstra/umlx/releases/latest), unpack it and put
`umlx` (`umlx.exe` on Windows) somewhere on your `PATH`.

On macOS, a binary downloaded with a browser is quarantined, and as it isn't signed yet,
macOS refuses to open it. Clear the flag once: `xattr -d com.apple.quarantine umlx`.
(Homebrew and the install script download without the flag.)

## Platforms

| System | Processor | Release archive | Homebrew | Script |
|---|---|---|---|---|
| macOS | Apple silicon | `umlx_<version>_darwin_arm64.tar.gz` | ✓ | ✓ |
| macOS | Intel | `umlx_<version>_darwin_amd64.tar.gz` | ✓ | ✓ |
| Linux | x86-64 | `umlx_<version>_linux_amd64.tar.gz` | ✓ | ✓ |
| Linux | ARM64 | `umlx_<version>_linux_arm64.tar.gz` | ✓ | ✓ |
| Windows | x86-64 (and ARM64, emulated) | `umlx_<version>_windows_amd64.zip` | | `install.ps1` |

Every release is run on each of these before it is published.

The editor runs in current Chrome, Edge, Firefox and Safari (17 or later), and the
browsers based on them. `umlx export` needs a Chromium-family browser (Chrome, Chromium,
Edge, Brave) on the machine: see [Commands](commands.md#export).

## The runtime cache

On its first run, the binary unpacks its runtime into a folder per version, about 60 MB
(`~/.local/share/.burrito` on Linux, `~/Library/Application Support/.burrito` on macOS;
`umlx maintenance directory` shows where). A new version removes the folders of older ones when it
starts.

| Command | |
|---|---|
| `umlx maintenance directory` | shows the folder |
| `umlx maintenance uninstall` | removes it (it's unpacked again on the next run) |

To uninstall umlx completely, run `umlx maintenance uninstall`, then remove the binary
(`brew uninstall umlx`, or delete `~/.local/bin/umlx`; on Windows, delete
`%LOCALAPPDATA%\Programs\umlx` and remove it from your `PATH`).

## Building from source

You need Erlang 28.1, Elixir 1.18.4 and Zig 0.16.0 (`.tool-versions` pins all three for
asdf), plus `xz`, and `7z` for the Windows build.

```sh
git clone https://github.com/JoeriDijkstra/umlx && cd umlx
mix deps.get
MIX_ENV=prod BURRITO_TARGET=linux mix release
cp burrito_out/umlx_linux ~/.local/bin/umlx
```

| `BURRITO_TARGET` | Builds | For |
|---|---|---|
| `linux` | `burrito_out/umlx_linux` | Linux x86-64 |
| `linux_arm` | `burrito_out/umlx_linux_arm` | Linux ARM64 |
| `macos` | `burrito_out/umlx_macos` | macOS Intel |
| `macos_arm` | `burrito_out/umlx_macos_arm` | macOS Apple silicon |
| `windows` | `burrito_out/umlx_windows.exe` | Windows x86-64 |

Leave `BURRITO_TARGET` out to build them all. Any target builds on any system.

If you rebuild the *same* version, run `umlx maintenance uninstall` first: the binary
otherwise keeps running the runtime it unpacked before.

You can also skip the binary and run umlx from a checkout: `mix umlx serve examples`.
