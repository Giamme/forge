# What only a Windows can say of the app's own window: where it opens, and what becomes of files that are dropped on it.
param([string]$Root, [string]$Out)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class W {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool again);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
}
"@
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
function Shot($name) {
  $b = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  [System.Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size)
  $m = New-Object System.IO.MemoryStream
  $b.Save($m, [System.Drawing.Imaging.ImageFormat]::Png)
  $s = [Convert]::ToBase64String($m.ToArray())
  for ($i = 0; $i -lt $s.Length; $i += 4000) { "P:win-${name}:" + $s.Substring($i, [Math]::Min(4000, $s.Length - $i)) }
  "P:win-${name}:end"
}
function To($x, $y) { [void][W]::SetCursorPos($x, $y); [W]::mouse_event(0x8001, [int]($x * 65535 / ($screen.Width - 1)), [int]($y * 65535 / ($screen.Height - 1)), 0, [UIntPtr]::Zero) }
function Press($x, $y) { To $x $y; Start-Sleep -Milliseconds 300; [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 400 }
# Pull drags from one place to another; Middle is done before the button is let go
function Pull($x1, $y1, $x2, $y2, [scriptblock]$Middle) {
  To $x1 $y1; Start-Sleep -Milliseconds 400; [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 300
  foreach ($i in 1..25) { To ([int]($x1 + ($x2 - $x1) * $i / 25)) ([int]($y1 + ($y2 - $y1) * $i / 25)); Start-Sleep -Milliseconds 30 }
  foreach ($i in 1..6) { To ($x2 + $i % 2) $y2; Start-Sleep -Milliseconds 100 }
  if ($Middle) { & $Middle }
  [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 1200
}
function Words($text) { [System.Windows.Forms.SendKeys]::SendWait(($text -replace '([+^%~(){}\[\]])', '{$1}')); Start-Sleep -Milliseconds 500 }
function Key($keys) { [System.Windows.Forms.SendKeys]::SendWait($keys); Start-Sleep -Milliseconds 800 }
function Front { $s = New-Object System.Text.StringBuilder 200; [void][W]::GetWindowText([W]::GetForegroundWindow(), $s, 200); $s.ToString() }

foreach ($n in 'state', 'config', 'data', 'cache') { [Environment]::SetEnvironmentVariable("XDG_$($n.ToUpper())_HOME", "$Out\$n") }
$env:FORGE_DASH_FORGE = $Root; $env:FORGE_DASH_CHROME = "$Out\no-chrome"; $env:FORGE_DASH_BROWSER = ''
$state = "$Out\state\forge\dash"
New-Item -ItemType Directory -Force "$Out\config\forge\dash", $state, "$Out\My files" | Out-Null
'{"setup.done":true}' | Set-Content -Encoding ascii "$Out\config\forge\dash\prefs.json"
$app = "$Root\dash\bin\forge-dash.exe"
$one = "$Out\My files\It's a (test) & `$more.txt"; $two = "$Out\My files\perch$([char]0xE9).md"
'one' | Set-Content -LiteralPath $one; 'two' | Set-Content -LiteralPath $two
function Ours { Get-Process forge-dash-window -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function OpenIt { & $app open 2>&1 | ForEach-Object { "$_" -replace 'token=[A-Za-z0-9_-]*', 'token=...' } | Out-Null; foreach ($i in 1..60) { if (Ours) { break }; Start-Sleep -Milliseconds 500 }; Start-Sleep 5; $script:h = (Ours).MainWindowHandle }
function CloseIt { [void](Ours).CloseMainWindow(); foreach ($i in 1..40) { if (-not (Get-Process forge-dash-window -ErrorAction SilentlyContinue)) { return }; Start-Sleep -Milliseconds 250 }; 'it did not close' }
function Rect { $r = New-Object W+R; [void][W]::GetWindowRect($script:h, [ref]$r); $r }
function How($when) { $r = Rect; "${when}: at $($r.L),$($r.T), $($r.Rt - $r.L) x $($r.B - $r.T), maximised $([W]::IsZoomed($script:h))" }
function Kept { (Get-Content "$state\window-size.json" -Raw) -replace ',"ground.*', '}' }
function Api($method, $path, $body) {
  $s = Get-Content "$state\server.json" -Raw | ConvertFrom-Json
  Invoke-RestMethod -Method $method -Uri "http://127.0.0.1:$($s.port)$path" -Headers @{ 'X-Forge-Dash-Token' = $s.token } -ContentType 'application/json' -Body $body
}

"system: $((Get-CimInstance Win32_OperatingSystem).Caption); screen $screen; free $([System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea); dpi $([W]::GetDpiForSystem())"
"=== where it opens"
OpenIt; How 'the first time'; Shot '1-first'
[void][W]::MoveWindow($h, 60, 40, 760, 560, $true); Start-Sleep 1; How 'made smaller'
$r = Rect; Pull ($r.L + 185) ($r.T + 18) ($r.L + 185 + 90) ($r.T + 18 + 45); How 'dragged by 90,45'; Shot '1b-dragged'
CloseIt; Kept
OpenIt; How 'opened again'
[void][W]::ShowWindow($h, 3); Start-Sleep 1; How 'maximised'
CloseIt; Kept
OpenIt; How 'opened again'; Shot '2-maximised'
[void][W]::ShowWindow($h, 9); Start-Sleep 1; How 'back from there'
CloseIt; Kept
'{"width":760,"height":560,"place":{"x":2300,"y":200,"screen":{"x":1920,"y":0,"width":2560,"height":1440}}}' | Set-Content -Encoding ascii "$state\window-size.json"
OpenIt; How 'it was on a screen that is gone'
[void][W]::MoveWindow($h, -700, 300, 760, 560, $true); Start-Sleep 1; How 'mostly beside the screen'
CloseIt; Kept
OpenIt; How 'opened again'

"=== files on a terminal, from the Explorer"
[void][W]::MoveWindow($h, 384, 20, 640, 640, $true)
Start-Process explorer.exe -ArgumentList "`"$Out\My files`""; Start-Sleep 5
$auto = [System.Windows.Automation.AutomationElement]
$folder = $auto::RootElement.FindFirst('Children', (New-Object System.Windows.Automation.PropertyCondition ($auto::ClassNameProperty), 'CabinetWClass'))
if (-not $folder) { 'no window of the Explorer'; foreach ($e in $auto::RootElement.FindAll('Children', [System.Windows.Automation.Condition]::TrueCondition)) { "  $($e.Current.ClassName) '$($e.Current.Name)'" } }
else {
  $f = [IntPtr]$folder.Current.NativeWindowHandle
  [void][W]::MoveWindow($f, 0, 0, 384, 480, $true); [void][W]::SetForegroundWindow($f); Start-Sleep 2
  function Item($starts) { foreach ($e in $folder.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition)) { if ($e.Current.Name.StartsWith($starts) -and $e.Current.ControlType.ProgrammaticName -match 'ListItem|DataItem') { return $e } } }
  $first = $true
  foreach ($shell in @(
      @('powershell', '["powershell.exe","-NoLogo","-NoProfile"]', 'Write-Output '),
      @('cmd', '["cmd.exe"]', 'echo '),
      @('bash', '["C:\\Program Files\\Git\\bin\\bash.exe","--norc","-i"]', "printf '<%s>\n' "))) {
    $made = Api POST '/app/terminals' ('{"command":' + $shell[1] + ',"dir":"' + ($Out -replace '\\', '\\') + '","title":"' + $shell[0] + '"}')
    $id = if ($made.id) { $made.id } else { $made.session.id }
    [void][W]::SetForegroundWindow($h); Start-Sleep 1
    $r = Rect; $x = $r.L + 200; $y = $r.B - 90
    if ($first) {
      Press ($r.L + 220) ($r.T + 620); Key '^j'; Start-Sleep 2; Shot '3a-ctrl-j'
      if ($env:DRAWER_KEY) { Press ($r.Rt - 180) ($r.T + 20); Start-Sleep 2; Shot '3b-key' }
    }
    Start-Sleep 2; Press $x $y; Words $shell[2]
    if ($first) { Shot '3-typed' }
    [void][W]::SetForegroundWindow($f); Start-Sleep 1
    $item = Item 'It'
    if (-not $item) { 'the file is not to be seen in the Explorer'; Shot 'no-item'; break }
    $b = $item.Current.BoundingRectangle; "$($shell[0]): the file is at $b; in front: $(Front)"
    Press ([int]($b.X + 40)) ([int]($b.Y + $b.Height / 2)); Key '^a'
    Pull ([int]($b.X + 40)) ([int]($b.Y + $b.Height / 2)) $x $y $(if ($first) { { Shot '4-over' } })
    "in front after it: $(Front)"
    Words "> $Out\paths-$($shell[0]).txt".Replace($(if ($shell[0] -eq 'bash') { '\' } else { "`0" }), '/'); Key '{ENTER}'; Start-Sleep 1
    Shot "5-$($shell[0])"
    "what $($shell[0]) made of it:"; Get-Content "$Out\paths-$($shell[0]).txt" -ErrorAction SilentlyContinue
    [void](Api DELETE "/app/terminals/$id" ''); Start-Sleep 1
    $first = $false
  }
  "=== a file beside the fields"
  $b = (Item 'It').Current.BoundingRectangle; $r = Rect
  Pull ([int]($b.X + 40)) ([int]($b.Y + $b.Height / 2)) ($r.L + 200) ($r.T + 330)
  Start-Sleep 1; Shot '6-beside'
}
"windows: $((Get-Process forge-dash-window -ErrorAction SilentlyContinue | Measure-Object).Count)"
"log:"; Get-Content "$state\window.log" -ErrorAction SilentlyContinue | ForEach-Object { $_ -replace 'token=[A-Za-z0-9_-]*', 'token=...' } | Select-Object -Last 8
& $app stop | Out-Null
exit 0
