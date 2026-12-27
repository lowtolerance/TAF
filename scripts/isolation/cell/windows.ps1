param([Parameter(Mandatory)][string]$Stage,[int]$Deadline=15000)
$ErrorActionPreference='Stop'
if (!$IsWindows -or !([Environment]::GetCommandLineArgs() -contains '-File')) { throw 'Dedicated supervisor required' }
Add-Type -Path (Join-Path $PSScriptRoot '../StudioJob.cs')
Add-Type -Path (Join-Path $PSScriptRoot 'Container.cs')
[StudioJob]::Enter()
$sid=[Container]::Create()
try {
  & "$env:SystemRoot\System32\icacls.exe" $Stage /grant "*${sid}:(OI)(CI)(RX)" /Q
  if ($LASTEXITCODE) { throw 'Cannot grant read-only access' }
  $root=$env:SystemRoot
  foreach ($key in [Environment]::GetEnvironmentVariables().Keys) {
    [Environment]::SetEnvironmentVariable($key,$null,'Process')
  }
  $env:SystemRoot=$root
  $env:PATH="$root\System32"
  $result=[Container]::Run($Stage,$Deadline)
} finally {
  [Container]::Remove()
}
if ($result -eq [uint32]::MaxValue) { Write-Output 'TAF_DEADLINE'; exit 124 }
Write-Output "TAF_CELL=$result"
if ($result -ne 0) { exit 1 }
