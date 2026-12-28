# Invoke only in a fresh Windows PowerShell -File process. The Job Object lasts until
# this supervisor exits. Never assign the interactive operator shell.
param([ValidateSet('ansi','modern','plain','check','soak','rehearse')][string]$Mode='ansi',[Parameter(Mandatory)][string]$Node)
$ErrorActionPreference='Stop'
if (!([Environment]::GetCommandLineArgs() -contains "-File") -or $PSVersionTable.PSEdition -ne 'Desktop' -or !$PSCommandPath -or $MyInvocation.InvocationName -eq '.') { throw 'Use Windows PowerShell -File on Windows.' }
if (!(Test-Path -LiteralPath "$env:TAF_STUDIO_CACHE\_cacache")) { throw 'Set TAF_STUDIO_CACHE to a dedicated prewarmed cache.' }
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
$env:ComSpec="$root\System32\cmd.exe"
$env:PATHEXT=".COM;.EXE;.BAT;.CMD"
$env:PATH="$(Split-Path $node);$root\System32"
$env:TEMP=$temp
$env:TMP=$temp
$env:TAF_STUDIO_CACHE=$cache
& $node scripts/isolation/entry.mjs $Mode
exit $LASTEXITCODE
