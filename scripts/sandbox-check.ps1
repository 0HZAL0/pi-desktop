# Run exclusively in a fresh Windows Sandbox. Never alter the host profile.
$ErrorActionPreference = 'Stop'
if ($env:USERNAME -ne 'WDAGUtilityAccount' -or $PSScriptRoot -ne 'C:\PiCheck') {
    throw 'Run only from the packaged Windows Sandbox configuration.'
}
function Get-PiTestRegistration {
    if (!(Test-Path -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall')) { return }
    Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' |
        Get-ItemProperty | Where-Object { $_.DisplayName -match '^Pi Desktop( |$)' }
}
$install = "$env:LOCALAPPDATA\PiTestInstall\Pi Desktop"
$appProfile = "$env:APPDATA\Pi Desktop"
if ((Test-Path -LiteralPath $install) -or (Test-Path -LiteralPath $appProfile) -or (Get-PiTestRegistration)) {
    throw 'Expected a fresh guest.'
}
$manifest = Get-Content -LiteralPath "$PSScriptRoot\manifest.json" -Encoding UTF8 -Raw | ConvertFrom-Json
foreach ($i in 0,1) {
    $entries = @($manifest[$i].files)
    if ($entries.Count -lt 3) { throw 'Incomplete payload manifest.' }
    $setup = "$PSScriptRoot\setup$i.exe"
    if ((Get-FileHash -LiteralPath $setup).Hash -ne $manifest[$i].sha256) { throw 'Installer changed.' }
    $setupArgs = if ($i -eq 0) { @('/S',"/D=$install") } else { @('/S','--updated') }
    $result = Start-Process -FilePath $setup -ArgumentList $setupArgs -WindowStyle Hidden -Wait -PassThru
    if ($result.ExitCode -ne 0) { throw "Installer failed $($result.ExitCode)" }
    $desktop = Join-Path $install 'resources\app\desktop'
    $installed = @(Get-ChildItem -LiteralPath $desktop -File -Force -Recurse -ErrorAction Stop)
    if ($installed.Count -ne ($entries.Count - 2)) { throw 'Unexpected installed desktop file count.' }
    foreach ($file in $entries) {
        $target = Join-Path $install $file.name
        if ((Get-FileHash -LiteralPath $target).Hash -ne $file.sha256) { throw "Wrong payload $($file.name)" }
    }
    $registered = @(Get-PiTestRegistration)
    if ($registered.Count -ne 1 -or !$registered[0].UninstallString.Contains($install)) { throw 'Registration mismatch.' }
    if ($i -eq 0) {
        New-Item -ItemType Directory -Force -Path $appProfile | Out-Null
        $sentinel = [guid]::NewGuid().ToString()
        Set-Content -LiteralPath "$appProfile\qa-marker.txt" -Value $sentinel
    }
    if ((Get-Content -LiteralPath "$appProfile\qa-marker.txt") -ne $sentinel) { throw 'Profile marker lost.' }
    Write-Output "PASS setup $i version $($manifest[$i].version), payload and registration"
}
$exe = "$install\Pi Desktop.exe"
$app = Start-Process -FilePath $exe -ArgumentList '--smoke' -WindowStyle Hidden -RedirectStandardOutput "$env:TEMP\pi-smoke.log" -PassThru -Wait
if ($app.ExitCode -ne 0 -or @(Select-String -Path "$env:TEMP\pi-smoke.log" -Pattern '^PASS').Count -lt 27) { throw 'Smoke failed.' }
$remove = Start-Process -FilePath "$install\Uninstall Pi Desktop.exe" -WindowStyle Hidden -ArgumentList '/S','/currentuser' -Wait -PassThru
if ($remove.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe) -or (Get-PiTestRegistration)) { throw 'Uninstall failed.' }
if ((Get-Content -LiteralPath "$appProfile\qa-marker.txt") -ne $sentinel) { throw 'Uninstall removed user data.' }
Write-Output 'PASS isolated install, update, packaged smoke, uninstall and profile retention'
