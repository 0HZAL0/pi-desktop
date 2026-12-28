# Host-only fixture. COM creates an empty workbook and verifies it. Data entry goes via Cua.
param([switch]$Table)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class CuWindow {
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
$previous = @(Get-Process EXCEL -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$app = New-Object -ComObject Excel.Application
$owner = 0
$null = [CuWindow]::GetWindowThreadProcessId([IntPtr]$app.Hwnd,[ref]$owner)
if (!$owner -or $owner -in $previous -or $app.Workbooks.Count) { throw 'Cannot bind isolated Excel' }
try {
  [CuWindow]::Guard($owner,[IntPtr]$app.Hwnd)
  $app.DisplayAlerts = $false
  $book = $app.Workbooks.Add()
  $sheet = $book.Worksheets.Item(1)
  $addresses = @('A1','B1','A2','B2')
  # Single-cell transfers are literal text too. Preserve trailing zeros in prices.
  if (!$Table) { $sheet.Range('A1').NumberFormat = '@' }
  if ($Table) {
    $sheet.Range('A1:B2').NumberFormat = '@'
    $sheet.Range('A1:B2').ColumnWidth = 30
    $copy = Join-Path ([IO.Path]::GetTempPath()) ('PiCU-' + [guid]::NewGuid().ToString('N') + '.xlsx')
  }
  $app.Caption = 'PiCU-' + [guid]::NewGuid().ToString('N')
  $app.Visible = $true
  while ($true) {
    if ($app.Workbooks.Count -ne 1 -or $app.ActiveWorkbook.Name -ne $book.Name -or $app.ActiveSheet.Name -ne $sheet.Name) { throw 'Target changed' }
    $state = @{pid=$owner;windowId=$app.Hwnd;caption=$app.Caption;address=$app.ActiveCell.Address();value=$sheet.Range('A1').Text;cells=$sheet.UsedRange.Count}
    try {
      $cell = $app.ActiveCell
      $view = $app.ActiveWindow
      $state.x = $view.PointsToScreenPixelsX([int]($cell.Left + $cell.Width / 2))
      $state.y = $view.PointsToScreenPixelsY([int]($cell.Top + $cell.Height / 2))
    } catch { $state.x=$null; $state.y=$null }
    if ($Table) {
      $state.values = @($addresses | ForEach-Object { [string]$sheet.Range($_).Text })
      $state.saved = $stored
    }
    [Console]::WriteLine(($state | ConvertTo-Json -Compress))
    $cmd = [Console]::ReadLine()
    if ($Table -and $cmd -eq 'verify' -and !$stored -and $state.cells -eq 4) {
      $book.SaveCopyAs($copy)
      $testBook = $app.Workbooks.Open($copy,0,$true)
      try {
        $testSheet = $testBook.Worksheets.Item(1)
        if ($testSheet.UsedRange.Count -ne 4) { throw 'Unexpected cells' }
        $stored = @($addresses | ForEach-Object {
          $cell = $testSheet.Range($_)
          if ($cell.HasFormula) { throw 'Unexpected formula' }
          [string]$cell.Text
        })
      } finally { $testBook.Close($false) }
    } elseif ($cmd -ne 'read') { break }
  }
} finally {
  if ($book) { $book.Close($false) }
  $app.DisplayAlerts = $true
  if (!$app.Workbooks.Count) { $app.Quit() }
  else {
    [CuWindow]::Detach()
  }
  $null = [System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($app)
  if ($copy -and [System.IO.File]::Exists($copy)) { [System.IO.File]::Delete($copy) }
}
