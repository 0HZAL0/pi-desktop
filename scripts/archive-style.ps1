param([string]$out='style-qa')
$ErrorActionPreference='Stop'
if($out -notmatch '^[\w-]+$'){throw 'Invalid QA directory'}
$base=Join-Path $PSScriptRoot "../dist/$out"
$folder=Join-Path $base 'Pi-Desktop-2.0-QA'
$file=$folder+'.zip'
if(Test-Path -LiteralPath $file){throw "Archive exists: $file"}
$manifest=Get-Content -Raw -LiteralPath (Join-Path $base 'inventory.json') | ConvertFrom-Json
$all=@($manifest.images.file)+@('index.html')
[System.IO.Compression.ZipFile]::CreateFromDirectory($folder,$file,[IO.Compression.CompressionLevel]::Fastest,$false,[Text.Encoding]::UTF8)
$zip=[System.IO.Compression.ZipFile]::OpenRead($file)
try{
  $records=@{}
  foreach($entry in $zip.Entries){
    $key=$entry.FullName.Replace('\','/')
    if($records.ContainsKey($key)){throw "duplicate $key"}
    $records[$key]=$entry
  }
  if($records.Count -ne $all.Count){throw "count mismatch"}
  foreach ($f in $all){
    $entry=$records[$f]
    if(!$entry){throw "missing $f"}
    $stream=$entry.Open()
    try{$packed=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash}finally{$stream.Dispose()}
    $expected=(Get-FileHash -LiteralPath (Join-Path $folder $f) -Algorithm SHA256).Hash
    if($packed -ne $expected){throw "mismatch $f"}
  }
  Write-Output ("PASS verified {0} PNGs and index.html by unpacked bytes" -f $manifest.images.Count)
  Get-Item -LiteralPath $file | Select-Object FullName,Length
}finally{$zip.Dispose()}


