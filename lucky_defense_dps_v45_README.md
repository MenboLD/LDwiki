# Lucky Defense DPS v45 Web

ブラウザ内で計算するv45 Web版です。28ユニット×Lv.6/Lv.12の設定を同梱し、Web画面はHTML/CSS/JavaScript、v45の計算本体はPyodide上で動きます。ユニット固有のシミュレーション処理をv45と共用します。

## 起動

- 推奨：`lucky_defense_dps_v45_start.cmd`を実行します。ブラウザで開き、Workerで計算するため画面が応答し続けます。
- `lucky_defense_dps_v45_page.html`を直接開いても計算できます。ブラウザの`file://`制限を避けるため、直接起動時はメイン画面内で計算します。大きな試行では計算中に画面が一時停止します。

初期試行条件は1000秒・5回です。基本設定、行動フレーム、発動率、倍率、特殊設定を編集して「計算する」を押してください。初回計算時にPyodide WebAssemblyとopenpyxlをCDN/PyPIから読み込むため、インターネット接続が必要です。計算と設定はブラウザ内で処理し、サーバーへ送信しません。

## 編集・保存

- 設定変更はブラウザのローカルストレージに保存します。
- 設定はJSONで書き出し／読み込みができます。
- 行動別結果はCSVで保存できます。
- 計算ごとに乱数シードを自動設定し、結果画面に表示します。
- ユニット、レベル、攻撃力、速度倍率、究極必要値、試行時間・回数、各行動の倍率・フレーム・発動率、各種倍率、クリティカル、特殊設定を編集できます。

Supabaseは設定・結果の端末間同期や共有機能を加える段階で接続できます。ローカル版の計算には不要です。

## ファイル

- `lucky_defense_dps_v45_page.html`, `lucky_defense_dps_v45_styles.css`, `lucky_defense_dps_v45_app.js`: 画面
- `lucky_defense_dps_v45_engine_runner.js`: Worker／直接起動の両方で使う計算呼出し
- `lucky_defense_dps_v45_simulator_worker.js`: Worker経由の計算
- `lucky_defense_dps_v45_engine_source.js`, `lucky_defense_dps_v45_python_engine.py`: v45計算本体
- `lucky_defense_dps_v45_units.js`: ユニットごとのLv.6／Lv.12設定
- `lucky_defense_dps_v45_start.cmd`: ローカルHTTPサーバー起動

Pyodide 0.29.5を固定して利用します。

## 妖精王エミリーの保存済み設定

旧版で保存された究極必要値が空欄または15未満の場合、読み込み時に「スキルA・B合計15回」に補正します。更新版ファイルに差し替えた後、ブラウザーを再読み込みしてください。

## GitHub Pages and mobile screens

The entry page is intentionally named `lucky_defense_dps_v45_page.html` instead of `index.html` to avoid replacing an existing site entry page. After publishing this folder, open `/lucky_defense_dps_v45_page.html`. The layout adapts to iPhone SE width; long tables scroll horizontally, and displayed numeric values use at most four decimal places.

## 効果の平均影響表示

被ダメージ上昇や味方のダメージ強化の時間平均値と、時間制効果の継続率を計算結果に表示します。時間平均は「効果が有効な時間割合×効果値」で、実際の味方総ダメージ量で重み付けしない指標です。
