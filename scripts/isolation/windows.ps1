# Invoke only in a fresh pwsh -File process. The Job Object lasts until
# this supervisor exits. Never assign the interactive operator shell.
param([ValidateSet('ansi','modern','plain','check')][string]$Mode='ansi')
$ErrorActionPreference='Stop'
if (!([Environment]::GetCommandLineArgs() -contains "-File") -or !$IsWindows -or !$PSCommandPath -or $MyInvocation.InvocationName -eq '.') { throw 'Use pwsh -File on Windows.' }
if (!(Test-Path -LiteralPath "$env:TAF_STUDIO_CACHE\_cacache")) { throw 'Set TAF_STUDIO_CACHE to a dedicated prewarmed cache.' }
$node=(Get-Command node.exe -CommandType Application).Source
Set-Location -LiteralPath (Join-Path $PSScriptRoot '../..')
Add-Type -Path (Join-Path $PSScriptRoot 'StudioJob.cs')
[StudioJob]::Enter()
# Keep the non-inheritable handle in this process. Windows closes it even
# on abnormal supervisor exit and kills any remaining job members.
$cache=$env:TAF_STUDIO_CACHE
$root=$env:SystemRoot
$temp=$env:TEMP
foreach ($key in [Environment]::GetEnvironmentVariables().Keys) {
  [Environment]::SetEnvironmentVariable($key,$null,'Process')
}
$env:SystemRoot=$root
$env:PATH="$(Split-Path $node);$root\System32"
$env:TEMP=$temp
$env:TMP=$temp
$env:TAF_STUDIO_CACHE=$cache
& $node scripts/isolation/entry.mjs $Mode
exit $LASTEXITCODE
