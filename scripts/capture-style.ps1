param(
  [ValidateRange(1,8)][int]$parallelism=4,
  [string]$out='style-qa',
  [string[]]$groups=@('1.12','1.10','1.7','2.0','1.9','1.5','1.6','1.8','1.4','1.11','1.13'),
  [string[]]$scales=@('1','1.25','1.5','2')
)
$ErrorActionPreference='Stop'
if($out -notmatch '^[\w-]+$'){throw 'Invalid QA directory'}
$jobs=foreach($group in $groups){
  foreach($scale in $scales){[pscustomobject]@{group=$group;scale=$scale}}
}
$previousQa=$env:PI_QA
$previousDir=$env:PI_QA_DIR
try{
  $env:PI_QA='1'
  $env:PI_QA_DIR=$out
  # The session menu closes on window blur. Run those cases one at a time.
  $results=foreach($serial in $false,$true){
    $limit=if($serial){1}else{$parallelism}
    $jobs | Where-Object {($_.group -eq '1.4') -eq $serial} | ForEach-Object -ThrottleLimit $limit -Parallel {
      $log="dist/$using:out-$($_.group)-$($_.scale).log"
      & .\node_modules\electron\dist\electron.exe scripts/review.cjs "--review=$($_.group)" --smoke --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling "--force-device-scale-factor=$($_.scale)" 2>&1 | Out-File -Encoding utf8 $log
      [pscustomobject]@{batch=$log;exitCode=$LASTEXITCODE;lastLine=Get-Content $log -Tail 1}
    }
  }
}finally{
  $env:PI_QA=$previousQa
  $env:PI_QA_DIR=$previousDir
}
$results | Format-Table -AutoSize
if(@($results).Count -ne @($jobs).Count -or ($results | Where-Object exitCode -ne 0)){throw 'Capture failed'}
