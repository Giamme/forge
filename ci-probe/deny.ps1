# Has Windows itself refuse two programs, as Smart App Control does with unsigned ones that nobody knows: by a policy of App Control
# that allows everything else.
param([string[]]$Programs)
$ErrorActionPreference = 'Stop'
$work = Join-Path $env:RUNNER_TEMP 'policy'
New-Item -ItemType Directory -Force $work | Out-Null
$rules = @()
foreach ($program in $Programs) { $rules += New-CIPolicyRule -Level Hash -DriverFilePath $program -Deny }
$xml = Join-Path $work 'deny.xml'
Merge-CIPolicy -OutputFilePath $xml -PolicyPaths "$env:windir\schemas\CodeIntegrity\ExamplePolicies\AllowAll.xml" -Rules $rules | Out-Null
Set-RuleOption -FilePath $xml -Option 0            # programs too, not drivers alone
Set-RuleOption -FilePath $xml -Option 3 -Delete    # not only written down
$id = (Set-CIPolicyIdInfo -FilePath $xml -PolicyName 'forge trial' -ResetPolicyID) -replace '^.*(\{[0-9A-Fa-f-]+\}).*$', '$1'
$cip = Join-Path $work "$id.cip"
ConvertFrom-CIPolicy $xml $cip | Out-Null
& "$env:windir\System32\CiTool.exe" --update-policy $cip -json
"policy $id, CiTool ended with $LASTEXITCODE"
