# Has Windows itself refuse the app's programs, as Smart App Control does with unsigned ones that nobody knows: by a policy of App
# Control that allows everything else.
param([string[]]$Paths = @('*\forge-dash.exe', '*\forge-dash-window.exe'), [string]$Name = 'deny', [int]$Build = 1, [switch]$Only)
$ErrorActionPreference = 'Stop'
function Say($what) { Write-Host "$(Get-Date -Format HH:mm:ss) $what" }
$work = Join-Path $env:RUNNER_TEMP 'policy'
New-Item -ItemType Directory -Force $work | Out-Null
$id = '{5B1F0C5E-8E1D-4C8B-9C55-0F0E0D6A1F11}'     # the same each time, so that a second one takes the first one's place
$version = "10.0.0.$Build"
$n = 0
$denied = ($Paths | ForEach-Object { $n++; "    <Deny ID=`"ID_DENY_D_$n`" FriendlyName=`"the app $n`" FilePath=`"$_`" />" }) -join "`n"
$named = (1..$n | ForEach-Object { "<FileRuleRef RuleID=`"ID_DENY_D_$_`" />" }) -join ''
$xml = Join-Path $work "$Name.xml"
@"
<?xml version="1.0" encoding="utf-8"?>
<SiPolicy xmlns="urn:schemas-microsoft-com:sipolicy" PolicyType="Base Policy">
  <VersionEx>$version</VersionEx>
  <PlatformID>{2E07F7E4-194C-4D20-B7C9-6F44A6C5A234}</PlatformID>
  <Rules>
    <Rule><Option>Enabled:Unsigned System Integrity Policy</Option></Rule>
    <Rule><Option>Enabled:UMCI</Option></Rule>
    <Rule><Option>Enabled:Update Policy No Reboot</Option></Rule>
    <Rule><Option>Disabled:Runtime FilePath Rule Protection</Option></Rule>
  </Rules>
  <EKUs />
  <FileRules>
    <Allow ID="ID_ALLOW_A_1" FriendlyName="all drivers" FileName="*" />
    <Allow ID="ID_ALLOW_A_2" FriendlyName="all programs" FileName="*" />
$denied
  </FileRules>
  <Signers />
  <SigningScenarios>
    <SigningScenario Value="131" ID="ID_SIGNINGSCENARIO_DRIVERS_1" FriendlyName="drivers">
      <ProductSigners><FileRulesRef><FileRuleRef RuleID="ID_ALLOW_A_1" /></FileRulesRef></ProductSigners>
    </SigningScenario>
    <SigningScenario Value="12" ID="ID_SIGNINGSCENARIO_WINDOWS" FriendlyName="programs">
      <ProductSigners><FileRulesRef><FileRuleRef RuleID="ID_ALLOW_A_2" />$named</FileRulesRef></ProductSigners>
    </SigningScenario>
  </SigningScenarios>
  <UpdatePolicySigners />
  <CiSigners />
  <HvciOptions>0</HvciOptions>
  <BasePolicyID>$id</BasePolicyID>
  <PolicyID>$id</PolicyID>
</SiPolicy>
"@ | Set-Content -Encoding utf8 $xml
Say 'the policy is written'
Import-Module ConfigCI
Say 'ConfigCI is there'
$cip = Join-Path $work "$Name.cip"
ConvertFrom-CIPolicy -XmlFilePath $xml -BinaryFilePath $cip | Out-Null
Say "made: $((Get-Item $cip).Length) bytes"
if ($Only) { exit 0 }
& "$env:windir\System32\CiTool.exe" --update-policy $cip -json
Say "policy $id, CiTool ended with $LASTEXITCODE"
