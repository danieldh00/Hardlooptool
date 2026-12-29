#!/usr/bin/env bash
# Builds the watch app, one .prg per watch, into watch/build/.
#   SERVER_URL=https://... CIQ_SDK=<folder of the SDK> CIQ_KEY=<developer key, .der> watch/build.sh [device ...]
# Needs Java and the device files of the Connect IQ SDK Manager (~/.Garmin/ConnectIQ/Devices).
set -euo pipefail

: "${SERVER_URL:?SERVER_URL ontbreekt, bijvoorbeeld https://app.example.nl}"
: "${CIQ_SDK:?CIQ_SDK ontbreekt: de map van de Connect IQ SDK}"
: "${CIQ_KEY:?CIQ_KEY ontbreekt: de developer key (.der)}"
[[ "$SERVER_URL" =~ ^https://[A-Za-z0-9.:-]+$ ]] || { echo "SERVER_URL moet https://<host> zijn, zonder pad." >&2; exit 1; }

cd "$(dirname "$0")"
devices=("$@")
[ ${#devices[@]} -gt 0 ] || mapfile -t devices < <(sed -n 's/.*<iq:product id="\([a-z0-9]*\)".*/\1/p' manifest.xml)

mkdir -p build/generated
printf 'const SERVER_URL = "%s";\n' "$SERVER_URL" > build/generated/Server.mc
for device in "${devices[@]}"; do
  "$CIQ_SDK/bin/monkeyc" -f monkey.jungle -d "$device" -o "build/WorkoutTracker-$device.prg" -y "$CIQ_KEY" -r -w
done
