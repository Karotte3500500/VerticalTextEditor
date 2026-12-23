# 綴り

ローカルの小説原稿を縦書き・横書きで編集する Avalonia アプリです。UTF-8 の `.txt` と `.md` を扱います。Markdown はソーステキストとして開きます。Git、アカウント、ネットワーク接続は不要です。

## 起動

今回のビルド出力は `artifacts/` 内です。デスクトップ版は .NET 10 ランタイムが必要です。実行ファイルと同じディレクトリの DLL なども一緒に配置してください。

| 環境 | 起動方法 | 必要なもの |
| --- | --- | --- |
| Zorin OS x64 | `./artifacts/linux-x64/VerticalTextEditor.Desktop` | .NET 10、GTK 3、WebKitGTK 4.1、libsoup 3、日本語フォント |
| Windows x64 | `artifacts\win-x64\VerticalTextEditor.Desktop.exe` | .NET 10、[Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) |
| Android | 端末に `artifacts/VerticalTextEditor-debug.apk`（ARM64 / x86_64、デバッグ署名）をインストールして「綴り」を起動 | API 24 以上、更新済みの Android System WebView、日本語 IME、フォルダー選択に対応したストレージ |

Windows 版は `artifacts/VerticalTextEditor-win-x64.zip` でも持ち出せます。展開してから起動します。Android 版はテスト用署名です。別の開発環境で作った APK で更新すると署名が一致しない場合があります。アプリをアンインストールすると復旧データも消えるため、先に原稿を保存してください。

Zorin OS 18.2 で使用したパッケージは次のコマンドで導入できます。既に導入済みなら不要です。

```sh
sudo apt install libgtk-3-0t64 libwebkit2gtk-4.1-0 libsoup-3.0-0 fonts-noto-cjk
```

[NativeWebView のプラットフォーム別の説明](https://docs.avaloniaui.net/controls/web/nativewebview)にある通り、Linux では WPE があればそちらが優先されます。この環境では WebKitGTK 4.1 を使用しました。実機未検証の環境では、まずテスト用の原稿で下記の手順を試してください。

## 執筆

1. 「開く」でフォルダーを選びます。原稿がない場合は左上のファイル追加ボタンから `第一話.txt` などを作成します。フォルダーを選択した状態で新規作成すると、その中に作成できます。
2. ツリーの原稿を開きます。行末の「•••」から改名・移動・削除を行えます。移動先は子フォルダーか「↑ 親フォルダー」を選んで移動し、目的の場所で「このフォルダー」を選んで確定します。
3. 初期表示は縦書きの 40 字詰めです。画面上部の「縦書き」「横書き」で方向を切り替えます。スライダーのアイコンで「組版と保存」を開き、テーマ（ライト・ダーク・ベージュ）、字詰め、ページ行数、フォント名、文字サイズ、行の高さ、自動保存を設定できます。フォント名が空欄の場合は明朝系を優先します。
4. 本文を選択して「ルビ」「傍点」「縦中横」を押します。既存の装飾内にカーソルを置くと変更・解除できます。ルビのダイアログでは「親文字」と「読み」をまとめて直せます。範囲を変える場合は解除して選択し直します。
5. 「閲覧」でページ表示に切り替えます。初期値は 1 ページ 16 行です。縦書きでは左側が次のページです。画面に収まらない場合はスクロールできます。「編集」で戻ります。
6. タブの ● は未保存です。保存成功後に消えます。画面が狭いときは左上のボタンでファイル一覧を開閉できます。ツールバーとタブは横にスクロールできます。

| 操作 | ショートカット |
| --- | --- |
| 縦書きで前後の文字に移動 | ↑ / ↓ |
| 縦書きで左・右の行に移動 | ← / → |
| 選択範囲の拡張・縮小 | Shift + 矢印 |
| 保存 | Ctrl+S |
| 元に戻す・やり直し | Ctrl+Z、Ctrl+Y または Ctrl+Shift+Z |
| コピー・切り取り・貼り付け | Ctrl+C、Ctrl+X、Ctrl+V |
| 原稿内検索・横断検索 | Ctrl+F、Ctrl+Shift+F |
| タブを閉じる | Ctrl+W |
| 閲覧時の前後移動 | Page Up / Page Down、左右キー |

縦書きの最終行より左の空白をクリックすると、原稿末尾から入力できます。既存の行の下の余白はその行の末尾に移動します。横書きでも原稿の下、行の右の余白を同様に使えます。余白をクリックしても空白文字や改行は入りません。

検索対象は段落内の本文です。開いているファイルは未保存の編集内容を対象にし、他のファイルは検索時に一つずつ読みます。文字数は本文の Unicode コードポイント数です。空白とタブを含め、段落の改行、対応注記とルビの読みは除外します。結合文字や複数のコードポイントで構成される絵文字は複数として数えます。

## 原稿と復旧

- 新規作成時は UTF-8、BOM なし、LF です。既存ファイルは BOM の有無と LF / CRLF を引き継ぎます。LF と CRLF が混在する場合は編集して保存すると CRLF に統一します。表示設定だけの変更や無編集の保存では書き込みません。
- 原稿には本文と青空文庫の記法を保存します。例は `｜狐塚雪《こづかゆき》`、`雪《ゆき》`、`奇跡［＃「奇跡」に傍点］`、`12［＃「12」は縦中横］` です。新しいルビは全角の縦線で範囲を明示します。認識できない注記は文字として残します。入れ子や重複、複数段落にまたがる装飾には対応していません。手で直接入力した記法は保存後に開き直すと解析されます。
- 自動保存は初期状態でオフです。有効時は本文の編集が 2.2 秒止まるとファイルに保存します。タブを閉じるとき、フォルダーを変更するとき、デスクトップ版を終了するときは、変更のある原稿ごとに保存・破棄・キャンセルを選べます。
- 復旧用のコピーは自動保存の設定にかかわらず、編集中に約 300 ミリ秒の間隔で更新します。保存の直前にも書き出します。デスクトップでは同じディレクトリで一時ファイルを作り、書き込み後に置換します。Android はストレージプロバイダーに書き込み、再読込で一致を確認します。Android の書き込み自体はアトミックではありません。保存に失敗した場合はタブを閉じず、権限と空き容量を確認してください。
- 復旧データがあるフォルダーを開くと確認画面が出ます。「復旧」で未保存タブとして開きます。原稿ファイルに書き戻すには保存操作が必要です。キャンセルした場合はツリー下部から再確認できます。強制終了の直前や OS による中断時には、最後に復旧コピーが作られた後の入力が失われる可能性があります。
- 設定、最後に選択したフォルダーのブックマーク、未保存の原稿は `Environment.SpecialFolder.LocalApplicationData` 下の `VerticalTextEditor` に保管します。復旧用の原稿は平文の JSON です。通常、Linux は `~/.local/share/VerticalTextEditor`、Windows は `%LOCALAPPDATA%\VerticalTextEditor`、Android はアプリ専用領域です。
- ドットで始まる項目、隠し属性、リンク、未対応の拡張子、Windows と互換性のない一部の名前は一覧から除外します。これらを含むディレクトリはアプリから一括削除できません。削除は確認後に実行され、元には戻せません。
- 外部からの変更や競合は監視しません。他のアプリや Git で原稿を書き換える前に保存してタブを閉じ、変更後に開き直してください。

## ビルド

.NET SDK 10.0.404（同じ系列の後続パッチを許可）、Node.js 24.15.0、Avalonia 12.2.2、Avalonia.Controls.WebView 12.1.2 を使いました。バージョンは `global.json`、`Directory.Packages.props`、`package-lock.json` に記録しています。依存物の初回取得には接続が必要です。

```sh
npm ci
dotnet run --project VerticalTextEditor.Desktop
```

デスクトップ版だけなら Android ワークロードは不要です。発行する場合は次のコマンドを使用します。

```sh
dotnet publish VerticalTextEditor.Desktop -r linux-x64 --self-contained false -o artifacts/linux-x64
dotnet publish VerticalTextEditor.Desktop -r win-x64 --self-contained false -o artifacts/win-x64
```

Android 版は .NET Android ワークロード 36.1.2、Android SDK Platform 36、Build Tools 36.0.0、JDK 17 を使用しました。[.NET for Android の依存関係](https://learn.microsoft.com/dotnet/android/getting-started/installation/dependencies)に沿って SDK と JDK を導入してください。次は Bash での実行例です。SDK の導入済みパスを `ANDROID_HOME`、JDK のパスを `JAVA_HOME` に設定します。

```sh
dotnet workload install android
dotnet build VerticalTextEditor.Android -c Debug \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
adb install -r VerticalTextEditor.Android/bin/Debug/net10.0-android/*-Signed.apk
```

`VerticalTextEditor.slnx` は共通、デスクトップ、Android の 3 プロジェクトを対象にしています。元の Browser / iOS テンプレートはソリューションから外しました。

## 執筆操作の実装方針

| 課題 | 方針 |
| --- | --- |
| I-01 日本語入力 | Linux で Fcitx の同期処理をアプリのプロセス内だけで有効にします。既存の環境変数は優先します。変換中はアプリ独自の矢印処理と自動保存を停止します。ルビ内への直接入力に問題がある場合は「ルビ」ダイアログの親文字欄で修正できます。 |
| I-02 余白 | `caret.js` でクリックした位置と段落の表示範囲を比較し、ProseMirror の選択位置を更新します。ドラッグや複数クリックはブラウザーに任せます。 |
| I-03 縦組み | Linux の編集・閲覧両方に縦書きの約物と小書き仮名のフォントを同梱しています。該当字形は選択した本文フォントにかかわらず共通です。横書き、縦中横、保存文字列は変換しません。 |
| I-04 カーソル | 上下は書記素単位、左右は表示された行単位で移動します。隣の行の候補は DOM Range で計測し、短い行や空行を通過しても元の高さを目標にします。読み仮名は位置の計算から除きます。 |
| I-05・06 配色 | CSS 変数をアプリ内で共有し、テーマを組版設定とともに保存します。OS のタイトルバーやフォルダー選択画面は OS の設定に従います。 |
| I-07 他 OS | 共通の操作と OS 固有の対策を分け、下記の手順で確認します。 |

Linux の WebKitGTK で CSS の縦書きを指定しても、長音や句読点に横書き用字形が使われる現象を再現しました。`vertical.woff` は Noto Serif CJK JP の一部を縦書き用に加工したものです。[ライセンス](VerticalTextEditor/Editor/OFL.txt)を同梱しています。生成スクリプトは `tools/vertical-font.py` です。通常のビルドでは生成済みのファイルを使用します。

## 構成

- `VerticalTextEditor/Editor` に編集モデル、ページ計測、操作画面があります。ProseMirror の段落とマークを使い、タブごとに選択範囲と履歴を保持します。ページ境界は実際の文字の描画位置と空段落の位置から計算します。長いルビ、禁則、半角文字などで一行の文字数は変わります。
- `build.mjs` が JavaScript、依存ライブラリ、CSS を一つの HTML にまとめます。MSBuild がアセンブリへ埋め込むため、実行時に Node.js や CDN は使いません。
- `VerticalTextEditor/Views/MainView.axaml.cs` が NativeWebView の初期化とメッセージの処理を行います。原稿はテキストとして受け渡し、ワークスペースの HTML やスクリプトを読み込みません。
- `VerticalTextEditor/Storage` に共通のファイル操作、ローカルファイル処理、設定と復旧データの処理があります。Android は [StorageProvider](https://docs.avaloniaui.net/docs/services/storage/storage-provider) と [ブックマーク](https://docs.avaloniaui.net/docs/services/storage/bookmarks) で選択したツリーに `DocumentsContract` でアクセスします。権限が失効した場合は再選択してください。改名・移動はプロバイダーによって拒否される場合があります。

## テスト

```sh
npm test
dotnet run --project tests/StorageTests.csproj
npm run build
CHROME=/usr/bin/brave-browser node tests/browser.mjs
CHROME=/usr/bin/brave-browser node tests/interaction.mjs
```

ブラウザーテストでは `CHROME` に Chromium 系ブラウザーの実行ファイルを指定します。C# 側のファイル操作を模擬し、組版・選択・編集・装飾・モード切替・タブ・検索・自動保存・復旧・保存失敗を確認します。6 万字のテストには 30 字の段落を 2,000 個使います。C# のテストは一時ディレクトリに実ファイルを作成して実行します。

メモリの少ない環境で Android の DEX 生成が中断される場合は、今回成功した次の設定を試せます。

```sh
JAVA_TOOL_OPTIONS='-XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=2 -XX:+UseSerialGC' \
  dotnet build VerticalTextEditor.Android -m:1 -p:JavaMaximumHeapSize=768M \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
```

### 実機確認の手順

| 対象 | 確認操作 |
| --- | --- |
| T-01〜03 | Git 管理外のフォルダーでツリーを展開し、原稿とフォルダーの作成・移動・改名・削除を行う。重複名、未保存タブ、削除キャンセルも試す。 |
| T-04〜05 | 日本語 IME で縦書きの変換・確定・改行・削除・カーソル移動・選択・コピー・貼り付け・Undo・Redo を行い、縦横を切り替える。 |
| T-06〜10 | 40 字から 30 字、16 行から 20 行へ変更し、空段落・禁則・長いルビを含むページを確認する。装飾を変更して開き直し、未対応注記と他の段落も照合する。 |
| T-11〜12 | 複数タブで未保存のまま切り替え、横断検索の結果から対象ファイル・位置へ移動する。 |
| T-13〜15 | テスト用原稿で書き込み権限を失った場合、保存中の追加入力、編集中の強制終了と再起動を試す。復旧を選ぶ前に原稿が変更されていないことを確認する。 |
| T-16 | Android で初回起動時に「綴り」のツールバーが表示され、「開く」でフォルダー選択画面が出ることを確認する。選択後に再起動し、権限が残る場合と失効した場合を試す。ソフトウェアキーボードとバックグラウンド移行も確認する。 |
| T-16 タッチ選択（#1） | Android の縦書き・横書きで本文を長押しし、指を離しても選択が残ることを確認する。ハンドルで範囲を広げたり縮めたりして、コピー・貼り付けとルビの適用を試す。選択解除後にタップでのカーソル移動とスクロールも確認する。 |
| T-17〜19 | ネットを切って保存まで試す。表示設定だけを変更して既存ファイルをバイト比較する。長編を末尾までスクロールし、編集とページ送りを確認する。 |

### 確認状況

- **Zorin OS 18.2** の仮想 X11 画面で、WebKitGTK での起動、テスト用フォルダーの再開、日本語原稿の縦書きと装飾表示、ルビの親文字の途中への入力、Ctrl+S による実ファイル保存、Undo / Redo を確認しました。
- **T-04 は一部未達です。** Fcitx5 + Mozc に xdotool でキーを送る試験では、左の空白をクリックして通常の本文に「日本桜」と入力し、↑ を 2 回押して「日A本桜」に編集・保存できました。ルビの親文字の途中では「日本」が異なる文字列で確定する場合があります。実キーボードでの再現性と原因は未確定です。
- 縦書きの「タワー」、鉤括弧、句読点、三点リーダー、ダッシュと、ダーク・ベージュの表示を仮想画面で確認しました。
- **Chromium** の開発者プロトコルを使った変換・確定の模擬テストは通過しました。自動保存の間隔より長く変換候補を表示しても、確定前の文字は保存されませんでした。
- **Windows x64** はクロス発行と ZIP の検査まで、**Android** は APK のビルドと署名検証までです。両 OS での起動・入力・描画、タッチ、Android のストレージ権限とライフサイクル、ネットワーク遮断時の全操作、長時間の執筆は未検証です。
