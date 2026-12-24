# Developer-only reference harness. Install in an isolated dev folder, never in the desktop app.
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$reference = Join-Path $root "dist\cu-comparison-260"
if (!(Test-Path -LiteralPath $reference)) {
    $null = New-Item -ItemType Directory -Path $reference
    Set-Content -LiteralPath (Join-Path $reference "package.json") -Encoding Ascii -Value '{"private":true,"dependencies":{"pi-agent-computer-use":"0.2.6"}}'
}
$package = Get-Content -LiteralPath (Join-Path $reference "package.json") -Raw | ConvertFrom-Json
if ($package.dependencies.'pi-agent-computer-use' -ne '0.2.6' -or !$package.private) { throw 'Unexpected comparison package' }
Push-Location -LiteralPath $reference
try {
    & npm.cmd install --ignore-scripts --legacy-peer-deps --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Failed to prepare comparison dependencies' }
} finally {
    Pop-Location
}
