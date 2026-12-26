# Only the private file and process created by document.mjs are eligible.
param([int]$Launcher,[string]$Name,[switch]$Code)
$ErrorActionPreference='Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Scratch {
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr h);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)]
  public static extern IntPtr SendMessageTimeout(IntPtr h,int m,IntPtr wp,string v,int flags,int timeout,out IntPtr result);
}
'@
$ids=@($Launcher)
for($i=0;$i -lt 60;$i++) {
  if(!$Code -and $i%5 -eq 1){
    $ids+=@(Get-CimInstance Win32_Process -Filter "Name='Notepad.exe' AND ParentProcessId=$Launcher"|ForEach-Object ProcessId)
  }
  $found=@(Get-Process -Id $ids -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowTitle.Contains($Name) -and $_.MainWindowHandle -ne 0})
  if($found.Count -eq 1){break}
  Start-Sleep -Milliseconds 220
}
if($found.Count -ne 1){throw 'No scratch window'}
$p=$found[0]
$window=$p.MainWindowHandle
$created=$p.StartTime
$desc=[Windows.Automation.TreeScope]::Descendants
$trueCondition=[Windows.Automation.Condition]::TrueCondition
function Check-Window {
  $p.Refresh()
  if($p.HasExited -or $p.StartTime -ne $created -or $p.MainWindowHandle -ne $window -or
    !$p.MainWindowTitle.Contains($Name) -or ![Scratch]::IsWindowEnabled($window) -or
    [Scratch]::IsIconic($window) -or [Scratch]::GetLastActivePopup($window) -ne $window){throw 'Window changed'}
}
function Read-Editor {
  Check-Window
  $root=[Windows.Automation.AutomationElement]::FromHandle($window)
  if($root.Current.ProcessId -ne $p.Id){throw 'Invalid PID'}
  $all=$root.FindAll($desc,$trueCondition)
  $tabs=0
  $docs=@()
  foreach($el in $all) {
    $now=$el.Current
    if($now.IsPassword){continue}
    if($Code){
      $v=$el.GetCurrentPropertyValue([Windows.Automation.ValuePattern]::ValueProperty)
      foreach($s in @($now.Name,$v)){
        if($s -is [string] -and $s.Contains((-join [char[]](0x6d4b,0x8bd5,0x8d44,0x6599)))){return @{pid=$p.Id;text=$s.Trim();items=$all.Count}}
      }
    }elseif($now.ControlType -eq [Windows.Automation.ControlType]::TabItem){$tabs++}
    elseif($now.ControlType -eq [Windows.Automation.ControlType]::Document){$docs+=$el}
  }
  if(!$Code -and $tabs -le 1 -and $docs.Count -eq 1){
    $script:doc=$docs[0]
    $pattern=$doc.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
    return @{pid=$p.Id;text=$pattern.DocumentRange.GetText(512).TrimEnd();items=$all.Count}
  }
}
try{
  for($i=0;$i -lt 25;$i++){
    $s=Read-Editor
    if($s){break}
    Start-Sleep -Milliseconds 320
  }
  if(!$s){throw 'No UIA document'}
  $used=$false
  while($true){
    Check-Window
    [Console]::WriteLine((ConvertTo-Json -InputObject $s -Compress))
    $line=[Console]::ReadLine()
    if(!$line){break}
    $r=ConvertFrom-Json -InputObject $line
    $s=Read-Editor
    if(!$s){throw 'Missing document'}
    if($r.op -eq 'read'){continue}
    if($Code -or $r.op -ne 'fill' -or $used -or $s.text -or $r.text -notmatch '^[\p{L}\p{N}][\p{L}\p{N} .-]{0,78}$'){throw 'Input denied'}
    $used=$true
    Check-Window
    $v=$null
    if($doc.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$v) -and !$v.Current.IsReadOnly){
      $v.SetValue($r.text)
    }else{
      $h=$doc.Current.NativeWindowHandle
      if(!$h -or $doc.Current.ProcessId -ne $p.Id){throw 'No editor handle'}
      $result=[IntPtr]::Zero
      if(![Scratch]::SendMessageTimeout([IntPtr]$h,0xC,[IntPtr]::Zero,$r.text,34,1500,[ref]$result).ToInt64()){throw 'Text refused'}
    }
    Start-Sleep -Milliseconds 300
    $s=Read-Editor
    if(!$s -or $s.text -cne $r.text){throw 'Readback failed'}
  }
}catch{
  [Console]::WriteLine((ConvertTo-Json -InputObject @{error=$_.Exception.Message.Substring(0,[Math]::Min(100,$_.Exception.Message.Length))} -Compress))
}
