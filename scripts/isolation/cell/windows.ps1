param([Parameter(Mandatory)][string]$Stage,[int]$Deadline=15000,[switch]$ExternalModule)
$ErrorActionPreference='Stop'
if (!$IsWindows -or $Stage.Contains(',')) { throw 'Windows and an unambiguous mount path required' }
# Use the local Windows daemon only. No daemon pipe or host credentials in the guest.
function Invoke-Engine {
  $output=& docker.exe --host 'npipe:////./pipe/docker_engine' @args
  if ($LASTEXITCODE) { throw "Windows container operation failed: $($args[0])" }
  return $output
}
$image='mcr.microsoft.com/windows/nanoserver:ltsc2025'
$id=Invoke-Engine image inspect --format '{{.Id}}' $image
if ($id -notmatch '^sha256:[a-f0-9]{64}$') { throw 'Preload the Windows base image' }
# A shared kernel is suitable only for reviewed synthetic CI fixtures.
$isolation=if ($ExternalModule -or $env:TAF_CELL_HYPERV -eq '1') { 'hyperv' } else { 'process' }
& gcc.exe -O2 -static -Wall -Wextra -Werror (Join-Path $PSScriptRoot 'windows.c') -o (Join-Path $Stage 'guard.exe')
if ($LASTEXITCODE) { throw 'Cannot build the Windows guard' }
# Process isolation maps users differently across hosts. Only reviewed
# fixtures can take this path. Hyper-V maps the mount as host SYSTEM.
if ($isolation -eq 'process') {
  & "$env:SystemRoot\System32\icacls.exe" $Stage /grant '*S-1-5-11:(OI)(CI)(RX)' /Q
  if ($LASTEXITCODE) { throw 'Cannot grant read-only fixture access' }
}
$arguments=@('create',"--isolation=$isolation",'--network=none','--user=ContainerUser',
  '--memory=1536m','--cpu-count=2','--log-driver=none','--workdir=C:\sdk',
  '--mount',"type=bind,source=$Stage,target=C:\sdk,readonly",'--entrypoint=C:\sdk\guard.exe',$id)
if ($Deadline -eq 2000) { $arguments+='short' }
$container=Invoke-Engine @arguments
if ($container -notmatch '^[a-f0-9]{64}$') { throw 'Missing container id' }
try {
  $config=(Invoke-Engine inspect $container | ConvertFrom-Json)[0]
  if ($config.HostConfig.NetworkMode -ne 'none' -or $config.HostConfig.Isolation -ne $isolation -or
      $config.Config.User -ne 'ContainerUser' -or $config.Mounts.Count -ne 1 -or
      $config.Mounts[0].RW -ne $false -or $config.Mounts[0].Destination -ne 'C:\sdk') {
    throw "Unexpected Windows sandbox policy (network $($config.HostConfig.NetworkMode), isolation $($config.HostConfig.Isolation), user $($config.Config.User), mounts $($config.Mounts.Count), target $($config.Mounts[0].Destination), RW $($config.Mounts[0].RW))"
  }
  Write-Output "Image $id, isolation $isolation, network disabled, one read-only mount"
  Invoke-Engine start $container | Out-Null
  $clock=[Diagnostics.Stopwatch]::StartNew()
  do {
    Start-Sleep -Milliseconds 200
    $state=Invoke-Engine inspect --format '{{json .State}}' $container | ConvertFrom-Json
    if ($clock.Elapsed.TotalSeconds -gt 35) { throw 'Container did not stop' }
  } while ($state.Running)
  if ($state.Status -ne 'exited' -or $state.Error) { throw 'Abnormal container termination' }
  $result=$state.ExitCode
} finally {
  Invoke-Engine rm --force $container | Out-Null
}
if ($result -eq 124) { Write-Output 'TAF_DEADLINE'; exit 124 }
Write-Output "TAF_CELL=$result"
if ($result -ne 0) { exit 1 }
