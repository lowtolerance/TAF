#!/usr/bin/env bash
set -euo pipefail
stage=$1
duration=$2
[[ $EUID != 0 && $stage =~ ^/tmp/taf-cell-[[:alnum:]]+/sdk$ && $duration =~ ^[0-9]+$ ]] || exit 1
# The service sees only the reviewed runtime, SDK, dynamic libraries and
# private kernel interfaces. No checkout, home, host sockets or journal I/O.
# Only the fixed author rehearsal needs nested compilers and local IPC.
policy=(-p 'SystemCallFilter=~@network-io @mount @privileged @debug' -p MemoryMax=512M -p TasksMax=24)
entry=(/sdk/restrict)
if [[ ${3:-} == hosted ]]; then
  policy=(-p 'SystemCallFilter=~@mount @privileged @debug' -p RestrictAddressFamilies=AF_UNIX
          -p MemoryMax=1536M -p TasksMax=128 -p TemporaryFileSystem=/work:mode=1777,size=256M)
  entry=(-i TMPDIR=/work HOME=/work PATH=/sdk /sdk/node --max-old-space-size=256 author.mjs)
else
  gcc -O2 -Wall -Wextra -Werror "$(dirname "$0")/restrict.c" -o "$stage/restrict"
fi
unit="taf-cell-$(cat /proc/sys/kernel/random/uuid)"
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
chmod 755 "$root"
mkdir -p "$root/usr/bin" "$root/var/tmp" "$root/usr/lib"
touch "$root/usr/bin/env"
sudo -n /usr/bin/systemd-run --wait --collect --service-type=exec --unit="$unit" \
  -p LimitCORE=0 -p DynamicUser=yes -p "RootDirectory=$root" -p MountAPIVFS=yes -p PrivatePIDs=yes \
  -p "BindReadOnlyPaths=$stage:/sdk /usr/bin/env:/usr/bin/env /usr/lib:/usr/lib /lib:/lib /lib64:/lib64" \
  -p WorkingDirectory=/sdk -p ProtectSystem=strict -p PrivateDevices=yes \
  -p PrivateNetwork=yes -p PrivateIPC=yes -p ProtectProc=invisible -p RestrictNamespaces=yes \
  -p NoNewPrivileges=yes -p CapabilityBoundingSet= -p RestrictSUIDSGID=yes \
  -p ProtectKernelTunables=yes -p ProtectControlGroups=yes -p ProtectKernelModules=yes \
  -p SystemCallArchitectures=native "${policy[@]}" \
  -p SystemCallErrorNumber=EPERM -p StandardOutput=null -p StandardError=null \
  -p CPUQuota=200% -p MemorySwapMax=0 \
  -p KillMode=control-group -p OOMPolicy=kill -p TimeoutStopSec=1 -p "RuntimeMaxSec=${duration}ms" \
  /usr/bin/env "${entry[@]}"
