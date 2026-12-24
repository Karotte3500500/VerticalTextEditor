# 開発とビルド

## 実行環境

`artifacts/` はビルド成果物の出力先で、リポジトリには含まれません。デスクトップ版を別の環境にコピーするときは、実行ファイルと同じディレクトリの DLL なども一緒に配置してください。

| 環境 | ビルド済みのアプリの起動例 | 必要なもの |
| --- | --- | --- |
| Zorin OS x64 | `./artifacts/build/linux-x64/VerticalTextEditor.Desktop` | .NET 10、GTK 3、WebKitGTK 4.1、libsoup 3、日本語フォント |
| Windows x64 | ZIP を展開し、`win-x64\VerticalTextEditor.Desktop.exe` を起動 | .NET 10、[Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) |
| Android | `artifacts/build/VerticalTextEditor-debug.apk`（ARM64 / x86_64、デバッグ署名）をインストールして「綴り」を起動 | API 24 以上、更新済みの Android System WebView、日本語 IME、フォルダー選択に対応したストレージ |

Android のデバッグ署名はビルド環境によって異なります。インストール済みのアプリと署名が違うと上書き更新できません。**アンインストールすると復旧データも消えるため、先に原稿をファイルに保存してください。**

Zorin OS 18.2 で使用したパッケージは次のコマンドで導入できます。既に導入済みなら不要です。

```sh
sudo apt install libgtk-3-0t64 libwebkit2gtk-4.1-0 libsoup-3.0-0 fonts-noto-cjk
```

[NativeWebView のプラットフォーム別の説明](https://docs.avaloniaui.net/controls/web/nativewebview)にある通り、Linux では WPE があればそちらが優先されます。この環境では WebKitGTK 4.1 を使用しました。実機未検証の環境では、まずテスト用の原稿で[実機確認の手順](testing.md#実機確認の手順)を試してください。

## ビルド

開発には .NET SDK 10.0.404（同じ系列の後続パッチを許可）と Node.js 24.15.0 を使用しました。SDK の指定は [global.json](../global.json)、Avalonia などの依存関係は [Directory.Packages.props](../Directory.Packages.props) と [package-lock.json](../package-lock.json) を参照してください。依存物の初回取得には接続が必要です。

Zorin OS の Bash から [build.sh](../build.sh) を実行します。デスクトップ版には `zip` と `unzip`（未導入なら `sudo apt install zip unzip`）、Android 版には[追加のツール](#android)が必要です。

```sh
./build.sh linux
./build.sh windows
./build.sh android
./build.sh all                 # 全対象をまとめて生成
./build.sh test                # テストのみ
./build.sh linux --skip-tests  # テストを省いて生成
```

必要に応じて `npm ci` で依存関係を揃え、エディターの HTML を生成し、[自動テスト](testing.md#自動テスト)を実行します。`all` でもテストは一度です。デスクトップ版は Release で発行して ZIP の整合性を確認し、Android 版は Debug でビルドして APK の署名を検証します。

出力先は `artifacts/build/` です。再実行すると対象のフォルダーとファイルを置き換えます。残したい成果物は別の場所にコピーしてください。

| 対象 | 出力 |
| --- | --- |
| `linux` | `linux-x64/` と `VerticalTextEditor-linux-x64.zip` |
| `windows` | `win-x64/` と `VerticalTextEditor-win-x64.zip` |
| `android` | `VerticalTextEditor-debug.apk` |

### デスクトップ

スクリプトを使わずにソースから起動する場合は、リポジトリのルートで実行します。

```sh
npm ci
dotnet run --project VerticalTextEditor.Desktop
```

デスクトップ版だけなら Android ワークロードは不要です。発行する場合は次のコマンドを使用します。

```sh
dotnet publish VerticalTextEditor.Desktop -r linux-x64 --self-contained false -o artifacts/linux-x64
dotnet publish VerticalTextEditor.Desktop -r win-x64 --self-contained false -o artifacts/win-x64
```

### Android

Android 版には .NET Android ワークロード（未導入なら `dotnet workload install android`）、Android SDK Platform 36、Build Tools 36.0.0、JDK 17 を用意します。[.NET for Android の依存関係](https://learn.microsoft.com/dotnet/android/getting-started/installation/dependencies)に沿って SDK と JDK を導入してください。

`build.sh` は SDK の場所に `ANDROID_HOME`、次に `ANDROID_SDK_ROOT` を使います。どちらも未設定なら `~/Android/Sdk`、`~/android-sdk` の順に探します。JDK は `JAVA_HOME`、`~/jdk`、PATH 上の `javac` の順に探します。端末へのインストールには Android SDK Platform-Tools の `adb` を使えます。

```sh
./build.sh android
adb install -r artifacts/build/VerticalTextEditor-debug.apk
```

手動でビルドする場合は、SDK と JDK のパスをそれぞれ `ANDROID_HOME` と `JAVA_HOME` に設定して実行します。

```sh
npm ci
dotnet build VerticalTextEditor.Android -c Debug \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
adb install -r VerticalTextEditor.Android/bin/Debug/net10.0-android/*-Signed.apk
```

メモリの少ない環境で Android の DEX 生成が中断される場合は、次の設定を試せます。

```sh
JAVA_TOOL_OPTIONS='-XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=2 -XX:+UseSerialGC' \
  dotnet build VerticalTextEditor.Android -m:1 -p:JavaMaximumHeapSize=768M \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
```

## 構成

`VerticalTextEditor.slnx` は共通、デスクトップ、Android の 3 プロジェクトを対象にしています。元の Browser / iOS テンプレートはソリューションから外しました。

- `VerticalTextEditor/Editor` に編集モデル、ページ計測、操作画面があります。ProseMirror の段落とマークを使い、タブごとに選択範囲と履歴を保持します。ページ境界は実際の文字の描画位置と空段落の位置から計算します。長いルビ、禁則、半角文字などで一行の文字数は変わります。
- `build.mjs` が JavaScript、依存ライブラリ、CSS を一つの HTML にまとめます。MSBuild がアセンブリへ埋め込むため、実行時に Node.js や CDN は使いません。
- `VerticalTextEditor/Views/MainView.axaml.cs` が NativeWebView の初期化とメッセージの処理を行います。原稿はテキストとして受け渡し、ワークスペースの HTML やスクリプトを読み込みません。
- `VerticalTextEditor/Storage` に共通のファイル操作、ローカルファイル処理、設定と復旧データの処理があります。Android は [StorageProvider](https://docs.avaloniaui.net/docs/services/storage/storage-provider) と [ブックマーク](https://docs.avaloniaui.net/docs/services/storage/bookmarks) で選択したツリーに `DocumentsContract` でアクセスします。権限が失効した場合は再選択してください。改名・移動はプロバイダーによって拒否される場合があります。

## 執筆操作の実装方針

| 課題 | 方針 |
| --- | --- |
| I-01 日本語入力 | Linux で Fcitx の同期処理をアプリのプロセス内だけで有効にします。既存の環境変数は優先します。変換中はアプリ独自の矢印処理と自動保存を停止します。ルビ内への直接入力に問題がある場合は「ルビ」ダイアログの親文字欄で修正できます。 |
| I-02 余白 | `caret.js` でクリックした位置と段落の表示範囲を比較し、ProseMirror の選択位置を更新します。ドラッグや複数クリックはブラウザーに任せます。 |
| I-03 縦組み | Linux の編集・閲覧両方に縦書きの約物と小書き仮名のフォントを同梱しています。該当字形は選択した本文フォントにかかわらず共通です。横書き、縦中横、保存文字列は変換しません。 |
| I-04 カーソル | 上下は書記素単位、左右は表示された行単位で移動します。隣の行の候補は DOM Range で計測し、短い行や空行を通過しても元の高さを目標にします。読み仮名は位置の計算から除きます。 |
| I-05・06 配色 | CSS 変数をアプリ内で共有し、テーマを組版設定とともに保存します。OS のタイトルバーやフォルダー選択画面は OS の設定に従います。 |
| I-07 他 OS | 共通の操作と OS 固有の対策を分け、[実機確認の手順](testing.md#実機確認の手順)で確認します。 |

テストの実行方法とこれまでの確認結果は[テストと動作確認](testing.md)を参照してください。

## 縦書き補助フォントの再生成

Linux の WebKitGTK で長音や句読点に横書き用字形が使われる問題を補うため、Noto Serif CJK JP の一部を加工した `TsuzuriVertical` を同梱しています。通常のビルドでは `build.mjs` が生成済みの [vertical.woff](../VerticalTextEditor/Editor/vertical.woff) と [OFL.txt](../VerticalTextEditor/Editor/OFL.txt) を読み込みます。以下の手順はフォントを更新するときだけ必要です。

Linux x64 で .NET 10 SDK と `fonts-noto-cjk` を用意します。[生成ツール](../tools/VerticalFontGenerator) は初回実行時に HarfBuzzSharp と Linux 用のネイティブライブラリを NuGet から取得します。リポジトリのルートで実行してください。

```sh
# 同梱ファイルを変更せずに試す
dotnet run --project tools/VerticalFontGenerator -- \
  --input /usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc \
  --output /tmp/vertical.woff

# 既定の入力ファイルから VerticalTextEditor/Editor/vertical.woff を更新する
dotnet run --project tools/VerticalFontGenerator
```

`--input` と `--output` は個別に省略できます。入力から PostScript 名が `NotoSerifCJKjp-Regular` のフェイスを選びます。前述の TTC のバージョン 2.002 で確認しました。入力を更新するときは、著作権とライセンスが同梱の OFL.txt と一致することも確認してください。

対象文字と変換規則は [GlyphRules.cs](../tools/VerticalFontGenerator/GlyphRules.cs) にまとめています。縦書き用の字形には `vrt2` を適用します。WebKitGTK が回転する `―‥…⋯` は元の字形を使い、`—` には `―` と同じ字形を割り当てます。変更時は[補助フォントのテスト](testing.md#縦書き補助フォント)で表示を確認してください。
