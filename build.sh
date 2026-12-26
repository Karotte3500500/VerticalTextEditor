#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
output="$PWD/artifacts/build"

usage() {
  cat <<'HELP'
使い方  ./build.sh <linux|windows|android|all> [--skip-tests]
        ./build.sh test

  linux     Linux x64 の実行ファイル一式と ZIP
  windows   Windows x64 の実行ファイル一式と ZIP
  android   署名検証済みのデバッグ APK
  all       上記のすべてを生成
  test      テストのみ実行

出力先は artifacts/build/ です。デスクトップ版の起動には .NET 10 が必要です。
通常はビルド前にテストします。省略する場合は --skip-tests を指定してください。
HELP
}

fail() {
  printf 'エラー  %s\n' "$*" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null || fail "$1 が見つかりません。docs/development.md を確認してください。"
}

prepare_android() {
  local sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}} jdk=${JAVA_HOME:-}
  if [[ -z $sdk ]]; then
    for sdk in "$HOME/Android/Sdk" "$HOME/android-sdk"; do
      [[ -f $sdk/platforms/android-36/android.jar ]] && break
    done
  fi
  [[ -f $sdk/platforms/android-36/android.jar ]] ||
    fail 'Android SDK Platform 36 が見つかりません。ANDROID_HOME を指定してください。'
  apksigner="$sdk/build-tools/36.0.0/apksigner"
  [[ -x $apksigner ]] || fail "Android Build Tools 36.0.0 が必要です ($apksigner)。"

  if [[ -z $jdk ]]; then
    if [[ -x $HOME/jdk/bin/javac ]]; then
      jdk="$HOME/jdk"
    elif command -v javac >/dev/null; then
      jdk=$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")
    fi
  fi
  [[ -n $jdk && -x $jdk/bin/javac && -x $jdk/bin/java ]] ||
    fail 'JDK が見つかりません。JDK 17 のディレクトリを JAVA_HOME に指定してください。'
  export ANDROID_HOME="$sdk" JAVA_HOME="$jdk" PATH="$jdk/bin:$PATH"
}

run_tests() {
  printf '\nテストを実行しています。\n'
  npm test
  dotnet run --project tests/storage/StorageTests.csproj

  local browser
  if [[ -z ${CHROME:-} ]]; then
    for browser in brave-browser chromium chromium-browser google-chrome google-chrome-stable; do
      if command -v "$browser" >/dev/null; then
        export CHROME=$(command -v "$browser")
        break
      fi
    done
  fi
  if [[ -z ${CHROME:-} ]]; then
    fail "必須の Chromium 系ブラウザーが見つかりません。CHROME を指定してください。"
  fi
  [[ -x $CHROME ]] || fail "CHROME に指定されたブラウザーを実行できません ($CHROME)。"
  node tests/browser/browser.ts
  node tests/browser/workspace.ts
  node tests/browser/interaction.ts
  node tests/browser/reader.ts
  node tests/browser/symbols.ts
  node tests/tools/vertical-font.ts
}

publish_desktop() {
  local rid=$1 archive="VerticalTextEditor-$1.zip"
  printf '\n%s 版を発行しています。\n' "$rid"
  dotnet publish src/VerticalTextEditor.Desktop -c Release -r "$rid" \
    --self-contained false -o "$work/$rid"
  (cd "$work" && zip -qr "$archive" "$rid" && unzip -tq "$archive")

  # Publish from an empty staging directory to keep old DLLs out of the ZIP.
  if [[ -e $output/$rid ]]; then
    mv -- "$output/$rid" "$work/old-$rid"
  fi
  mv -- "$work/$rid" "$output/$rid"
  mv -- "$work/$archive" "$output/$archive"
  printf '生成済み  %s/%s\n' "$output" "$archive"
}

build_android() {
  local apk=src/VerticalTextEditor.Android/bin/Debug/net10.0-android/jp.karotte.verticaltexteditor-Signed.apk
  local name=VerticalTextEditor-debug.apk
  printf '\nAndroid デバッグ版をビルドしています。\n'
  JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:--XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=2 -XX:+UseSerialGC}" \
    dotnet build src/VerticalTextEditor.Android -c Debug -m:1 -t:SignAndroidPackage \
      -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
  cp -- "$apk" "$work/$name"
  "$apksigner" verify --print-certs "$work/$name"
  mv -- "$work/$name" "$output/$name"
  printf '生成済み  %s/%s\n' "$output" "$name"
}

target=${1:-}
case "$target" in
  -h|--help) usage; exit 0 ;;
  linux|windows|android|all|test) ;;
  *) usage >&2; exit 2 ;;
esac
if (( $# > 2 )) || { (( $# == 2 )) && [[ $2 != --skip-tests || $target == test ]]; }; then
  usage >&2
  exit 2
fi

require_command node
require_command npm
require_command dotnet
dotnet --version >/dev/null || fail 'global.json に対応する .NET 10 SDK が必要です。'
if [[ $target == linux || $target == windows || $target == all ]]; then
  require_command zip
  require_command unzip
fi
if [[ $target == android || $target == all ]]; then
  prepare_android
fi

if [[ package-lock.json -nt node_modules/.package-lock.json || package.json -nt node_modules/.package-lock.json ]] ||
   ! npm ls --depth=0 --offline >/dev/null 2>&1; then
  npm ci --prefer-offline --no-audit --no-fund
fi
npm run typecheck
npm run build
if [[ ${2:-} != --skip-tests ]]; then
  run_tests
fi
if [[ $target == test ]]; then exit 0; fi

mkdir -p "$output"
work=$(mktemp -d "$output/.build.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
if [[ $target == linux || $target == all ]]; then publish_desktop linux-x64; fi
if [[ $target == windows || $target == all ]]; then publish_desktop win-x64; fi
if [[ $target == android || $target == all ]]; then build_android; fi
