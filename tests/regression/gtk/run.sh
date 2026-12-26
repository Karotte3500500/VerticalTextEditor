#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
project=tests/regression/gtk
mkdir -p artifacts/regression
out=$(mktemp -d "$PWD/artifacts/regression/gtk.XXXXXXXX")
echo "$out"
dotnet build "$project" -p:ProductRoot="${1:-$PWD/src}"
export XDG_DATA_HOME="$out/data" XDG_CACHE_HOME="$out/cache" XDG_CONFIG_HOME="$out/config"
mkdir -p "$XDG_DATA_HOME/VerticalTextEditor" "$out/work"
printf '"%s"' "$out/work" > "$XDG_DATA_HOME/VerticalTextEditor/recent.json"
printf '｜東京《とうきょう》――……\n%.0s' {1..36} > "$out/work/test.txt"
{ printf 先頭; cat "$out/work/test.txt"; } > "$out/expected.txt"
timeout 90 dotnet "$project/bin/Debug/net10.0/GtkTests.dll"
cmp "$out/expected.txt" "$out/work/test.txt"
echo 'GTK integration passed (WebKit save bytes match, window closed)'
