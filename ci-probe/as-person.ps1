# Runs a .cmd file as a person's own account does: no administrator, none of an administrator's rights. In C:\person\forge.
param([string]$Script)
$id = [guid]::NewGuid().ToString('N').Substring(0, 8)
$out = "C:\person\$id.log"; $done = "C:\person\$id.done"; $start = "C:\person\$id.cmd"
@"
@echo off
set "PATH=$env:PATH"
set "GITHUB_ACTIONS="
cd /d C:\person\forge
call "C:\person\forge\ci-probe\$Script" > "$out" 2>&1
echo %ERRORLEVEL%> "$done"
"@ | Set-Content -Encoding ascii $start
runas /trustlevel:0x20000 "cmd /c $start"
Start-Sleep 3
if (-not (Test-Path $out)) { 'once more, with /machine'; runas /machine:amd64 /trustlevel:0x20000 "cmd /c $start" }
$began = Get-Date
while (-not (Test-Path $done)) {
  if (((Get-Date) - $began).TotalMinutes -gt 50) { 'too long'; Get-Content $out -Tail 60 -ErrorAction SilentlyContinue; exit 1 }
  Start-Sleep 2
}
Get-Content $out
exit [int](Get-Content $done)
