# Read commands from the private pipe only. Never activate, save or close the selected app.
$ErrorActionPreference='Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text;
public class Existing {
  delegate bool Callback(IntPtr h,IntPtr p);
  [DllImport("user32")] static extern bool EnumWindows(Callback f,IntPtr p);
  [DllImport("user32")] static extern bool EnumChildWindows(IntPtr h,Callback f,IntPtr p);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetLastActivePopup(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr h,int flag);
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr h,out int pid);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr h,int[] r);
  [DllImport("user32",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
  [DllImport("user32",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
  [DllImport("user32")] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
  [DllImport("user32")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h,int m,IntPtr wp,string v,int flags,int timeout,out IntPtr result);
  [DllImport("oleacc")] static extern int AccessibleObjectFromWindow(IntPtr h,uint id,ref Guid guid,[MarshalAs(UnmanagedType.IDispatch)]out object obj);
  public static void CheckDesktop(){
    var h=OpenInputDesktop(0,false,0x100);
    if(h==IntPtr.Zero)throw new Exception("Desktop unavailable");
    CloseDesktop(h);
  }
  public static int Owner(IntPtr h){ int pid; GetWindowThreadProcessId(h,out pid); return pid; }
  [DllImport("user32")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr mode);
  public static bool Ready(IntPtr h){
    return IsWindowVisible(h)&&IsWindowEnabled(h)&&!IsIconic(h)&&(GetLastActivePopup(h)==h||!IsWindowVisible(GetLastActivePopup(h)))&&GetAncestor(h,2)==h;
  }
  public static string Name(IntPtr h){var b=new StringBuilder(256);GetClassName(h,b,256);return b.ToString();}
  public static string Title(IntPtr h){var b=new StringBuilder(1024);GetWindowText(h,b,1024);return b.ToString();}
  public static int[] Bounds(IntPtr h){var r=new int[4];if(!GetWindowRect(h,r))throw new Exception();return r;}
  public static IntPtr[] Windows(){
    var all=new List<IntPtr>();
    EnumWindows((h,p)=>{if(Ready(h))all.Add(h);return true;},IntPtr.Zero);
    return all.ToArray();
  }
  public static object Excel(IntPtr root){
    var hits=new List<IntPtr>();
    EnumChildWindows(root,(h,p)=>{
      if(IsWindowVisible(h)&&Name(h)=="EXCEL7"&&Owner(h)==Owner(root))hits.Add(h);
      return true;
    },IntPtr.Zero);
    object result;
    var iid=new Guid("00020400-0000-0000-C000-000000000046");
    if(hits.Count!=1||AccessibleObjectFromWindow(hits[0],0xfffffff0,ref iid,out result)!=0)throw new Exception("No unique Excel window");
    return result;
  }
  public static void FillEditor(IntPtr root,IntPtr h,string text){
    IntPtr size,ok;
    if(!Ready(root)||!IsWindowVisible(h)||!IsWindowEnabled(h)||GetAncestor(h,2)!=root||Owner(h)!=Owner(root)
       ||!(Name(h)=="RichEditD2DPT"||Name(h)=="Edit"||Name(h)=="RICHEDIT50W")
       ||SendMessageTimeout(h,14,IntPtr.Zero,null,34,1000,out size)==IntPtr.Zero||size!=IntPtr.Zero
       ||SendMessageTimeout(h,12,IntPtr.Zero,text,34,1500,out ok)==IntPtr.Zero||ok==IntPtr.Zero)throw new Exception("Editor refused");
  }
}
"@
$null=[Existing]::SetThreadDpiAwarenessContext([IntPtr](-4))
function Reply($data){[Console]::WriteLine((ConvertTo-Json -InputObject $data -Depth 5 -Compress))}
function WindowInfo([IntPtr]$h){
  if(![Existing]::Ready($h)){return}
  $cls=[Existing]::Name($h)
  if($cls -notin 'XLMAIN','Notepad','Chrome_WidgetWin_1'){return}
  $p=Get-Process -Id ([Existing]::Owner($h)) -ErrorAction SilentlyContinue
  if(!$p -or !$p.Path){return}
  $kind=switch($p.ProcessName){
    'EXCEL' {if($cls -eq 'XLMAIN' -and $p.Path -match '\\Microsoft Office\\(root\\)?Office\d+\\EXCEL.EXE$'){'excel'}}
    'Notepad' {if($cls -eq 'Notepad' -and $p.Path -match '\\(System32|Windows|WindowsApps\\Microsoft.WindowsNotepad_[^\\]+\\Notepad)\\notepad.exe$'){'notepad'}}
    'msedge' {if($cls -eq 'Chrome_WidgetWin_1' -and $p.Path -like '*\Microsoft\Edge\Application\msedge.exe'){'edge'}}
    'Code' {if($cls -eq 'Chrome_WidgetWin_1' -and $p.Path -like '*\Microsoft VS Code\Code.exe'){'code'}}
    'chrome' {if($cls -eq 'Chrome_WidgetWin_1' -and $p.Path -like '*\Google\Chrome\Application\chrome.exe'){'chrome'}}
  }
  if(!$kind){return}
  $roots=@($env:ProgramFiles,${env:ProgramFiles(x86)},$env:SystemRoot)
  if($kind -in 'chrome','code'){$roots+= $env:LOCALAPPDATA}
  if(!($roots | Where-Object {$_ -and $p.Path.StartsWith($_+'\',[StringComparison]::OrdinalIgnoreCase)})){return}
  $title=[Existing]::Title($h)
  if(!$title){return}
  return @{kind=$kind;pid=$p.Id;created=$p.StartTime.ToFileTimeUtc().ToString();window=$h.ToInt64();title=$title;bounds=[Existing]::Bounds($h)}
}
function Guard([bool]$changed=$false){
  [Existing]::CheckDesktop()
  $now=WindowInfo $hw
  if(!$now){throw 'Window hidden'}
  if(($now.bounds -join ',') -ne ($w.bounds -join ',')){throw 'Window moved'}
  if($now.kind -ne $w.kind -or $now.pid -ne $w.pid -or $now.created -ne $w.created -or
    (!$changed -and $now.title -cne $w.title)){throw 'Window changed'}
}
function Elements($parent,$type){
  $cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,$type)
  $parent.FindAll([Windows.Automation.TreeScope]::Descendants,$cond) | Where-Object {!$_.Current.IsOffscreen}
}
function Id($el){return ($el.GetRuntimeId() -join '.')}
function Document {
  $root=[Windows.Automation.AutomationElement]::FromHandle($hw)
  if($root.Current.ProcessId -ne $w.pid){throw 'Invalid root'}
  if($w.kind -eq 'code'){
    $editors=@(Elements $root ([Windows.Automation.ControlType]::Edit) | Where-Object {
      $_.Current.ClassName -eq 'native-edit-context' -and !$_.Current.IsPassword -and $_.Current.IsEnabled
    })
    if($editors.Count -ne 1){throw 'No unique visible editor'}
    return $editors[0]
  }
  $docs=@(Elements $root ([Windows.Automation.ControlType]::Document))
  if($docs.Count -ne 1 -or $docs[0].Current.IsPassword -or !$docs[0].Current.IsEnabled){throw 'No unique visible document'}
  if($w.kind -eq 'notepad'){
    if(@(Elements $root ([Windows.Automation.ControlType]::TabItem)).Count -gt 1){throw 'Multiple Notepad tabs'}
  }
  return $docs[0]
}
function ReadNotepad([int]$limit){
  # Retry only transient accessibility reads, never rebind or replay a write.
  for($attempt=0;$attempt -lt 4;$attempt++){
    Guard
    try{
      $current=Document
      if((Id $current) -ne $docId){throw 'Document changed'}
      $value=$current.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText($limit)
      if($value -isnot [string]){throw 'Missing document text'}
    }catch{
      $ex=$_.Exception.GetBaseException()
      if($attempt -eq 3 -or !($ex -is [Windows.Automation.ElementNotAvailableException] -or
        $ex -is [Runtime.InteropServices.COMException] -or $ex -is [System.InvalidOperationException] -or
        $ex.Message -eq 'No unique visible document')){throw}
      Start-Sleep -Milliseconds (120*($attempt+1))
      continue
    }
    Guard
    return $value
  }
}
function BrowserUrl($doc){
  $url=$doc.GetCurrentPropertyValue([Windows.Automation.ValuePattern]::ValueProperty)
  if($url -isnot [string] -or $url -notmatch '^https://[^/?#@]+(?:/|$)' -or ([uri]$url).UserInfo){throw 'HTTPS document required'}
  return $url
}
function Field($doc){
  foreach($el in @(Elements $doc ([Windows.Automation.ControlType]::Edit))){
    $c=$el.Current
    $pattern=$null
    if($c.IsPassword -or !$c.IsEnabled -or !$c.Name -or $c.Name -match '(?i)pass(word|code)|secret|otp|card|credit|token|pin\b|security code|\u5bc6\u7801|\u9a8c\u8bc1\u7801|\u53e3\u4ee4|\u5361\u53f7'){continue}
    if($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -and !$pattern.Current.IsReadOnly){$el}
  }
}
function FieldChoices($doc){
  # UI Automation elements are live. Pin the same values used for the picker.
  Field $doc | ForEach-Object {
    $name=$_.Current.Name
    $runtimeId=Id $_
    if($name -and $runtimeId){[pscustomobject]@{name=$name;runtimeId=$runtimeId}}
  } | Group-Object name | Where-Object Count -eq 1 | ForEach-Object {$_.Group[0]} | Select-Object -First 30
}
function BoundField($doc,$choice){
  $match=@(Field $doc | Where-Object {$_.Current.Name -eq $choice.name})
  if($match.Count -ne 1 -or (Id $match[0]) -ne $choice.runtimeId -or $match[0].Current.Name -cne $choice.name){throw 'Field changed'}
  return $match[0]
}
# Keep the user's selection pinned. Appending changes only our output range.
function AppendAnchor {
  $bottom=0
  for($i=0;$i -lt $cols;$i++){
    $last=$sheet.Cells.Item($sheet.Rows.Count,($firstColumn+$i))
    if($view.Application.WorksheetFunction.CountA($last)){throw 'No room to append'}
    $cell=$last.End(-4162)
    if($view.Application.WorksheetFunction.CountA($cell)){$bottom=[Math]::Max($bottom,[int]$cell.Row)}
  }
  if(!$bottom -or $bottom -lt $selection.Row -or ($bottom+$rows) -gt $sheet.Rows.Count){throw 'Select columns with existing data'}
  $lastRow=$sheet.Cells.Item($bottom,$firstColumn).Resize(1,$cols)
  $values=@(for($i=1;$i -le $cols;$i++){
    $cell=$lastRow.Cells.Item(1,$i)
    @([string]$cell.Formula,[string]$cell.Value2)
  })
  return @{row=$bottom;signature=(ConvertTo-Json -InputObject $values -Compress)}
}
function ExcelCheck {
  if($view.Hwnd -ne $hw.ToInt64() -or !$view.Application.Ready -or $view.SelectedSheets.Count -ne 1 -or
    $view.ActiveSheet.Name -cne $sheet.Name -or $sheet.Name -cne $sheetName -or $sheet.Parent.FullName -cne $bookName -or
    $view.Selection.Address() -cne $address -or $view.RangeSelection.Address() -cne $address -or $view.RangeSelection.Areas.Count -ne 1 -or
    $range.Worksheet.Name -cne $sheetName -or $sheet.ProtectContents -or $sheet.Parent.ReadOnly -or $sheet.Parent.HasVBProject -or $sheet.Parent.AutoSaveOn -or
    $sheet.ListObjects.Count -or $sheet.PivotTables().Count -or $range.MergeCells -or
    $null -eq $range.MergeCells -or $range.EntireRow.Hidden -ne $false -or $range.EntireColumn.Hidden -ne $false){throw 'Unsafe or changed Excel selection'}
  if($append){
    if($sheet.FilterMode -or $selection.Address() -cne $address -or $range.Address() -cne $pinned){throw 'Append selection changed'}
    if(!$wrote){
      $anchor=AppendAnchor
      if($anchor.row -ne $append.row -or $anchor.signature -cne $append.signature){throw 'Append selection changed'}
    }
  }
}
function Preview {
  Guard
  if($w.kind -eq 'excel'){
    ExcelCheck
    $lines=@(for($i=1;$i -le $rows;$i++){
      $cells=@(for($j=1;$j -le $cols;$j++){[string]$range.Cells.Item($i,$j).Text})
      $cells -join " | "
    })
    $text=$lines -join [Environment]::NewLine
    ExcelCheck
  }elseif($w.kind -eq 'notepad'){
    $text=ReadNotepad 2001
  }else{
    $current=Document
    if((Id $current) -ne $docId){throw 'Document changed'}
    if($w.kind -eq 'code'){
      $text=$current.GetCurrentPropertyValue([Windows.Automation.ValuePattern]::ValueProperty)
      if($text -isnot [string]){throw 'No visible editor text'}
    }else{
      if((BrowserUrl $current) -cne $url){throw 'Page changed'}
      $lines=@(Elements $current ([Windows.Automation.ControlType]::Text) | Where-Object {!$_.Current.IsPassword} | Select-Object -First 100 | ForEach-Object {$_.Current.Name})
      $text=$lines -join [Environment]::NewLine
      if((BrowserUrl $current) -cne $url){throw 'Page changed'}
    }
    if((Id (Document)) -ne $docId){throw 'Document changed'}
  }
  Guard
  $truncated=$text.Length -gt 2000
  if($truncated){$text=$text.Substring(0,2000)+'...'}
  Reply @{preview=[string]$text;truncated=$truncated}
}
function State([switch]$forWrite) {
  Guard
  if($w.kind -eq 'excel'){
    ExcelCheck
    $empty=($view.Application.WorksheetFunction.CountA($range) -eq 0)
    return @{empty=$empty;length=($rows*$cols);rows=$rows;cols=$cols}
  }
  if($w.kind -eq 'notepad'){
    $content=ReadNotepad 100001
    return @{empty=($content.Length -eq 0);length=$content.Length}
  }
  $current=Document
  if((Id $current) -ne $docId){throw 'Document changed'}
  if((BrowserUrl $current) -cne $url){throw 'Page changed'}
  $control=BoundField $current $field
  $pattern=$control.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
  if($forWrite){return $pattern}
  $content=$pattern.Current.Value
  return @{empty=($content.Length -eq 0);length=$content.Length}
}
try {
  $cmd=ConvertFrom-Json -InputObject ([Console]::ReadLine())
  if($cmd.op -eq 'list'){
    $list=@(foreach($h in [Existing]::Windows()){try{WindowInfo $h}catch{continue}})
    Reply @{windows=$list}
    exit
  }
  if($cmd.op -ne 'bind'){throw 'Unknown command'}
  $w=$cmd.choice
  $hw=[IntPtr][long]$w.window
  Guard
  $fields=@()
  if($w.kind -eq 'excel'){
    $view=[Existing]::Excel($hw)
    $sheet=$view.ActiveSheet
    $append=$null
    $wrote=$false
    $range=$selection=$view.RangeSelection
    $sheetName=$sheet.Name
    $bookName=$sheet.Parent.FullName
    $address=$range.Address()
    $rows=$range.Rows.Count
    $cols=$range.Columns.Count
    if($rows -lt 1 -or $cols -lt 1 -or $rows -gt 10 -or $cols -gt 10){throw 'Select at most 10 by 10 cells'}
    ExcelCheck
    $label=$sheetName+' ! '+$address
  }else{
    # Accessibility trees can take a moment to appear. Never retry a write.
    for($i=0;$i -lt 8;$i++){
      Guard
      try{$doc=Document;break}catch{if($i -eq 7){throw};Start-Sleep -Milliseconds 200}
    }
    $docId=Id $doc
    if($w.kind -eq 'notepad'){
      $label='Notepad'
      # Require the editor and its text provider to survive startup.
      Start-Sleep -Milliseconds 220
      $null=ReadNotepad 1
    }
    elseif($w.kind -eq 'code'){$label='VS Code (read only)'}
    else{
      $url=BrowserUrl $doc
      $label=([uri]$url).GetLeftPart([UriPartial]::Authority)
      $fields=@(FieldChoices $doc)
    }
  }
  Reply @{label=$label;rows=$rows;cols=$cols;fields=@($fields|ForEach-Object {$_.name})}
  $cmd=ConvertFrom-Json -InputObject ([Console]::ReadLine())
  if($cmd.op -eq 'append' -and $w.kind -eq 'excel'){
    Guard
    ExcelCheck
    if($cmd.rows -notin (1..10) -or $sheet.FilterMode){throw 'Invalid append range'}
    $rows=[int]$cmd.rows
    $firstColumn=[int]$selection.Column
    $append=AppendAnchor
    $range=$sheet.Cells.Item(($append.row+1),$firstColumn).Resize($rows,$cols)
    $pinned=$range.Address()
    ExcelCheck
    if($view.Application.WorksheetFunction.CountA($range)){throw 'Target must be empty'}
    Reply @{label=($sheetName+' ! '+$pinned);rows=$rows;cols=$cols;append=$true}
    $cmd=ConvertFrom-Json -InputObject ([Console]::ReadLine())
    if($cmd.op -ne 'select'){throw 'Append requires selection'}
  }
  while($cmd.op -in 'snapshot','probe'){
    if($cmd.op -eq 'probe'){
      if($w.kind -notin 'excel','notepad'){throw 'No document probe'}
      Reply (State)
    }else{Preview}
    $line=[Console]::ReadLine()
    if(!$line){exit}
    $cmd=ConvertFrom-Json -InputObject $line
  }
  if($cmd.op -eq 'preview'){Preview;exit}
  if($cmd.op -ne 'select' -or $w.kind -eq 'code'){throw 'No control'}
  if($w.kind -in 'edge','chrome'){
    if($cmd.index -lt 0 -or $cmd.index -ge $fields.Count){throw 'Field unavailable'}
    $field=$fields[$cmd.index]
  }
  while($true){
    $state=State
    Reply $state
    $line=[Console]::ReadLine()
    if(!$line){break}
    $cmd=ConvertFrom-Json -InputObject $line
    if($cmd.op -eq 'read'){continue}
    if($cmd.op -ne 'fill' -or !(State).empty){throw 'Target must be empty'}
    $text=$cmd.text
    if($text -isnot [string] -or !$text.Trim() -or $text.Length -gt 180 -or $text -match '\p{Cc}'){throw 'Invalid input'}
    Guard
    if($w.kind -eq 'excel'){
      $lines=$text.Split(';')
      if($lines.Count -ne $rows){throw 'Wrong row count'}
      $data=New-Object 'object[,]' $rows,$cols
      for($i=0;$i -lt $rows;$i++){
        $cells=$lines[$i].Split('|')
        if($cells.Count -ne $cols){throw 'Wrong column count'}
        for($j=0;$j -lt $cols;$j++){
          if($cells[$j] -notmatch '^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,79}$'){throw 'Plain text only'}
          $data[$i,$j]="'"+$cells[$j]
        }
      }
      ExcelCheck
      if($view.Application.WorksheetFunction.CountA($range)){throw 'Selection changed'}
      if($rows*$cols -eq 1){$range.Value2=$data[0,0]}else{$range.Value2=$data}
      $wrote=$true
      ExcelCheck
      for($i=0;$i -lt $rows;$i++){for($j=0;$j -lt $cols;$j++){
        $cell=$range.Cells.Item(($i+1),($j+1))
        if($cell.HasFormula -or [string]$cell.Value2 -cne $data[$i,$j].Substring(1)){throw 'Readback failed'}
      }}
    }elseif($w.kind -eq 'notepad'){
      $h=[IntPtr]$doc.Current.NativeWindowHandle
      if(!$h -or !(State).empty){throw 'Missing blank Notepad control'}
      [Existing]::FillEditor($hw,$h,$text)
      Start-Sleep -Milliseconds 220
      Guard $true
      $after=Document
      if((Id $after) -ne $docId -or $after.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern).DocumentRange.GetText(512) -cne $text){throw 'Readback failed'}
    }else{
      Guard
      $vp=State -forWrite
      if($vp.Current.Value -or $vp.Current.IsReadOnly){throw 'Field changed'}
      $vp.SetValue($text)
      Start-Sleep -Milliseconds 250
      $null=State
      if($vp.Current.Value -cne $text){throw 'Readback failed'}
    }
    Reply @{verified=$true;released=$true}
    break
  }
}catch{
  $reason=$_.Exception.Message
  if($reason -notmatch '^[a-zA-Z0-9 ]{3,65}$'){$reason='Window unavailable at '+$_.InvocationInfo.ScriptLineNumber}
  Reply @{error=$reason}
}
