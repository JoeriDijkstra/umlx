# Installs umlx on Windows: one self-contained umlx.exe, nothing else needed.
#
#   irm https://raw.githubusercontent.com/JoeriDijkstra/umlx/main/install.ps1 | iex
#
# Settings, as environment variables:
#   UMLX_VERSION=1.0.0       a version (default: the latest release)
#   UMLX_BIN_DIR=DIR         where it goes (default: %LOCALAPPDATA%\Programs\umlx)
#
# It adds that folder to your user PATH, unless it's there already.

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # Invoke-WebRequest is many times faster without it

$repo = "JoeriDijkstra/umlx"
$dir = if ($env:UMLX_BIN_DIR) { $env:UMLX_BIN_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\umlx" }

# Throws rather than exits: run through `iex`, an exit would close the user's terminal.
function Fail($message) { throw "umlx install: $message" }

# One build, for 64-bit Intel/AMD; Windows 11 on ARM runs it through emulation.
if (-not [Environment]::Is64BitOperatingSystem) { Fail "umlx needs 64-bit Windows" }

$version = $env:UMLX_VERSION
if (-not $version) {
  try {
    $version = (Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest").tag_name
  } catch {
    Fail "could not find the latest release (set UMLX_VERSION)"
  }
}
$version = $version.TrimStart("v")

$file = "umlx_${version}_windows_amd64.zip"
$base = "https://github.com/$repo/releases/download/v$version"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("umlx-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null

try {
  Write-Host "Downloading umlx $version for windows/amd64..."
  try {
    Invoke-WebRequest "$base/$file" -OutFile (Join-Path $tmp $file) -UseBasicParsing
  } catch {
    Fail "could not download $base/$file"
  }

  # Check it against the release's checksums.
  # Through a file: GitHub serves it as binary, so .Content would be bytes, not text.
  $sums = Join-Path $tmp "checksums.txt"
  Invoke-WebRequest "$base/checksums.txt" -OutFile $sums -UseBasicParsing
  $line = Get-Content $sums | Where-Object { $_ -match "\s$([Regex]::Escape($file))\s*$" } | Select-Object -First 1
  if (-not $line) { Fail "no checksum for $file" }
  $expected = ($line -split "\s+")[0].ToLower()
  $actual = (Get-FileHash (Join-Path $tmp $file) -Algorithm SHA256).Hash.ToLower()
  if ($expected -ne $actual) { Fail "the download doesn't match its checksum" }

  Expand-Archive (Join-Path $tmp $file) -DestinationPath $tmp -Force
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  Copy-Item (Join-Path $tmp "umlx.exe") (Join-Path $dir "umlx.exe") -Force
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# The runtime unpacks on first start; check that it does.
$exe = Join-Path $dir "umlx.exe"
$installed = & $exe --version
Write-Host "Installed $installed to $exe"

$path = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not (($path -split ";") -contains $dir)) {
  $new = if ($path) { "$($path.TrimEnd(';'));$dir" } else { $dir }
  [Environment]::SetEnvironmentVariable("Path", $new, "User")
  Write-Host "Added $dir to your PATH: open a new terminal, then run: umlx"
} else {
  Write-Host "Run: umlx"
}
