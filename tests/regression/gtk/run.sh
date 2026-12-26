#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
project=tests/regression/gtk
mkdir -p artifacts/regression
out=$(mktemp -d "$PWD/artifacts/regression/gtk.XXXXXXXX")
echo "$out"
dotnet build "$project" -p:ProductRoot="${1:-$PWD}"
export XDG_DATA_HOME="$out/data" XDG_CACHE_HOME="$out/cache" XDG_CONFIG_HOME="$out/config"
mkdir -p "$XDG_DATA_HOME/VerticalTextEditor" "$out/work"
printf '"%s"' "$out/work" > "$XDG_DATA_HOME/VerticalTextEditor/recent.json"
printf '｜東京《とうきょう》――……\n%.0s' {1..36} > "$out/work/test.txt"
timeout 90 dotnet "$project/bin/Debug/net10.0/GtkTests.dll"
