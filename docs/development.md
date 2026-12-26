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

必要に応じて `npm ci` で依存関係を揃え、エディターとテスト・スクリプトの TypeScript 型検査を別々に実行し、HTML を生成して[自動テスト](testing.md#自動テスト)を実行します。`all` でもテストは一度です。デスクトップ版は Release で発行して ZIP の整合性を確認し、Android 版は Debug でビルドして APK の署名を検証します。

`--skip-tests` 指定時も型検査を実行します。通常のテストには Chromium 系ブラウザーと補助フォントの生成環境が必要です（[検証手順](testing.md)）。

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
dotnet run --project src/VerticalTextEditor.Desktop
```

デスクトップ版だけなら Android ワークロードは不要です。発行する場合は次のコマンドを使用します。

```sh
dotnet publish src/VerticalTextEditor.Desktop -r linux-x64 --self-contained false -o artifacts/linux-x64
dotnet publish src/VerticalTextEditor.Desktop -r win-x64 --self-contained false -o artifacts/win-x64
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
dotnet build src/VerticalTextEditor.Android -c Debug \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
adb install -r src/VerticalTextEditor.Android/bin/Debug/net10.0-android/*-Signed.apk
```

メモリの少ない環境で Android の DEX 生成が中断される場合は、次の設定を試せます。

```sh
JAVA_TOOL_OPTIONS='-XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=2 -XX:+UseSerialGC' \
  dotnet build src/VerticalTextEditor.Android -m:1 -p:JavaMaximumHeapSize=768M \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
```

## 構成

`VerticalTextEditor.slnx` は共通、デスクトップ、Android の 3 プロジェクトを対象にしています。

- `src/VerticalTextEditor/Editor` に編集モデル、ページ計測、操作画面があります。ProseMirror の段落とマークを使い、タブごとに選択範囲と履歴を保持します。ページ境界は実際の文字の描画位置と空段落の位置から計算します。長いルビ、禁則、半角文字などで一行の文字数は変わります。
- `scripts/build.ts` が TypeScript から生成した JavaScript、依存ライブラリ、CSS を一つの HTML にまとめます。MSBuild がアセンブリへ埋め込むため、実行時に Node.js や CDN は使いません。
- `src/VerticalTextEditor/Views/MainView.axaml.cs` が NativeWebView の初期化と OS の画面操作を行います。`Bridge/EditorBridge.cs` が要求の振り分けと応答、`Sessions/EditorSession.cs` がフォルダーとセッションの操作を担います。原稿はテキストとして受け渡し、ワークスペースの HTML やスクリプトを読み込みません。
- `src/VerticalTextEditor/Storage` に共通のファイル操作、ローカルファイル処理、設定と復旧データの処理があります。Android は [StorageProvider](https://docs.avaloniaui.net/docs/services/storage/storage-provider) と [ブックマーク](https://docs.avaloniaui.net/docs/services/storage/bookmarks) で選択したツリーに `DocumentsContract` でアクセスします。権限が失効した場合は再選択してください。改名・移動はプロバイダーによって拒否される場合があります。

`src/` 以下に製品を置き、`scripts/` はバンドル処理、`tools/` はフォント生成、`tests/` はエディター単体・ブラウザー・ストレージ・ツール・回帰検証を管理します。`./build.sh` と npm コマンドはルートで実行できます。

エディターの型検査はブラウザーの標準 API のみを含む `tsconfig.json`、テストとビルドの型検査は Node の型を追加する `tsconfig.tests.json` に分けています。両方を `npm run typecheck` で検査できます。`npm run build` と MSBuild の BundleEditor はバンドルのみです。Node 24 のネイティブ型消去を利用するため、実行時コードが必要な TypeScript 専用構文は無効です。

- `Editor/app.ts` が初期化、アクティブなビュー、編集・閲覧の切り替え、ファイル変更時の操作禁止を調整します。
- `editing.ts` が ProseMirror との同期と IME 変換を担当し、`model.ts` が原稿記法と装飾を扱います。`document.ts` の Tab は現在・書込中・保存済みの原稿を区別します。`documents.ts` はタブ一覧、終了確認と復旧を管理します。
- `reader.ts` が計測の世代と見開き、`pages.ts` が文字の実測、`layout.ts` が判型の計算を担当します。`workspace.ts` はツリーの展開とファイル操作、`search.ts` は検索のキャンセル、`settings.ts` は組版設定を担当します。
- [contracts.ts](../src/VerticalTextEditor/Editor/contracts.ts) が操作ごとの要求と応答の型を定義し、[bridge.ts](../src/VerticalTextEditor/Editor/bridge.ts) が要求 ID と応答を対応付けます。

## 執筆操作の実装方針

| 課題 | 方針 |
| --- | --- |
| I-01 日本語入力 | Linux で Fcitx の同期処理をアプリのプロセス内だけで有効にします。既存の環境変数は優先します。変換中はアプリ独自の矢印処理と自動保存を停止します。ルビ内への直接入力に問題がある場合は「ルビ」ダイアログの親文字欄で修正できます。 |
| I-02 余白 | `caret.ts` でクリックした位置と段落の表示範囲を比較し、ProseMirror の選択位置を更新します。ドラッグや複数クリックはブラウザーに任せます。 |
| I-03 縦組み | Linux の縦書きでは約物と小書き仮名に補助フォントを使います。ダッシュと三点リーダーには全環境で書字方向に合った字形を適用します。縦中横と保存文字列は変換しません。 |
| I-04 カーソル | 上下は書記素単位、左右は表示された行単位で移動します。隣の行の候補は DOM Range で計測し、短い行や空行を通過しても元の高さを目標にします。読み仮名は位置の計算から除きます。 |
| I-05・06 配色 | CSS 変数をアプリ内で共有し、テーマを組版設定とともに保存します。OS のタイトルバーやフォルダー選択画面は OS の設定に従います。 |
| I-07 他 OS | 共通の操作と OS 固有の対策を分け、[実機確認の手順](testing.md#実機確認の手順)で確認します。 |

テストの実行方法とこれまでの確認結果は[テストと動作確認](testing.md)を参照してください。

## 縦書き補助フォントの再生成

通常のビルドでは `scripts/build.ts` が Noto Serif CJK JP から生成した次のフォントと [OFL.txt](../src/VerticalTextEditor/Editor/OFL.txt) を HTML に埋め込みます。以下の再生成手順はフォントを更新するときだけ必要です。

| ファイル | フォント名 | 対象 |
| --- | --- | --- |
| `vertical.woff` | TsuzuriVertical | Linux の縦書きで使う長音、句読点、括弧、小書き仮名など |
| `symbols.woff` | TsuzuriSymbols | 全環境の横書きで使う `―`、`—`、`…` |
| `symbols-vertical.woff` | TsuzuriUpright | 全環境の縦書きで使う同じ3文字 |

Linux x64 で .NET 10 SDK と `fonts-noto-cjk` を用意します。[生成ツール](../tools/VerticalFontGenerator) は初回実行時に HarfBuzzSharp と Linux 用のネイティブライブラリを NuGet から取得します。リポジトリのルートで実行してください。

```sh
# 同梱ファイルを変更せずに試す
dotnet run --project tools/VerticalFontGenerator -- \
  --input /usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc \
  --output /tmp/vertical.woff

# 既定の入力ファイルから src/VerticalTextEditor/Editor/ 内の各フォントを更新する
dotnet run --project tools/VerticalFontGenerator
dotnet run --project tools/VerticalFontGenerator -- --symbols
dotnet run --project tools/VerticalFontGenerator -- --vertical-symbols
```

`--input` と `--output` は個別に省略できます。入力から PostScript 名が `NotoSerifCJKjp-Regular` のフェイスを選びます。前述の TTC のバージョン 2.002 で確認しました。入力を更新するときは、著作権とライセンスが同梱の OFL.txt と一致することも確認してください。

対象文字と変換規則は [GlyphRules.cs](../tools/VerticalFontGenerator/GlyphRules.cs) にまとめています。Linux 用の補助フォントでは `vrt2` を適用し、WebKitGTK が回転する `‥⋯` は元の字形を使います。

記号用の2書体では、ダッシュに全角の両端まで届く罫線の字形（横は `─`、縦は `│`）、三点リーダーに `…` と `︙` の字形を割り当てます。[symbols.ts](../src/VerticalTextEditor/Editor/symbols.ts) が編集時は ProseMirror の表示用装飾、閲覧時はページ計測前の HTML に同じクラスを付けます。縦書きは `text-orientation: upright` で自動回転を防ぎます。

通常の画面表示では、ダッシュの文字送りとカーソル位置を保ったまま字形を透明にし、同じ行に続くダッシュ全体に背景で 1px の線を引きます。閲覧時にページを縮小する場合は、`fitPage()` で縮小率の逆数を線幅に掛け、表示上の太さを約 1px に保ちます。選択色を半透明にして、選択中も線が見えるようにします。強制カラー表示や印刷では記号用フォントの字形をそのまま使います。変更時は[ダッシュと三点リーダーのテスト](testing.md#ダッシュと三点リーダー9)で表示を確認してください。
