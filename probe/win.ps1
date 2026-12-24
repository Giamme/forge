# Asks a Windows how it shows the app's window: its icons, its button in the taskbar, that button's menu, and Alt+Tab.
param([string]$Exe, [string]$Out, [string]$Tag = 'now')
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class W {
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", EntryPoint="GetClassLongPtrW")] public static extern IntPtr GetClassLongPtr(IntPtr h, int i);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
}
"@
function Shot($name, $x, $y, $w, $h) {
  $b = New-Object System.Drawing.Bitmap ([int]$w), ([int]$h)
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.CopyFromScreen([int]$x, [int]$y, 0, 0, $b.Size)
  Say $name $b
}
function Say($name, $b) {
  $m = New-Object System.IO.MemoryStream
  $b.Save($m, [System.Drawing.Imaging.ImageFormat]::Png)
  $s = [Convert]::ToBase64String($m.ToArray())
  for ($i = 0; $i -lt $s.Length; $i += 4000) { "P:${Tag}-${name}:" + $s.Substring($i, [Math]::Min(4000, $s.Length - $i)) }
  "P:${Tag}-${name}:end"
}
function Bar { [System.Windows.Automation.AutomationElement]::RootElement.FindFirst('Children',
  (New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ClassNameProperty), 'Shell_TrayWnd')) }
New-Item -ItemType Directory -Force "$Out/page", "$Out/state" | Out-Null
'<!doctype html><title>Forge</title><body style="background:#f7f6f3;font:20px sans-serif;padding:60px">A page</body>' | Set-Content "$Out/page/index.html"
'http://127.0.0.1:8799/?token=probe' | Set-Content "$Out/link.txt"
$server = Start-Process python -ArgumentList '-m', 'http.server', '8799', '--bind', '127.0.0.1', '--directory', "$Out/page" -PassThru -WindowStyle Hidden
Start-Sleep 2
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
"system: $((Get-CimInstance Win32_OperatingSystem).Caption) $((Get-CimInstance Win32_OperatingSystem).Version); screen $screen; dpi $([W]::GetDpiForSystem())"
"explorer: $((Get-Process explorer -ErrorAction SilentlyContinue | Measure-Object).Count)"
$p = Start-Process $Exe -ArgumentList '--state', "$Out/state" -RedirectStandardInput "$Out/link.txt" -RedirectStandardError "$Out/err.txt" -PassThru
$h = [IntPtr]::Zero
foreach ($i in 1..90) { Start-Sleep 1; $p.Refresh(); if ($p.HasExited) { "it ended: $($p.ExitCode)"; break }; if ($p.MainWindowHandle -ne 0) { $h = $p.MainWindowHandle; if ($i -gt 4) { break } } }
Start-Sleep 4
Get-Content "$Out/err.txt" -ErrorAction SilentlyContinue | Select-Object -Last 8
$class = New-Object System.Text.StringBuilder 200; [void][W]::GetClassName($h, $class, 200)
"window: $h '$($p.MainWindowTitle)' class $class"
foreach ($q in @(@('big', 1), @('small', 0), @('small2', 2))) {
  $icon = [W]::SendMessage($h, 0x7F, [IntPtr]$q[1], [IntPtr]96)
  "WM_GETICON $($q[0]): $icon"
  if ($icon -ne [IntPtr]::Zero) { $b = [System.Drawing.Icon]::FromHandle($icon).ToBitmap(); "  $($b.Width)x$($b.Height)"; Say "icon-$($q[0])" $b }
}
foreach ($q in @(@('class', -14), @('classSmall', -34))) {
  $icon = [W]::GetClassLongPtr($h, $q[1]); "class icon $($q[0]): $icon"
  if ($icon -ne [IntPtr]::Zero) { $b = [System.Drawing.Icon]::FromHandle($icon).ToBitmap(); "  $($b.Width)x$($b.Height)"; Say "icon-$($q[0])" $b }
}
$v = (Get-Item $Exe).VersionInfo
"file says: name '$($v.ProductName)' description '$($v.FileDescription)' version '$($v.FileVersion)'"
Shot 'screen' 0 0 $screen.Width $screen.Height
$bar = Bar
if ($bar) {
  "taskbar: $($bar.Current.BoundingRectangle)"
  $button = $null
  foreach ($e in $bar.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition)) {
    "  $($e.Current.ControlType.ProgrammaticName) '$($e.Current.Name)' $($e.Current.ClassName) id '$($e.Current.AutomationId)' $($e.Current.BoundingRectangle)"
    if (-not $button -and $e.Current.Name -match 'Forge|forge') { $button = $e }
  }
  if ($button) {
    $r = $button.Current.BoundingRectangle
    $x = [int]($r.X + $r.Width / 2); $y = [int]($r.Y + $r.Height / 2)
    [void][W]::SetCursorPos($x, $y); Start-Sleep 2
    Shot 'hover' ([Math]::Max(0, $x - 260)) ($screen.Height - 320) 520 320
    [W]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep 2
    Shot 'menu' ([Math]::Max(0, $x - 260)) ($screen.Height - 320) 520 320
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
  } else { 'no button of it in the taskbar' }
} else { 'no taskbar' }
[W]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x09, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x09, 0, 2, [UIntPtr]::Zero); Start-Sleep 2
Shot 'alttab' 0 0 $screen.Width $screen.Height
[W]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero); Start-Sleep 1
Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
