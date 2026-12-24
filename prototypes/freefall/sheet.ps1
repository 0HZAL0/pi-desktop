# Only the newly created scratch workbook may receive input.
param([switch]$Triple)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class FreeFallWindow {
  [DllImport("user32.dll")]
  public static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("kernel32.dll")] static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, byte[] info, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  static IntPtr job;
  // COM launches Excel out of the worker tree. Only bind the empty, newly
  // created instance, before making it visible. No inherited job handles.
  static bool SetLimits(int flags) {
    var limits = new byte[IntPtr.Size == 8 ? 144 : 112];
    BitConverter.GetBytes(flags).CopyTo(limits,16);
    return SetInformationJobObject(job,9,limits,limits.Length);
  }
  public static void Guard(int pid, IntPtr window) {
    job = CreateJobObjectW(IntPtr.Zero,IntPtr.Zero);
    var actor = OpenProcess(0x101,false,pid);
    try {
      int owner;
      GetWindowThreadProcessId(window,out owner);
      if (owner != pid || actor == IntPtr.Zero || job == IntPtr.Zero ||
          !SetLimits(0x2000) || !AssignProcessToJobObject(job,actor))
        throw new InvalidOperationException("Cannot supervise private Excel instance");
    } finally { if (actor != IntPtr.Zero) CloseHandle(actor); }
  }
  public static void Detach() {
    if (job != IntPtr.Zero && SetLimits(0)) CloseHandle(job);
  }
}
'@
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$before = @(Get-Process EXCEL -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$app = New-Object -ComObject Excel.Application
$hwnd = $app.Hwnd
$owner = 0
$null = [FreeFallWindow]::GetWindowThreadProcessId([IntPtr]$hwnd,[ref]$owner)
if (!$owner -or $owner -in $before -or $app.Workbooks.Count) { throw 'Cannot isolate Excel' }
try {
  [FreeFallWindow]::Guard($owner,[IntPtr]$hwnd)
  $app.DisplayAlerts = $false
  $book = $app.Workbooks.Add()
  $sheet = $book.Worksheets.Item(1)
  $range = if ($Triple) { 'A1:C1' } else { 'A1' }
  $count = if ($Triple) { 3 } else { 1 }
  $sheet.Range($range).NumberFormat = '@'
  $sheet.Range($range).ColumnWidth = 36
  $caption = 'FreeFall-'+[guid]::NewGuid().ToString('N')
  $app.Caption = $caption
  $app.Visible = $true
  function Assert-Target {
    if ($app.Hwnd -ne $hwnd -or $app.Workbooks.Count -ne 1 -or $app.ActiveWorkbook.Name -ne $book.Name -or
        $app.ActiveSheet.Name -ne $sheet.Name -or $sheet.UsedRange.Address() -ne $sheet.Range($range).Address() -or
        !$app.Ready -or $app.ActiveCell.Address() -ne '$A$1') {throw 'Target changed'}
  }
  $used = $false
  while ($true) {
    Assert-Target
    $values = @(1..$count | ForEach-Object {
      $cell=$sheet.Cells.Item(1,$_)
      if($cell.HasFormula){throw 'Formula'}
      [string]$cell.Text
    })
    [Console]::WriteLine((ConvertTo-Json -InputObject @{pid=$owner;hwnd=$hwnd;values=$values} -Compress))
    $line=[Console]::ReadLine()
    if (!$line) {break}
    $r=ConvertFrom-Json -InputObject $line
    if ($r.op -eq 'read') {continue}
    Assert-Target
    if ($r.op -ne 'fill' -or $used -or $r.values.Count -ne $count -or $app.WorksheetFunction.CountA($sheet.Range($range))) {throw 'Refused'}
    $used=$true
    $data=New-Object 'object[,]' 1,$count
    for ($i=0;$i -lt $count;$i++) {
      $value=$r.values[$i]
      if ($value -isnot [string] -or $value -notmatch '^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,79}$'){throw 'Plain text only'}
      $data[0,$i]=$value
    }
    Assert-Target
    if ($Triple){$sheet.Range($range).Value2=$data}else{$sheet.Range('A1').Value2=$data[0,0]}
  }
} finally {
  if ($book) {$book.Close($false)}
  if (!$app.Workbooks.Count) {$app.Quit()} else {[FreeFallWindow]::Detach()}
  $null=[Runtime.InteropServices.Marshal]::FinalReleaseComObject($app)
}
