# Run as the Windows user who owns the signing key and GitHub credentials.
$ErrorActionPreference = 'Stop'
$name = 'Pi Desktop Plugin Market Renewal'
$root = Join-Path $env:USERPROFILE '.pi-desktop-release'
$store = Join-Path $root 'plugin-signing.dpapi'
$legacy = Join-Path $env:LOCALAPPDATA 'Pi Desktop Release\plugin-signing.dpapi'
if (!(Test-Path -LiteralPath $store) -and (Test-Path -LiteralPath $legacy)) {
    $null = New-Item -ItemType Directory -Path $root -Force
    [IO.File]::Copy($legacy,$store,$false)
}
$runtime = Join-Path $root 'renewal'
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$git = Join-Path $env:ProgramFiles 'Git\cmd\git.exe'
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
foreach ($file in @($node,$git,$shell,$store)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" }
}
$existing = Get-ScheduledTask -TaskName $name -TaskPath '\' -ErrorAction SilentlyContinue
if ($existing -and $existing.Actions.WorkingDirectory -ne $runtime -and
    $existing.Actions.Arguments -notlike '*.pi-desktop-release*renew-cu-market.cjs*' -and
    $existing.Actions.Arguments -notlike '*Pi Desktop Release*renew-cu-market.cjs*') { throw 'Task name is in use' }
$null = New-Item -ItemType Directory -Path "$runtime\desktop","$runtime\scripts" -Force
foreach ($file in @('desktop\plugin-origin.json','desktop\plugin-format.cjs',
                    'scripts\renew-cu-market.cjs','scripts\market-signing-key.cjs')) {
    Copy-Item -LiteralPath (Join-Path (Split-Path -Parent $PSScriptRoot) $file) -Destination (Join-Path $runtime $file)
}
& $node (Join-Path $runtime 'scripts\renew-cu-market.cjs') --probe
if ($LASTEXITCODE -ne 0) { throw 'Signature or Git dry-run failed' }
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -Command "& (Join-Path $env:ProgramFiles ''nodejs\node.exe'') (Join-Path $env:USERPROFILE ''.pi-desktop-release\renewal\scripts\renew-cu-market.cjs''); exit $LASTEXITCODE"'
$action = New-ScheduledTaskAction -Execute $shell -Argument $arguments
$triggers = @((New-ScheduledTaskTrigger -Daily -At '10:00'), (New-ScheduledTaskTrigger -AtLogOn -User $owner))
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -RestartCount 3 -RestartInterval (New-TimeSpan -Hours 1)
$principal = New-ScheduledTaskPrincipal -UserId $owner -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -TaskPath '\' -Description 'Check signed Pi Desktop plugin catalog and renew only the existing items within 14 days of expiry.' -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Force
Start-ScheduledTask -TaskName $name -TaskPath '\'
