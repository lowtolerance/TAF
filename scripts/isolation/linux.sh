#!/usr/bin/env bash
# Run from a reviewed checkout as an ordinary user. Only the transient unit
# setup needs system-manager privileges. Never run the project as root.
set -euo pipefail
[[ $EUID != 0 && -f /sys/fs/cgroup/cgroup.controllers && -d /run/systemd/system ]] || {
  echo "A non-root user, systemd and cgroup v2 are required." >&2; exit 1;
}
root=$(cd "$(dirname "$0")/../.." && pwd -P)
runtime=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
cache=${TAF_STUDIO_CACHE:?Set TAF_STUDIO_CACHE to a dedicated, prewarmed npm cache}
cache=$(realpath "$cache")
[[ -d $cache/_cacache && -f $runtime/lib/node_modules/npm/bin/npm-cli.js ]] || exit 1
for path in "$root" "$runtime" "$cache"; do
  [[ $path != *[:%]* && $path != *[[:space:]]* ]] || exit 1
done
runtimeLimit=3600
if [[ ${1:-} == soak ]]; then runtimeLimit=46800; fi
transport=--pipe
if [[ -t 0 && -t 1 ]]; then transport=--pty; fi
# Bind the reviewed runtime and a separate offline cache before masking homes.
exec sudo -n /usr/bin/systemd-run --wait --collect --quiet "$transport" --service-type=exec \
  --uid="$(id -u)" --gid="$(id -g)" --working-directory=/run/taf-sdk \
  -p CPUQuota=200% -p CPUQuotaPeriodSec=10ms -p MemoryMax=1536M -p MemorySwapMax=0 -p TasksMax=128 \
  -p KillMode=control-group -p TimeoutStopSec=5 -p RuntimeMaxSec="$runtimeLimit" -p OOMPolicy=kill \
  -p PrivateNetwork=yes -p RestrictAddressFamilies=AF_UNIX -p PrivateDevices=yes \
  -p NoNewPrivileges=yes -p CapabilityBoundingSet= -p ProtectSystem=strict \
  -p ProtectHome=tmpfs -p PrivateTmp=yes -p ProtectControlGroups=yes \
  -p ProtectKernelTunables=yes -p ProtectKernelModules=yes -p RestrictSUIDSGID=yes \
  -p "BindReadOnlyPaths=$root:/run/taf-sdk $runtime:/run/taf-node $cache:/run/taf-cache" \
  --setenv=PATH=/run/taf-node/bin:/usr/bin:/bin --setenv=HOME=/tmp \
  --setenv=npm_execpath=/run/taf-node/lib/node_modules/npm/bin/npm-cli.js \
  /usr/bin/env /run/taf-node/bin/node scripts/isolation/entry.mjs "$@"
