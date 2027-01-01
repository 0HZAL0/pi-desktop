param([switch]$InterruptUpgrade,[switch]$DuringCopy,[switch]$FreshInstall)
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
function Assert-PiInstallation {
    param($Build)
    $entries = @($Build.files)
    $desktop = Join-Path $install 'resources\app\desktop'
    $installed = @(Get-ChildItem -LiteralPath $desktop -File -Force -Recurse -ErrorAction Stop)
    if ($installed.Count -ne ($entries.Count - 2)) { throw 'Unexpected installed desktop file count.' }
    foreach ($file in $entries) {
        $target = Join-Path $install $file.name
        if ((Get-FileHash -LiteralPath $target).Hash -ne $file.sha256) { throw "Wrong payload $($file.name)" }
    }
    $registered = @(Get-PiTestRegistration)
    if ($registered.Count -ne 1 -or !$registered[0].UninstallString.Contains($install)) { throw 'Registration mismatch.' }
    if ($registered[0].DisplayVersion -ne $Build.version) { throw 'Unexpected registered version.' }
}
function Test-PiStartup {
    param([string]$Phase)
    $log = "$env:TEMP\pi-$Phase.log"
    $errLog = "$env:TEMP\pi-$Phase-error.log"
    # 2.1.0 resolves the picker drag fixtures relative to the process working directory.
    $appRoot = Join-Path $install 'resources\app'
    if (!(Test-Path -LiteralPath "$appRoot\desktop\ui.js" -PathType Leaf)) { throw 'Missing picker fixture.' }
    $app = Start-Process -FilePath "$install\Pi Desktop.exe" -WorkingDirectory $appRoot -ArgumentList '--smoke' -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $errLog -PassThru
    $null = $app.Handle # Keep the process handle for ExitCode on Windows PowerShell 5.1.
    if (!$app.WaitForExit(900000)) { throw "Smoke timeout $Phase" }
    $app.WaitForExit()
    $passes = @(Select-String -Path $log -Pattern '^PASS').Count
    if ($app.ExitCode -ne 0 -or $passes -lt 27) {
        throw "Smoke failed $Phase, exit $($app.ExitCode), $passes checks passed. See $errLog"
    }
    Write-Output "PASS isolated application startup $Phase ($passes checks)"
}
$recoveryLog = "$env:LOCALAPPDATA\pi-workspace-updater\recovery.log"
$install = "$env:LOCALAPPDATA\PiTestInstall\Pi Desktop"
$appProfile = "$env:APPDATA\Pi Desktop"
if ((Test-Path -LiteralPath $install) -or (Test-Path -LiteralPath $appProfile) -or (Get-PiTestRegistration)) {
    throw 'Expected a fresh guest.'
}
$manifest = Get-Content -LiteralPath "$PSScriptRoot\manifest.json" -Encoding UTF8 -Raw | ConvertFrom-Json
$supportsRecovery = $manifest[0].version -in @('2.1.0','2.2.0','2.2.1','2.2.2','2.3.0')
if ($FreshInstall -and ($InterruptUpgrade -or $DuringCopy)) { throw 'Cannot interrupt a fresh install.' }
$steps = if ($FreshInstall) { @(1) } else { @(0,1) }
foreach ($i in $steps) {
    $upgrade = $i -eq 1 -and !$FreshInstall
    Write-Output "Verifying setup $i version $($manifest[$i].version)"
    $entries = @($manifest[$i].files)
    if ($entries.Count -lt 3) { throw 'Incomplete payload manifest.' }
    $setup = "$PSScriptRoot\setup$i.exe"
    if ((Get-FileHash -LiteralPath $setup).Hash -ne $manifest[$i].sha256) { throw 'Installer changed.' }
    $setupArgs = if (!$upgrade) { @('/S',"/D=$install") } else { @('/S','--updated') }
    if ($upgrade -and $supportsRecovery) {
        # Exercise the manual (no --updated) path with an unusable cache, only inside this guest.
        $cache = Join-Path (Split-Path $recoveryLog) 'installer.exe'
        $saved = $cache + '.test-' + [guid]::NewGuid()
        [IO.File]::Move($cache,$saved)
        try {
            [IO.File]::WriteAllText($cache,'invalid test installer')
            $blocked = Start-Process -FilePath $setup -ArgumentList '/S','/currentuser',"/D=$install" -WindowStyle Hidden -Wait -PassThru
            if ($blocked.ExitCode -ne 73) { throw "Invalid installer cache was not rejected ($($blocked.ExitCode))." }
            Assert-PiInstallation -Build $manifest[0]
            Write-Output 'PASS invalid cache rejected before uninstall'
        } finally {
            [IO.File]::Delete($cache)
            [IO.File]::Move($saved,$cache)
        }
    }
    if ($upgrade -and $InterruptUpgrade) {
        # Only in the fresh disposable VM. Interrupt the exact setup process we
        # started when its predecessor's executable disappears during removal.
        $oldExe = Join-Path $install 'Pi Desktop.exe'
        if (!(Test-Path -LiteralPath $oldExe)) { throw 'Missing original executable.' }
        if ($DuringCopy) {
            # Simulate a missing shared file only inside the disposable test install.
            $shared = Join-Path $install 'resources\app\desktop\context-window.js'
            $entry = $manifest[0].files | Where-Object { $_.name -eq 'resources/app/desktop/context-window.js' }
            if ((Get-FileHash -LiteralPath $shared).Hash -ne $entry.sha256) { throw 'Unexpected shared file.' }
            Remove-Item -LiteralPath $shared
        }
        $pending = Start-Process -FilePath $setup -ArgumentList $setupArgs -WindowStyle Hidden -PassThru
        $limit = [DateTime]::UtcNow.AddMinutes(6)
        while ([IO.File]::Exists($oldExe) -and !$pending.HasExited -and [DateTime]::UtcNow -lt $limit) {
            Start-Sleep -Milliseconds 10
        }
        if ($pending.HasExited -or [IO.File]::Exists($oldExe)) { throw "Interruption point missed. Exit=$($pending.ExitCode)" }
        if ($DuringCopy) {
            $introduced = $entries | Where-Object { $_.name -notin $manifest[0].files.name } | Select-Object -First 1
            # A patch may only replace existing files. Wait for the new bytes,
            # never just the presence of a path shared with the old build.
            if (!$introduced) {
                $previous = @{}
                foreach ($file in $manifest[0].files) { $previous[$file.name] = $file.sha256 }
                $introduced = $entries | Where-Object {
                    $_.name -like 'resources/app/desktop/*.js' -and $_.sha256 -ne $previous[$_.name]
                } | Select-Object -First 1
            }
            if (!$introduced) { throw 'No new or changed desktop file to observe.' }
            $newFile = Join-Path $install $introduced.name
            $copied = $false
            while (!$pending.HasExited -and [DateTime]::UtcNow -lt $limit) {
                if ([IO.File]::Exists($newFile)) {
                    try { $copied = (Get-FileHash -LiteralPath $newFile -ErrorAction Stop).Hash -eq $introduced.sha256 }
                    catch [System.IO.IOException] { $copied = $false }
                    if ($copied) { break }
                }
                Start-Sleep -Milliseconds 10
            }
            if ($pending.HasExited -or !$copied) { throw 'Copy interruption point missed.' }
        }
        if (!(Test-Path -LiteralPath $recoveryLog) -or (Get-Content -LiteralPath $recoveryLog -Tail 1) -notmatch ' armed$') { throw 'Installer did not arm recovery.' }
        $pending.Kill()
        if (!$pending.WaitForExit(15000)) { throw 'Setup did not exit.' }
        if ($DuringCopy) { Write-Output "Interrupted setup after copying $($introduced.name). Waiting for automatic restore." }
        else { Write-Output 'Interrupted setup after removal. Waiting for automatic restore.' }
        $limit = [DateTime]::UtcNow.AddMinutes(8)
        do {
            $state = Get-Content -LiteralPath $recoveryLog -Tail 1 -ErrorAction SilentlyContinue
            if ($state -match ' restored$') { break }
            if ($state -match ' (rejected|recovery-failed|unchanged|committed)' -or [DateTime]::UtcNow -gt $limit) {
                throw "Recovery did not complete. $state"
            }
            Start-Sleep -Seconds 1
        } while ($true)
        Assert-PiInstallation -Build $manifest[0]
        Test-PiStartup -Phase 'recovered'
        if ((Get-Content -LiteralPath "$appProfile\qa-marker.txt") -ne $sentinel) { throw 'Rollback removed data.' }
        Write-Output 'PASS automatic rollback. Retrying the normal update.'
    }
    $result = Start-Process -FilePath $setup -ArgumentList $setupArgs -WindowStyle Hidden -Wait -PassThru
    if ($result.ExitCode -ne 0) { throw "Installer failed $($result.ExitCode)" }
    if ($upgrade -and $supportsRecovery -and ((Get-Content -LiteralPath $recoveryLog -Tail 1) -notmatch ' committed$')) { throw 'No update commit receipt.' }
    Assert-PiInstallation -Build $manifest[$i]
    if (!$upgrade) {
        New-Item -ItemType Directory -Force -Path $appProfile | Out-Null
        $sentinel = [guid]::NewGuid().ToString()
        Set-Content -LiteralPath "$appProfile\qa-marker.txt" -Value $sentinel
    }
    if ((Get-Content -LiteralPath "$appProfile\qa-marker.txt") -ne $sentinel) { throw 'Profile marker lost.' }
    Write-Output "PASS setup $i version $($manifest[$i].version), payload and registration"
}
$exe = "$install\Pi Desktop.exe"
if ($FreshInstall) { Test-PiStartup -Phase 'fresh' } else { Test-PiStartup -Phase 'updated' }
$remove = Start-Process -FilePath "$install\Uninstall Pi Desktop.exe" -WindowStyle Hidden -ArgumentList '/S','/currentuser' -Wait -PassThru
if ($remove.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe) -or (Get-PiTestRegistration)) { throw 'Uninstall failed.' }
if ((Get-Content -LiteralPath "$appProfile\qa-marker.txt") -ne $sentinel) { throw 'Uninstall removed user data.' }
Write-Output 'PASS isolated install, packaged smoke, uninstall and profile retention'
