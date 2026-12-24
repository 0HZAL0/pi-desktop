# No command lines, arguments or shell verbs from the model.
param([string]$Mode)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
if($Mode -eq 'identity'){
  # Get-Process.Path can be empty for an elevated GUI even though Windows
  # permits PROCESS_QUERY_LIMITED_INFORMATION for that process.
  Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class PiImagePath {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int rights,bool inherit,int id);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]
  static extern bool QueryFullProcessImageName(IntPtr h,uint flags,StringBuilder name,ref int length);
  public static string Read(int id) {
    var h=OpenProcess(0x1000,false,id);
    if(h==IntPtr.Zero)return null;
    try {
      var name=new StringBuilder(32768);
      int size=name.Capacity;
      return QueryFullProcessImageName(h,0,name,ref size)?name.ToString():null;
    } finally {CloseHandle(h);}
  }
}
'@
  function Test-Companion($entry,$exe){
    if(!$entry -or !$exe -or $entry -ieq $exe){return $false}
    $root=[IO.Path]::GetDirectoryName($entry)
    $dir=[IO.Path]::GetDirectoryName($exe)
    if($dir -ine $root -and ([IO.Path]::GetDirectoryName($dir) -ine $root -or
        [IO.Path]::GetFileName($dir) -notmatch '^v?\d+(?:\.\d+){1,4}$')){return $false}
    $product=[Diagnostics.FileVersionInfo]::GetVersionInfo($entry).ProductName
    if(!$product -or $product -ine [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductName){return $false}
    $a=Get-AuthenticodeSignature -LiteralPath $entry
    $b=Get-AuthenticodeSignature -LiteralPath $exe
    return $a.Status -eq 'Valid' -and $b.Status -eq 'Valid' -and $a.SignerCertificate.Thumbprint -eq $b.SignerCertificate.Thumbprint
  }
  foreach($number in ($env:PI_CU_IDS -split ',')){
    try{
      $exe=[PiImagePath]::Read([int]$number)
      if(!$exe){continue}
      $companion=Test-Companion $env:PI_CU_EXE $exe
      [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{pid=[int]$number;exe=$exe;companion=$companion}))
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
