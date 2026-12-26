# 綴り

綴りは、手元の小説原稿を縦書き・横書きで編集できるアプリです。UTF-8 の `.txt` と `.md` を開けます。Markdown はソーステキストとして扱います。執筆にアカウントやネットワーク接続は不要です。

本文に付けたルビ・傍点・縦中横は、青空文庫の記法で原稿に保存します。「閲覧」に切り替えると、文庫判（A6）などの判型でページをめくりながら読み返せます。

## デスクトップ版をソースから起動する

.NET 10 SDK と Node.js 24、[OS ごとの実行環境](docs/development.md#実行環境)を用意し、リポジトリのルートで実行します。

```sh
npm ci
dotnet run --project src/VerticalTextEditor.Desktop
```

Android 端末で試すには、[Android 版のビルド手順](docs/development.md#android)に沿って APK をインストールしてください。[実機確認の範囲](docs/refactoring.md)には、Zorin OS と Pixel 8a の検証条件および Windows の未確認事項を記録しています。

## 実行ファイルを作る

Zorin OS で[ビルド環境](docs/development.md#ビルド)を準備し、リポジトリのルートで必要なコマンドを一つ実行します。

```sh
./build.sh linux     # Linux x64 版と ZIP
./build.sh windows   # Windows x64 版と ZIP
./build.sh android   # デバッグ署名付き APK
./build.sh all       # 上記のすべて
```

テスト後に `artifacts/build/` へ出力します。Linux 版は `./artifacts/build/linux-x64/VerticalTextEditor.Desktop` で起動できます。

## 最初の原稿を書く

1. 「開く」で原稿用のフォルダーを選びます。
2. 一覧から原稿を開くか、「新しい原稿」で `第一話.txt` などを作ります。
3. 本文を入力します。初期表示は縦書きの 40 字詰めです。画面上部で横書きにも切り替えられます。
4. 「保存」または Ctrl+S で保存します。タブの ● が消えたら保存完了です。

**自動保存は初期状態でオフです。** 「組版設定」から有効にできます。他のアプリで同じ原稿を変更するときは、先に綴りで保存してタブを閉じてください。外部の変更は自動で検出されません。

## ドキュメント

- [使い方](docs/usage.md) — 装飾、判型、ショートカット、検索、保存と復旧
- [開発とビルド](docs/development.md) — 実行環境、配布用ビルド、プロジェクト構成、実装方針
- [テストと動作確認](docs/testing.md) — 自動テスト、実機での確認手順、既知の問題と未検証の項目
- [設計と移行記録](docs/refactoring.md) — 責務、通信契約、基準版、比較方法と結果
