# No command lines, arguments or shell verbs from the model.
param([string]$Mode)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
if($Mode -eq 'identity'){
  foreach($number in ($env:PI_CU_IDS -split ',')){
    try{
      $p=Get-Process -Id ([int]$number)
      if($p.Path){[Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{pid=$p.Id;exe=$p.Path}))}
    }catch{}
  }
  exit
}
$folder=(New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder')
if(!$folder){throw 'Missing AppsFolder'}
function Read-Application($item){
  $package=$item.ExtendedProperty('System.AppUserModel.PackageInstallPath')
  if($package){
    $id=$item.Path
    if($id -notmatch '^[\w.-]+![\w.-]+$' -or $package -notmatch '^[A-Za-z]:\\'){return}
    $appId=$id.Split('!')[1]
    $manifest=[xml][IO.File]::ReadAllText((Join-Path $package 'AppxManifest.xml'))
    $app=$manifest.Package.Applications.Application | Where-Object { $_.Id -eq $appId }
    if(!$app.Executable -or $app.Executable -match '[:$]' -or $app.Executable.Contains('..')){return}
    return @{name=$item.Name;exe=(Join-Path $package $app.Executable);package=$id}
  }
  $target=$item.ExtendedProperty('System.Link.TargetParsingPath')
  if($target -and !$item.ExtendedProperty('System.Link.Arguments')){
    return @{name=$item.Name;exe=$target}
  }
}
if($Mode -eq 'activate'){
  foreach($item in $folder.Items()){
    if($item.Path -ne $env:PI_CU_PACKAGE){continue}
    $app=Read-Application $item
    if($app.package -and $app.exe -eq $env:PI_CU_EXE){
      $item.InvokeVerb('open')
      exit
    }
  }
  throw 'Package registration changed'
}
if($Mode -ne 'list'){throw 'Unknown operation'}
$startNames=@{}
try{
  foreach($entry in (Get-StartApps -ErrorAction Stop)){
    if($entry.AppID -and $entry.Name){$startNames[$entry.AppID]=$entry.Name}
  }
}catch{}
$apps=@(
  foreach($item in $folder.Items()){
    try{
      $app=Read-Application $item
      if($app){
        $app.startMenu=$true
        $app
        $alias=$startNames[$item.Path]
        if($alias -and $alias -ne $app.name){$other=$app.Clone();$other.name=$alias;$other}
      }
    }catch{}
  }
  $links=New-Object -ComObject WScript.Shell
  foreach($area in 'Programs','CommonPrograms'){
    $root=[Environment]::GetFolderPath($area)
    if(!$root){continue}
    foreach($shortcut in (Get-ChildItem -LiteralPath $root -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue)){
      try{
        $link=$links.CreateShortcut($shortcut.FullName)
        if(!$link.Arguments -and $link.TargetPath -match '^[A-Za-z]:\\.+\.exe$'){
          @{name=$shortcut.BaseName;exe=$link.TargetPath;startMenu=$true}
        }
      }catch{}
    }
  }
  foreach($base in 'HKCU:\Software','HKLM:\Software','HKLM:\Software\WOW6432Node'){
    $key=$base+'\Microsoft\Windows\CurrentVersion\App Paths'
    foreach($entry in (Get-ChildItem -LiteralPath $key -ErrorAction SilentlyContinue)){
      try{
        $exe=$entry.GetValue('').Trim('"')
        if($exe -match '^[A-Za-z]:\\.+\.exe$' -and [IO.Path]::GetFileName($exe) -eq $entry.PSChildName){
          @{name=[IO.Path]::GetFileNameWithoutExtension($exe);exe=$exe}
        }
      }catch{}
    }
  }
)
[Console]::WriteLine((ConvertTo-Json -Compress -InputObject $apps))
