# Asks a Windows for the menu of the window under the right button on its title bar, and picks from it.
param([string]$Exe, [string]$Fake, [string]$Out, [string]$Tag = 'bar')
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
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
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
<!doctype html><title>Forge</title><body style="margin:0;background:#f7f6f3;font:20px sans-serif"><div id="root"><header style="height:60px;background:#ddd;padding:10px">Title bar</header><main style="padding:40px;height:300px">A page</main></div>
<script>
document.querySelector('header').addEventListener('contextmenu', (e) => { e.preventDefault(); document.querySelector('main').append(' asked '); window._wails.invoke('wails:event:emit:forge:window:menu') })
document.querySelector('main').addEventListener('click', () => document.querySelector('main').append(' clicked '))
</script>
'@ | Set-Content -Encoding utf8 "$Out/page/index.html"
'{"width":760,"height":480}' | Set-Content -Encoding ascii "$Out/state/window-size.json"
$server = Start-Process python -ArgumentList '-m', 'http.server', '8799', '--bind', '127.0.0.1', '--directory', "$Out/page" -PassThru -WindowStyle Hidden
Start-Sleep 2
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
& $Fake open
$w = UntilWindow
$h = $w.MainWindowHandle
function How($when) { $r = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$r); "$when at $($r.L),$($r.T) $($r.Rt - $r.L) x $($r.B - $r.T); maximised $([W]::IsZoomed($h)); minimised $([W]::IsIconic($h))" }
function OnBar { $r = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$r); Press ($r.L + 300) ($r.T + 40) -Right; Start-Sleep 2 }
How 'open'
OnBar
Shot 'normal' 0 0 $screen.Width $screen.Height
[System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
$r = New-Object W+R; [void][W]::GetWindowRect($h, [ref]$r); Press ($r.L + 300) ($r.T + 200); Start-Sleep 1
OnBar; [System.Windows.Forms.SendKeys]::SendWait('x'); Start-Sleep 2
How 'after Maximise'
OnBar
Shot 'maximised' 0 0 $screen.Width $screen.Height
[System.Windows.Forms.SendKeys]::SendWait('r'); Start-Sleep 2
How 'after Restore'
OnBar; [System.Windows.Forms.SendKeys]::SendWait('n'); Start-Sleep 2
How 'after Minimise'
[void][W]::ShowWindow($h, 9); Start-Sleep 2
How 'back'
OnBar; [System.Windows.Forms.SendKeys]::SendWait('m'); Start-Sleep 1; [System.Windows.Forms.SendKeys]::SendWait('{LEFT}{LEFT}{LEFT}{LEFT}{ENTER}'); Start-Sleep 1
How 'after Move and four keys to the left'
Shot 'moved' 0 0 $screen.Width $screen.Height
OnBar; [System.Windows.Forms.SendKeys]::SendWait('c'); Start-Sleep 3
"windows after Close: $((Windows | Measure-Object).Count)"
"log:"; Get-Content "$Out/state/window.log" -ErrorAction SilentlyContinue | Select-Object -Last 8
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
