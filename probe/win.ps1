# Asks a Windows how it shows the app's window: its icons, its button in the taskbar, that button's menu, and Alt+Tab.
param([string]$Exe, [string]$Fake, [string]$Out, [string]$Tag = 'now')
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

function Buttons { $bar = Bar; if ($bar) { foreach ($e in $bar.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition)) { if ($e.Current.ClassName -eq 'Taskbar.TaskListButtonAutomationPeer') { $e } } } }
function Ours { Buttons | Where-Object { $_.Current.Name -match 'Forge|forge' } | Select-Object -First 1 }
function Tell($when) { "taskbar $when" + ':'; foreach ($e in Buttons) { "  '$($e.Current.Name)' id '$($e.Current.AutomationId)' $($e.Current.BoundingRectangle)" } }
function Middle($e) { $r = $e.Current.BoundingRectangle; return @([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) }
function Press($x, $y, [switch]$Right) { [void][W]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 400; if ($Right) { [W]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero) } else { [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) } }
function Windows { Get-Process forge-dash-window -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } }
function UntilWindow { foreach ($i in 1..100) { Start-Sleep 1; $w = Windows; if ($w) { Start-Sleep 5; return $w } }; Write-Host "no window after 100 s: $(Get-Process forge-dash-window -ErrorAction SilentlyContinue | ForEach-Object { \"$($_.Id) $($_.Responding) $($_.CPU)\" })"; Get-Content "$Out/state/window.log" -ErrorAction SilentlyContinue | Select-Object -Last 8 | Write-Host }
function Icons($h, $when) {
  foreach ($q in @(@('big', 1), @('small', 0))) {
    $icon = [W]::SendMessage($h, 0x7F, [IntPtr]$q[1], [IntPtr]96)
    if ($icon -ne [IntPtr]::Zero) { $b = [System.Drawing.Icon]::FromHandle($icon).ToBitmap(); "icon $($q[0]) $($b.Width)x$($b.Height)"; Say "$when-$($q[0])" $b } else { "icon $($q[0]): none" }
  }
}
New-Item -ItemType Directory -Force "$Out/page", "$Out/state" | Out-Null
@'
<!doctype html><title>Forge</title><body style="background:#f7f6f3;font:20px sans-serif;padding:60px">A page
<script>
let n = 0
const tell = () => { if (!window._wails?.invoke) return setTimeout(tell, 200); window._wails.invoke('forge:menu:{"can":["app"],"shown":[],"waiting":' + [3, 12, 0][n++ % 3] + '}'); document.title = 'Forge' }
setTimeout(tell, 3000); addEventListener('keydown', (e) => e.key === 'n' && tell())
</script>
'@ | Set-Content "$Out/page/index.html"
$server = Start-Process python -ArgumentList '-m', 'http.server', '8799', '--bind', '127.0.0.1', '--directory', "$Out/page" -PassThru -WindowStyle Hidden
Start-Sleep 2
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
"system: $((Get-CimInstance Win32_OperatingSystem).Caption) $((Get-CimInstance Win32_OperatingSystem).Version); screen $screen; dpi $([W]::GetDpiForSystem())"
$v = (Get-Item $Exe).VersionInfo
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class V {
  [DllImport("version.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern uint GetFileVersionInfoSizeW(string f, out uint h);
  [DllImport("version.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool GetFileVersionInfoW(string f, uint h, uint n, byte[] d);
  [DllImport("version.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool VerQueryValueW(byte[] d, string b, out IntPtr p, out uint n);
  public static string Ask(string f) {
    uint h; uint n = GetFileVersionInfoSizeW(f, out h); string s = "size " + n + " error " + Marshal.GetLastWin32Error();
    if (n == 0) return s;
    byte[] d = new byte[n]; s += "; read " + GetFileVersionInfoW(f, 0, n, d) + " error " + Marshal.GetLastWin32Error();
    foreach (string q in new[] { "\\", "\\VarFileInfo\\Translation", "\\StringFileInfo\\040904b0\\FileDescription" }) { IntPtr p; uint m; s += "; " + q + " " + VerQueryValueW(d, q, out p, out m) + " " + m; }
    s += "; " + BitConverter.ToString(d, 0, Math.Min(120, (int)n));
    return s;
  }
}
"@
"version: $([V]::Ask($Exe))"
"file says: name '$($v.ProductName)' description '$($v.FileDescription)' version '$($v.FileVersion)' copyright '$($v.LegalCopyright)'"
$env:PROBE_WINDOW = $Exe; $env:PROBE_STATE = "$Out\state"
& $Fake open
$w = UntilWindow
"window: $($w.Id) '$($w.MainWindowTitle)'"
Get-Content "$Out/state/start.json" -ErrorAction SilentlyContinue | ForEach-Object { $_.Substring(0, [Math]::Min(200, $_.Length)) }
Icons $w.MainWindowHandle 'first'
Tell 'with the window'
$foot = $screen.Height - 320
$b = Ours; $m = Middle $b
[void][W]::SetCursorPos($m[0], $m[1]); Start-Sleep 2
Shot 'hover' ([Math]::Max(0, $m[0] - 260)) $foot 520 320
Press $m[0] $m[1] -Right; Start-Sleep 2
Shot 'menu' ([Math]::Max(0, $m[0] - 260)) $foot 520 320
[System.Windows.Forms.SendKeys]::SendWait('{DOWN}'); Start-Sleep 1; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 3
Tell 'after Pin'
[void][W]::SetCursorPos(400, 300); Start-Sleep 1
Shot 'pinned-open' ([Math]::Max(0, $m[0] - 260)) $foot 520 320
Get-ChildItem "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar" -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
  $l = (New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName); "pin: $($_.Name) -> $($l.TargetPath) | $($l.Arguments) | icon $($l.IconLocation)" }
(Windows).CloseMainWindow() | Out-Null; Start-Sleep 4
"windows after closing: $((Windows | Measure-Object).Count)"
Tell 'after closing'
Shot 'pinned-closed' ([Math]::Max(0, $m[0] - 260)) $foot 520 320
$b = Ours
if ($b) {
  $m = Middle $b; Press $m[0] $m[1]
  $w = UntilWindow
  "window from the pin: $($w.Id) '$($w.MainWindowTitle)'"
  Tell 'with the window from the pin'
  [void][W]::SetCursorPos(400, 300); Start-Sleep 1
  Shot 'from-pin' ([Math]::Max(0, $m[0] - 260)) $foot 520 320
  # A second press with Shift asks for another: the window that is there comes forward.
}
[W]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x09, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x09, 0, 2, [UIntPtr]::Zero); Start-Sleep 2
Shot 'alttab' 88 200 860 320
[W]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero); Start-Sleep 1
# What it says when the app is gone.
Get-Process forge-dash-window -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 1
Rename-Item $Fake "$Fake.gone"
Start-Process $Exe -ArgumentList '--state', "$Out\state", '--start'; Start-Sleep 4
Shot 'alert' 0 0 $screen.Width $screen.Height
Get-Process forge-dash-window -ErrorAction SilentlyContinue | Stop-Process -Force
"log:"; Get-Content "$Out/state/window.log" -ErrorAction SilentlyContinue | Select-Object -Last 8
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
