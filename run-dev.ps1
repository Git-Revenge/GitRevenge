# Starts the development build: installs the frontend's packages when they're missing or older
# than the lock file, then runs scripts/dev.mjs (bindings, build, Vite, the app). Closing the
# window or Ctrl+C stops it all. Arguments and the environment pass through, for example
# $env:GITREVENGE_DEV_PORT = 5180; ./run-dev.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Get-Command wails3 -ErrorAction SilentlyContinue)) {
  $version = go list -m -f '{{.Version}}' github.com/wailsapp/wails/v3
  Write-Error "wails3 isn't on the PATH. Install it with:`n  go install github.com/wailsapp/wails/v3/cmd/wails3@$version"
}

# npm writes node_modules/.package-lock.json on every install; a newer lock file means a pull
# changed the packages since.
$installed = 'frontend/node_modules/.package-lock.json'
if (-not (Test-Path $installed) -or (Get-Item 'frontend/package-lock.json').LastWriteTime -gt (Get-Item $installed).LastWriteTime) {
  Write-Host '[run-dev] installing the frontend''s packages'
  Push-Location frontend
  try {
    npm ci
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }
}

node scripts/dev.mjs @args
exit $LASTEXITCODE
