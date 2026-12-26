#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${CHROME:?Specify CHROME}"
sha=80f6d2e15df529aae7af653cf107eae22270d38c
mkdir -p artifacts/regression
out=$(mktemp -d "$PWD/artifacts/regression/run.XXXXXXXX")
echo "$out"
old="$out/old"
mkdir "$old"
git archive "$sha" | tar -x -C "$old"
(cd "$old" && npm ci --prefer-offline --no-audit --no-fund && npm run build)
npm run build
storage() {
  dotnet run --project tests/regression/compat -p:ProductRoot="$1/VerticalTextEditor" -- "$2" "$out/data"
}
storage "$old" seed
cp -r "$out/data" "$out/seed"
storage "$old" save
mv "$out/data" "$out/expected"
cp -r "$out/seed" "$out/data"
storage "$PWD/src" save
diff -r "$out/expected" "$out/data"
storage "$old" verify
node tests/browser/workspace.ts "$old/VerticalTextEditor/obj/Editor.html"
node tests/browser/workspace.ts
node tests/regression/compare.ts "$old/VerticalTextEditor/obj/Editor.html" src/VerticalTextEditor/obj/Editor.html "$out/results"
