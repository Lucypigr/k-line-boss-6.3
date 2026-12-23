[開啟市場掃描器](https://lucypigr.github.io/k-line-boss-6.3/#scan) · [手機操作及資料限制](docs/SCANNER.md) · [驗收紀錄](docs/VERIFICATION_SCANNER.md)

# QuantLab · M09.1 · v0.9.1

**[直接開啟網頁研究站](https://lucypigr.github.io/k-line-boss-6.3/)**　選擇策略 → 一鍵回測。網頁版在瀏覽器使用 Python 計算，支援 27 個範本，詳細範圍見 [Pages 說明](docs/PAGES.md)。

**第一次操作本機工作站**　先依下方安裝步驟啟動本機工作站。更新前停機並完整備份 local/。預設開啟簡易模式，右上角可切換專業模式。瀏覽器記住模式，策略及證據保存在本機工作站。

1. 在「市場分析」選商品、週期和日期。空白工作站提供 BTCUSDT 小時線 2024 年的下載設定。需要網路，尚未下載時不顯示績效。其他市場先在「管理行情」準備資料。
2. 點「選擇策略」，選範本或點「自訂條件」。初次可沿用 EMA 雙均線。快線反映近期價格，慢線反映較長期價格，交叉時改變持倉。
3. 「一鍵研究」會檢查行情、搜尋參數、複核成交及檢查統計證據。「只做回測」直接以目前規則使用整段期間。請避開尚未使用的保留期間。
4. 讀取初步驗證和淘汰原因。即使報酬為正，也可能缺乏穩定證據。可展開明細、儲存策略，再從「我的策略」重開。本機「交易管理」可用免費公開深度模擬現貨，先讀 [Trading 1 操作與安全](docs/TRADING.md)。一般啟動不載入交易憑證。

**手機看報告**　按「匯出手機報告」，將 JSON 傳到手機，在 [Pages 閱讀器](https://lucypigr.github.io/k-line-boss-6.3/m09-1/) 選檔。亦可用本機 /m09-1/。檔案留在瀏覽器，含商品、策略名稱與結果，請妥善保管。[Pages 首頁](https://lucypigr.github.io/k-line-boss-6.3/) 提供 v0.9.1 現貨事件式回測。原版移至 [M03](https://lucypigr.github.io/k-line-boss-6.3/m03/)。手機的 localhost 指向手機本身。請勿將本機 API 暴露到公網。

[驗收與限制](docs/VERIFICATION_M09_1.md) · [同版本 CI](https://github.com/Lucypigr/k-line-boss-6.3/actions/workflows/ci.yml?query=branch%3Am09.1%2Fworkstation)

## 專業模式

在「市場狀態」選主要商品、同市場比較及起迄日，按「分析市場狀態」。點開模型與策略可調整參數，下方可同步固定的 Binance 和 SEC 公開樣本。實際分析和同步會留下接觸紀錄，請避開未使用保留期。配對與衍生品只提供觀測訊號。[狀態](docs/REGIME_SPEC.md) · [進階研究](docs/ADVANCED_RESEARCH_SPEC.md) · [M09 驗收](docs/VERIFICATION_M09.md)

本機三市場研究工作站。市場中心選台股或美股，按同步主檔、搜尋、下載日線，再從歷史版本開啟圖表。策略工坊、回測、研究與統計驗證可選擇已備妥的行情。股票不同於 24×7 現貨，請先核對[市場規則](docs/MARKET_RULES.md)、[來源與金鑰設定](docs/DATA_SOURCES.md)、[公司行為](docs/CORPORATE_ACTIONS.md)、[實測](docs/VERIFICATION_M08.md)。未提供帳戶、實盤或跨幣別合併。

## 統計驗證
在「研究中心 → 統計驗證」選已完成的研究，預登記後凍結，再執行開發期分析。解鎖會永久登記使用範圍，請勿用真實行情測試按鈕。保留段必須足以切出 OOS 與最終區間。可直接查看既有證據及匯出 CSV、JSON。資料夾請整體保存，還原舊備份後不可將曾用過的期間當作新資料。

[方法與限制](docs/VALIDATION_SPEC.md) · [兩個候選的結果](docs/VERIFICATION_M07.md)

## 研究中心
更新前先停機備份 local/，依下方安裝依賴。從市場中心準備完整每日行情，選「研究中心 → 新增研究」，依序選擇市場與策略、參數與成本、排序與資源。按「加入研究佇列」，點試驗編號核對向量初篩及事件複驗。可暫停、續算、取消及下載 JSON 或 CSV。保留期不參與排名。

[操作與評分](docs/RESEARCH_SPEC.md) · [M06 真實行情驗收](docs/VERIFICATION_M06.md)

## 價格行為
在技術圖表開啟「價格行為」，搜尋型態，展開下方證據可回到確認棒。紫色擬合線僅供事後回顧。在策略工坊按「價格行為」分類使用八個範本，或在進階組合選 PA。更新前請備份 local/。

[公式與時序](docs/PRICE_ACTION_SPEC.md) · [M05 實測](docs/VERIFICATION_M05.md)

## 策略工坊
從左側選單進入「策略工坊」。手機先展開策略庫。選範本、商品與日期，展開進出場調整參數，再按「一鍵回測」。進階組合可新增多週期條件群組。每個方案按「加入比較」，再按「執行比較」。點選名稱查看 K 線與訊號原因。

[規則與 JSON](docs/STRATEGY_SPEC.md) · [M04 驗收](docs/VERIFICATION_M04.md)

## 回測中心
先備份 local/，按下方安裝啟動。已備妥資料可直接開啟「回測中心」，選商品、週期、UTC 日期及策略。確認資金和「成交模型與成本」，按「執行回測」。首次請先從市場中心下載。

正式模擬選事件式，向量化用於初篩。B、S 標出實際模擬成交所在根，圖下可切換成交、訂單、完整交易及資金帳本。可取消執行中任務、下載 CSV 與 report.json，或由歷史回測按原版本重跑。保留 local/ 全部內容。範本僅供驗證，歷史績效不保證未來收益。

[撮合與績效公式](docs/BACKTEST.md) · [M03 實測](docs/VERIFICATION_M03.md)

## 技術圖表
已有資料可從側欄「技術圖表」進入，或從市場資料目錄點「開啟技術圖表」。首次使用請先依下節下載。選商品、來源與週期，滾輪或雙指縮放，拖曳平移，游標或長按讀值。「載入更早資料」向前翻頁。時區只改顯示。
「新增指標」搜尋名稱，設定參數、顏色及時間框架。相關與 Beta 請選同來源基準商品。按「儲存配置」保留本瀏覽器同一來源的設定。移動視窗及縮放不會儲存。每份配置最多 16 項。
[指標公式](docs/INDICATORS.md) · [M02 驗收](docs/VERIFICATION_M02.md)

## 從市場中心開始
1. 首次升級先停止舊工作站，備份 local/。依下方方式安裝與啟動。
2. 點「現貨歷史資料」→「同步商品」，搜尋交易對，點商品後可加入自選。無法同步時也可直接輸入代號。商品狀態由交易所清單決定。
3. 選 1m、5m、15m、1h、4h 或 1d，填入 UTC 起迄日期（含首尾），按「下載 / 增量更新」。例如 BTCUSDT，2024-01-01 到 2024-01-02，1m 應有 2,880 筆。再次提交相同區間會跳過完整日期。需要檢查來源修訂時勾選重新下載。下載中可取消並按商品續傳。
4. 在資料目錄選擇序列，查看覆蓋、缺漏、資料版本、來源和校驗值。預覽前 10 筆，可選完整聚合或匯出 CSV。單次匯出至多 10 萬列，聚合最多讀取 20 萬列，超過請分段查詢。
5. 匯入只接受有權的同一交易對、同一週期現貨 CSV（含 UTF-8 標頭）或 Parquet。填來源、授權依據、時間及 OHLCV 六個原始欄名。時間採 Unix 秒、毫秒、微秒或具時區 ISO 時間。單檔最多 8 MiB、10 萬列。使用不同來源代號隔離各資料庫。

原始行情僅保存在使用者本機。下載程式碼不會附帶行情。[來源與限制](docs/DATA_SOURCES.md) · [驗收紀錄](docs/VERIFICATION_M01.md)

## Windows 快速啟動

使用可寫入的個人資料夾，先安裝 Python 3.12 x64（含 py launcher）、Node.js 24 x64（含 npm）與 Windows PowerShell 5.1。確認 py -3.12 -V、node -v 可用。首次安裝需要網路，本機查詢無須網路，商品同步與下載需連線。

1. 雙擊 install.cmd，建立 .venv、依鎖檔安裝並建置。更新版本後重跑。若系統政策拒絕腳本，保留原政策，按下方命令手動執行。
2. 雙擊 start.cmd，保留主控台，瀏覽器會開啟 http://127.0.0.1:8765/ 。若未開啟請手動開啟此網址。切換至專業模式，按「執行儲存檢查」，預期出現「檢查通過」。點市場卡片查看接入狀態。手機從左上角開選單。
3. 雙擊 stop.cmd，或在啟動視窗按 Ctrl+C。若 8765 已占用，先核對原服務，勿強制終止其他程式。

手動執行（Windows PowerShell）

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe station.py start
# 另一視窗，同一目錄
.\.venv\Scripts\python.exe station.py stop
```

Linux 可改用 python3.12 建立 venv，執行 source .venv/bin/activate，以上命令改用 python 與 npm。
資料預設在 local/。使用環境變數 QUANTLAB_HOME 時，啟停請使用相同絕對路徑，放在 Git 目錄外。.env.example 僅供參考，不自動載入。

[iPhone 安全連線](docs/SECURITY.md) · [測試](docs/TESTING.md) · [驗收](docs/VERIFICATION_M02.md) · [交接](HANDOFF.md) · [總企劃](PLAN.md)
