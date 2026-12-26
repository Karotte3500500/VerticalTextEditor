# 新旧比較の再実行手順（#21）

[変更箇所と判断](README.md)・[検証条件と結果](verification.md)

[ビルド環境](../../development.md#ビルド)を準備し、リポジトリのルートで実行します。`npm run regression` は [run.sh](../../../tests/regression/run.sh) に固定された `80f6d2e` と、作業ツリーのコードを比較します。初回の検証に使った製品コードは `3f72938`、全画面解除の修正は `4875567` 以降に含まれます。

## 移行前後の比較

基準版のコミットがローカルの Git 履歴にあり、`npm ci` で依存関係を準備した環境を使用します。比較中は他のビルドやブラウザーの負荷を避けます。

```sh
CHROME=/usr/bin/brave-browser npm run regression
tests/regression/gtk/run.sh
```

1. `tests/regression/run.sh` は基準版を Git から `artifacts/regression/run.*/old` に取り出し、当時の lock とビルドスクリプトで HTML を作ります。新しい出力先を毎回作るため過去の結果を上書きしません。
2. `compat` は両版の C# ストレージを別々にコンパイルして、旧版の設定・最近のフォルダー・復旧データと実ファイルを検査します。同じ絶対パスにテストデータのコピーを復元し、ディレクトリ全体を比較します。保存後は旧版でも再確認します。
3. `workspace.ts` を両版の HTML で実行し、`compare.ts` が同一の Playwright 操作を繰り返します。出力先の `results/baseline`、`results/candidate` に PNG と JSON、`results/times.json` に新旧の計測全試行が残ります。比較条件と閾値は[基準と判定](verification.md#基準と判定)を参照してください。生成物は Git 管理外です。
4. `gtk/run.sh` は Linux x64 のグラフィカルセッション、GTK 3、WebKitGTK 4.1 を使用します。専用 XDG 領域で実際の MainView にテスト原稿を渡し、GDK のピンチ、閲覧、編集、ウィンドウの終了と保存のバイト列を検証します。基準版には `tests/regression/gtk/run.sh "$PWD/artifacts/regression/run.実行ID/old"` と展開先の絶対パスを渡します。物理入力は[実機確認の手順](../../testing.md#実機確認の手順)で別途確認してください。

## 実機でのデータ隔離

- Linux ではテスト用の空ディレクトリを `XDG_DATA_HOME`、`XDG_CONFIG_HOME`、`XDG_CACHE_HOME` にそれぞれ指定します。検証用フォルダーで新規原稿を作り、書込禁止、復旧、再起動を試します。旧版で強制終了後に `$XDG_DATA_HOME/VerticalTextEditor` と原稿を退避します。復旧試験は同じ原稿パスにコピーを戻してから行います。
- Android で既存インストールを保つときは専用 ID を使います。SDK、JDK と ADB の準備は[開発手順](../../development.md#android)を参照してください。以下は ARM64 用で、通常版の配布確認とは別に実行します。基準版ではコマンド中の `src/` を外します。

```sh
id=jp.karotte.verticaltexteditor.issue21
dotnet build src/VerticalTextEditor.Android -c Debug -m:1 -t:SignAndroidPackage \
  -p:ApplicationId="$id" -p:RuntimeIdentifier=android-arm64 \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
adb install --no-incremental -r "src/VerticalTextEditor.Android/bin/Debug/net10.0-android/android-arm64/$id-Signed.apk"
adb shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p "$id"
```

SAF ではテスト用の子フォルダーだけを選びます。テスト ID と署名を両版で一致させ、更新時もデータを保持します。ホーム移行・復帰、未保存でのプロセス終了と再起動、復旧キャンセル、復旧後の保存を確認します。権限失効の確認は、復旧可能なテスト専用 ID に限り、アプリの設定・復旧データを退避し、権限を解除した状態にコピーを戻して行います。個人のアプリデータや作品を使用しないでください。

## Windows 11 の全画面解除

1. Windows 11 で[デスクトップ版](../../development.md#デスクトップ)を起動し、テスト用の原稿を開きます。
2. 閲覧モードの単ページで全画面に切り替え、解除ボタンで戻ります。紙面が元の大きさに戻り、`ResizeObserver` の警告が表示されないことを確認します。
3. 見開きでも Esc と F11 で解除し、閲覧位置とファイル一覧の開閉状態が保たれることを確認します。

ブラウザーでの回帰テストは [reader.ts](../../../tests/browser/reader.ts) を使います。スクロールバーを表示した状態で、通常表示と全画面のサイズ変更を模擬します。PowerShell では次のコマンドで実行できます。

```powershell
npm run build
$env:CHROME = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node tests/browser/reader.ts
```

[Windows での試行結果とピンチ操作の制約](verification.md#windows-11)も参照してください。
