# Asks a Windows how it shows a notification of the app's page, with the window as it was and as it is, and what Alt+Space does.
param([string]$Exe, [string]$Base, [string]$Fake, [string]$Out, [string]$Tag = 'note')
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
const said = (what) => { document.title = 'Forge ' + what; fetch('/said?' + encodeURIComponent(what)).catch(() => {}) }
addEventListener('load', () => setTimeout(async () => {
  try {
    said('permission ' + Notification.permission)
    said('asked ' + await Notification.requestPermission())
    const n = new Notification('Planning needs an answer', { body: 'payments \u00b7 the first question of three', tag: 'a', icon: '/icon.png' })
    n.onshow = () => said('shown'); n.onerror = (e) => said('error ' + e.type); n.onclick = () => said('clicked'); n.onclose = () => said('closed')
  } catch (e) { said('threw ' + e) }
}, 3000))
</script>
'@ | Set-Content -Encoding utf8 "$Out/page/index.html"
Copy-Item "$PSScriptRoot/icon.png" "$Out/page/icon.png"
$server = Start-Process python -ArgumentList '-m', 'http.server', '8799', '--bind', '127.0.0.1', '--directory', "$Out/page" -PassThru -WindowStyle Hidden -RedirectStandardError "$Out/served.log"
Start-Sleep 2
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
"system: $((Get-CimInstance Win32_OperatingSystem).Caption) $((Get-CimInstance Win32_OperatingSystem).Version); screen $screen"
Get-Service WpnService, WpnUserService* | ForEach-Object { "service $($_.Name) $($_.Status)" }
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
function Toast($id, $text) {
  $x = New-Object Windows.Data.Xml.Dom.XmlDocument
  $x.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$text</text></binding></visual></toast>")
  $n = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id)
  "toast of ${id}: setting $($n.Setting)"
  $n.Show((New-Object Windows.UI.Notifications.ToastNotification $x))
}
function Corner($name) { Shot $name ($screen.Width - 520) ($screen.Height - 440) 520 440 }
function Known { 'known names:'; Get-ChildItem 'HKCU:\Software\Classes\AppUserModelId' -ErrorAction SilentlyContinue | ForEach-Object { "  $($_.PSChildName): $(($_.Property | ForEach-Object { $n = $_; "$n=" + (Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).$n }) -join ', ')" }
  'senders:'; Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings' -ErrorAction SilentlyContinue | ForEach-Object { "  $($_.PSChildName)" } }
Toast '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe' 'From PowerShell'
Start-Sleep 3
Corner 'control'
Toast 'Giamme.Nobody' 'From a name that nobody knows'
Start-Sleep 3
Corner 'nobody'
Known
Start-Sleep 5
$here = Split-Path $Fake
foreach ($which in @(@('base', $Base), @('now', $Exe))) {
  Remove-Item -Recurse -Force "$Out/state" -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force "$Out/state" | Out-Null
  Copy-Item $which[1] "$here/forge-dash-window.exe" -Force
  "== $($which[0])"
  & $Fake open
  $w = UntilWindow
  "window: $($w.Id) '$($w.MainWindowTitle)'"
  Start-Sleep 2
  Corner "$($which[0])-note"
  Start-Sleep 4
  Get-Content "$Out/served.log" | Select-String 'said' | ForEach-Object { '  ' + [uri]::UnescapeDataString($_.Line) }
  Known
  # The system's menu of the window, by its key and by the right button on the title bar.
  (New-Object -ComObject WScript.Shell).AppActivate($w.Id) | Out-Null
  Start-Sleep 1
  Press 500 300
  Start-Sleep 1
  [System.Windows.Forms.SendKeys]::SendWait('% '); Start-Sleep 2
  Shot "$($which[0])-altspace" 0 0 $screen.Width $screen.Height
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
  # The centre of notifications, with what was not looked at.
  [W]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x4E, 0, 0, [UIntPtr]::Zero); [W]::keybd_event(0x4E, 0, 2, [UIntPtr]::Zero); [W]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero); Start-Sleep 3
  Shot "$($which[0])-centre" ($screen.Width - 420) 0 420 $screen.Height
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
  Get-Process forge-dash-window -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 3
}
"log:"; Get-Content "$Out/state/window.log" -ErrorAction SilentlyContinue | Select-Object -Last 8
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
