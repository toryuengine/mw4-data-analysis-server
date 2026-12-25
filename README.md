# mw4-data-analysis-server

MW4 武器分析の公開サイト版。

参考用の Python 版（`mw4/` の app.py）の画面を、レンタルサーバーに置けるようにしたもの。サーバーで動くのは HTML を出すだけの PHP で、DB は使わない。計算はすべて閲覧者のブラウザで行う。

| ページ | 内容 |
|---|---|
| `index.php` | ホーム：更新情報と各ページへの入口 |
| `compare.php` | 武器比較 |
| `weapon-list.php` | 武器一覧 |
| `weapon.php?id=<武器id>` | アタッチメントの除外の設定 |
| `customs.php` | カスタム総当たり |
| `killtime.php` | キルタイム |

学習（戦績の記録）と、その戦績を使う推論（ベイズ最適化）は入れていない。

## 設置

1. `public/` の中にある `cod` フォルダを、サーバーの公開フォルダ（さくらのレンタルサーバは通常 `/home/アカウント名/www/`）にアップロードする
   - すでに `cod` フォルダがあるときは、その中に `mw4` フォルダだけを入れる
2. `https://ドメイン/cod/mw4/index.php` を開いて表示を確認する

- `public/` の外（`export_data.py`・`tests/`・参考用の `mw4/`）はアップロードしない
- `.htaccess` は更新をすぐ反映させるための設定。500 エラーになるときは、このファイルを消しても動く
- 手元で見るときは、プロジェクトルートで `C:\PHP\php.exe -S 127.0.0.1:8000 -t public` を実行して http://127.0.0.1:8000/cod/mw4/index.php を開く

## 武器のデータの更新

手元の DB か `mw4/incompatible.json` を変えたら、プロジェクトルートで次を実行する。

```
mw4\.venv\Scripts\python.exe export_data.py --check                  # 書かずに変更点だけ見る
mw4\.venv\Scripts\python.exe export_data.py --note "シーズン2 開始"  # 書き出す（--note は省略できる）
```

書き出したら `public/cod/mw4/data/` の `mw4.json` と `history.json` をアップロードし直す。

- `history.json` はホームに出す更新情報。前回の公開データとの差を自動で書く。同じ日に何度実行しても、その日の分は 1 件にまとまる
- `history_base.json` は、その日の変更を数え直すための控え。アップロードはしない

書き出すのは武器・アタッチメント・カテゴリー・除外ルール・項目の一覧だけ。戦績と DB の接続情報は含まない。

## 個人情報

- 入力した内容を受け取る・保存する処理はサーバーにない。Cookie・アクセス解析・外部サービスの読み込みもない
- アタッチメントの除外の設定は、閲覧者のブラウザ（localStorage）にだけ保存する。初期設定は `incompatible.json` の内容
- 選んだ武器や項目は URL に入る（例：`customs.php?weapon=10&max=5`）。サーバーのアクセスログ（IP アドレスと URL）を残すかどうかは、レンタルサーバー側の設定による

## ファイル

| ファイル | 内容 |
|---|---|
| `public/cod/mw4/assets/core.js` | 計算（偏差値・キルタイム・総当たり） |
| `public/cod/mw4/assets/worker.js` | 総当たりを別スレッドで動かす |
| `public/cod/mw4/assets/rules.js` | 除外の設定の読み書き |
| `public/cod/mw4/assets/app.js` | 画面 |
| `public/cod/mw4/*.php` | 各ページ。共通の HTML は `inc/page.php` |
| `export_data.py` | DB から `public/cod/mw4/data/mw4.json` を作る |
| `history.py` | 前回の公開データとの差から更新履歴を作る |
| `tests/test_history.py` | 更新履歴の作り方を確かめる（DB は不要） |
| `tests/compare.py` | core.js の結果が Python 版と一致するか確かめる（Node.js が必要。1 分ほど） |

計算の式を Python 版（`mw4/src/`）で変えたら `core.js` も直し、`tests/compare.py` で確かめる。
