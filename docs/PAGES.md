# QuantLab Pages · v0.9.1
2026-12-23 台灣。從 m09.1/workstation 的 3411510 延伸。根頁為無帳號現貨研究站，m03/ 為原工具，m09-1/ 為私有 JSON 閱讀器。手機用直向底部四個入口。

選交易對與已結束的 UTC 日期，先看 K 線或直接選策略。初始 BTCUSDT 1h 2024 年一月。可直接請求 Binance 公開現貨端點，受地區、跨站及服務政策限制。亦可用合法 CSV，標題為 timestamp,open,high,low,close,volume，時間為 UTC 秒或毫秒，需完整連續涵蓋所選日期。每次限 12,000 根。顯示的 SMA 20 僅供看圖。27 個策略沿用工作站的規則及事件式引擎。未執行候選搜尋、樣本外驗證、台美股公司行為、多資產帳本或交易。使用已接觸的研究期間，避免破壞未使用樣本。歷史獲利不保證未來收益。

首次回測以 Worker 從 jsDelivr 載入固定版本 Pyodide 0.27.7、Pandas、NumPy 及 Pydantic，需要網路及 WebAssembly。運算不需將 CSV 或結果送到伺服器。儲存只保留摘要和設定於該裝置 localStorage，與本機 SQLite、舊版紀錄分開。清除網站資料會移除結果。

## 發布及回復
GitHub Actions 的 Build QuantLab Pages 工作以 Node 24、Python 3.12、鎖定相依與 pages/build.py 打包，從 8d59de9 複製公開舊站至 m03/。pages/check.mjs 檢查版本、入口、策略數、非法 CSV 及檔案。下載相同 SHA 的 quantlab-pages artifact，核對 release.json 與檔案後提交至 gh-pages 根目錄。GitHub 內建 pages build and deployment 工作負責正式部署。兩步間保留發布審查，不用長效權杖。核對正式 release.json、手機與桌機操作。回復時以新的 revert 提交還原部署，禁止強推。不公開 local/、真實測試報告、使用者策略或帳戶資料。

## 瀏覽器驗收
用本機既有 BTCUSDT 2024 年 1 月 744 根 1h 行情，Python WebAssembly 完成全部 27 個範本。隔離 Chromium 390×844 觸控和 1440×950 已檢查行情連線、匯入 CSV、圖表、EMA 雙均線、儲存與重載。初始 10,000、95% 倉位，15 筆完整交易，淨報酬 −10.55%，最大回撤 12.21%。測試資料不隨站點發布。未驗證 iPhone 實機。

首次發布候選 fb2026c 的網頁建置及兩種尺寸瀏覽器驗收通過。Windows 工作站回歸兩次在 advanced.spec.ts 達到 30 秒時限，分別停在顯示及 CSV 匯入。改為一次匯入共用一個 DuckDB 寫入連線，不改分區及內容雜湊，保留所有測試時限。新增跨日分區與連線數測試。原 M07 證據 1、2 唯讀比對相符。工作站的驗證簽章包含資料模組，原有未完成的凍結分析仍需使用凍結時的程式版本，勿以新程式繞過簽章。

## Scanner 1 · 2026-12-23 台灣
scan/market 接續 trading/spot f82dbfa。操作與驗收見 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md、ADR 0013。Pages 根頁 #scan 與工作站共用唯讀條件及事件回測。保持前景監控、私有版本與交易隔離。發布時先核對兩平台 CI 和同 SHA 的 quantlab-pages 產物。

## Scanner 2 · 2026-12-23 台灣
基準 273b99c。參閱 docs/SCANNER.md、docs/VERIFICATION_SCANNER.md 及 ADR 0014。跨週期與型態的運算限 packages/scan_rules.py 與掃描入口。先驗兩組範例、保存與重播，再核對同 SHA 的跨平台驗收及公開產物。

## Scanner 3 · 智慧市場雷達 · 2026-12-24 台灣
公開 #scan 支援預警、族群與最近 30 份回測績效。交易管理只揭露能力限制。運算使用本機瀏覽器，非全天排程。

## Lab 1
從 #lab 可直接開啟特殊策略實驗室。新增唯讀 USDT 永續歷史研究，沿用原版發布流程。見 [方法和限制](LAB.md)。
