# TypeScript 移行と責務の分離（#21）

[Issue #21](https://github.com/Karotte3500500/VerticalTextEditor/issues/21) では、原稿・設定・復旧データの互換性を保ちながら、エディターとホストの責務を分けた。[PR #41](https://github.com/Karotte3500500/VerticalTextEditor/pull/41) の比較対象と判断をここに記録する。

- [検証条件と結果](verification.md) に、基準版、段階ごとの検査、実機の確認範囲と制約を記録した。
- [再実行手順](reproduction.md) では、比較用の環境とテスト原稿を分離する方法を説明する。
- [性能計測の全試行](performance-21.csv) には、6 万字の原稿を使った 4 組、各版 28 回の計測値を収録した。

## 変更箇所

| コミット | 対象 | 変更点 |
| --- | --- | --- |
| `a99b3c4` | [回帰テスト](../../../tests/regression/) | 基準版を `80f6d2e` に固定し、表示・保存・復旧・性能の比較と GTK の統合試験を追加 |
| `4a151a6` | [エディター](../../../src/VerticalTextEditor/Editor/)、[ビルド](../../../scripts/build.ts)、テスト | 手書きの JavaScript を strict TypeScript に移行。型検査をバンドル処理から分離 |
| `9ac9aec`、`1dc51fb` | エディター | 編集と IME、閲覧、設定、通信、タブと復旧、横断検索、ファイル操作を分離 |
| `e554010` | [MainView](../../../src/VerticalTextEditor/Views/MainView.axaml.cs)、[EditorBridge](../../../src/VerticalTextEditor/Bridge/EditorBridge.cs)、[EditorSession](../../../src/VerticalTextEditor/Sessions/EditorSession.cs) | 画面操作、要求の処理と応答、保存・復旧を分離 |
| `3f72938` | リポジトリ構成 | 製品を `src/`、バンドル処理を `scripts/`、用途別の検査を `tests/` に配置。新旧比較はこの時点の製品コードで実施 |
| `a197048`、`37ac35b` | GTK の統合試験と初回提出時の記録 | 実際のウィンドウを閉じて保存結果と終了コードを確認し、実機と性能の検証結果を記録 |
| `4875567` | [閲覧画面](../../../src/VerticalTextEditor/Editor/reader.ts)、[閲覧テスト](../../../tests/browser/reader.ts) | Windows 11 で全画面を解除した際の警告を修正し、紙面の寸法と通知の有無を検査 |

## PR での判断

| 対象 | 判断 |
| --- | --- |
| [Windows 11](verification.md#windows-11) | 全画面解除時の警告を修正後、手動確認の範囲で問題なし。移行前の Windows との比較は対象外 |
| [Zorin OS](verification.md#zorin-os) | 復旧後の終了時に一度発生した SIGSEGV は [Issue #42](https://github.com/Karotte3500500/VerticalTextEditor/issues/42) で調査・修正を継続 |
| [6 万字の性能](verification.md#6-万字の性能) | 初回の起動時間は基準を超過。追試 3 組の全項目が基準内だったため、今回は初回の超過を許容。判定基準は維持 |

## 設計と互換性の制約

- 既存の 3 つの .NET プロジェクトと外部識別子を維持する。共通プロジェクト内で UI と OS の操作、メッセージの直列化と応答、ワークスペースとセッションの操作を分ける。フォルダー選択と全画面は UI スレッド、ファイル操作は従来どおりバックグラウンドで実行する。SAF の永続権限、保存前のバックアップと成功後の削除、ナビゲーション制限は変更しない。
- エディタは ES modules のまま strict TypeScript とし、ビルド・テストは Node 24 の型消去で直接実行する。esbuild は単一 HTML の生成専用とし型チェックは独立に行う。アプリは初期化、モード・タブ遷移、排他制御を調整する。Tab が編集履歴と保存世代、閲覧側が計測世代と見開き、横断検索が検索世代、ツリーが展開と選択、設定側が既定値・ダイアログを持つ。相互参照は必要な操作と現在値を返す関数を渡す。遅延処理で古いタブを参照しない。
- 通信は既存の id / op と操作別フィールド、respond(id, value, error?) を維持。quit のデスクトップ成功時のみ応答なし。二重初期化防止、100 ms ごとの接続待ち、15 秒の起動エラー、通信順序を維持する。
- 製品を src、ビルド補助を scripts、テストを用途別に配置。ルートの build.sh と npm コマンド、配布名、リソース名、設定保存先はそのままにする。未実装の機能のための API や依存は導入しない。

## NativeWebView 契約

要求は JSON 文字列。各要求に単調増加する整数 `id` と下表の `op` がある。応答は `window.respond(id, value)`、失敗は `window.respond(id, null, message)`。未知または応答済みの ID は無視する。文字列値とエラーは C# の JSON シリアライザーでエスケープする。通信の開始は `startEditor` をナビゲーション完了時とロード後の両方から試みる。通信開始後の個別リクエストには時間制限を追加しない。

| op | 追加入力 | 成功時の値・副作用 |
| --- | --- | --- |
| init | なし | linux, mobile, settings（JSON 文字列または null）, root または再選択を促す error |
| pick | なし | 選択先の name, items, drafts, warning。キャンセル時は null。列挙成功時だけ切替 |
| settings | value | 設定を JSON 文字列として保存し null |
| list | path | name, folder, hidden の配列。ルートは空文字 |
| read / recover | path | text, bom, newline。recover は原稿に書き込まない |
| create | path, folder | 作成後 null |
| move | path, to | 改名または移動後 null |
| delete | path | 削除後 null |
| backup / save | path, file | 復旧用または本保存後 null。save は復旧用を先に書く |
| discard | path | 復旧データを破棄し null |
| fullscreen | value（真偽値） | 画面状態を変更後 null |
| quit | なし | デスクトップの終了許可後に閉じる |

パスはフォルダー相対、区切りは /。本文は LF に正規化し BOM と保存時の改行コードを別に保持する。未保存の復旧はワークスペース ID と相対パスの両方に依存する。試験用のコピーを異なるパスに移して復旧件数を比較しない。設定等のファイル名・キーと Android のアプリ ID は外部互換性の一部として扱う。

## 今後の機能設計の判断基準

関連する [#28](https://github.com/Karotte3500500/VerticalTextEditor/issues/28) に沿い、執筆から作品の制作過程までを扱える環境を目標とする。機能の採否を検討するときは次の点を確認する。

- **独立性**　アカウントや外部サービスの有無にかかわらず、ローカルで創作を続けられるか。Git と GitHub の必要条件を区別しているか。
- **相乗効果**　機能単体での使い道があり、原稿、設定資料や変更履歴を組み合わせても役立つか。
- **選択性**　必要な機能だけを選べるか。管理手法を導入しない作者の執筆操作を妨げないか。
- **可搬性**　既存の作品フォルダーをそのまま使え、他のソフトからも原稿や資料を読み書きできるか。
- **継続性**　執筆を始めてからでも管理方法を変えられるか。
- **作者主体**　補助機能を使うかどうか、原稿に何を反映するかを作者が決められるか。

#22・#23 の具体的な機能はこの移行に含めない。
