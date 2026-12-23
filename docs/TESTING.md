# 測試
依 README 安裝並建置。啟用 venv（Windows 可用 cmd 的 .venv\Scripts\activate.bat）。先停止日常工作站，保留 8765、8766 給測試。在專案根目錄依序執行：

```sh
python -m ruff check station.py apps/api packages tests
npm run lint
npm test
npm run build
python -m pytest -q
npx playwright install --with-deps chromium
npm run e2e
```

有相容 Chromium 可指定 CHROMIUM 絕對路徑省略下載。pytest 在暫存目錄驗證狀態、遷移、安全、真實 Parquet 讀寫及啟停。Playwright 以暫存資料根啟動同源服務，檢查八入口、觸控、工作保存、授權失敗與重試。截圖位於 test-results/。不讀私人資料。CI 使用公開倉庫的標準 Linux、Windows runner。手動檢視文字、佇列狀態、畫面溢出及安全連線。

## M01
額外檢查 python -m ruff check scripts。CI 的 test_market.py 使用隔離暫存目錄與明標合成資料，不連 Binance。站台測試在桌面及手機各自指定商品名稱，核對缺口、版本和匯出檔名。

可選的真實資料驗收在已啟用 venv 的根目錄執行 python -m scripts.verify_spot。這會連線官方公開端點，在暫存目錄驗證商品主檔、兩日四組序列、分鐘聚合、雜湊、重複匯入、六週期及閏月。完成後清除暫存資料，不會匯入現有帳戶或本地庫。若環境不允許來源，請停止該部分，不以 fixture 替代結果。

M02 的真實行情期間、重跑指令與計時範圍見 [驗收報告](VERIFICATION_M02.md)。CI 仍使用隔離合成資料，避免依賴外部行情與本機私有目錄。

## M04
依上方完整流程執行。tests/test_strategy.py 驗證規則安全、指標、暖機、風控、版本及 API。tests/workshop.spec.ts 在桌機與觸控模式驗證編輯、版本、JSON 及比較。使用既有真實行情另跑 python -m scripts.verify_backtest 和 python -m scripts.verify_workshop，範圍見 VERIFICATION_M04.md。

## M05
沿用全套測試。tests/test_action.py 與 tests/action.spec.ts 覆蓋辨識、失效、回看、封存與工坊。在停機且已有 M02 原始資料的工作站執行 python -m scripts.verify_action。--scan 只驗逐根與前綴，--bench 只驗 96 組雙引擎。不要在同一 dist 同時建置和執行 E2E。詳見 VERIFICATION_M05.md。

## M06
完整回歸另含 tests/test_research.py 與 tests/research.spec.ts。備份後停機，將 QUANTLAB_HOME 指向測試用本機資料目錄。python -m scripts.extend_research 依 M01 條款下載缺少的 BTCUSDT、ETHUSDT 現貨分區，核對六項 done。沒有進行中的工作時執行 python -m scripts.verify_research，會新增五筆實驗，核對複驗、帳本與快取。重跑會保留每一版。不可與工作站同時使用該目錄。限制見 VERIFICATION_M06.md。

## M07
全套沿用原流程，另含 tests/test_validation.py、tests/validation.spec.ts。每次使用暫存資料庫與合成行情。真實資料僅可讀取既有封存，於原工作站執行 python -m scripts.verify_validation 1 2。請依實際證據 ID 調整。不要重跑保留區間。見 VERIFICATION_M07.md。

## M08
tests/test_equity.py 使用合成資料，tests/equity.spec.ts 驗證桌機與觸控。真實樣本只在明確用於工程驗證的資料庫執行 python -m scripts.verify_markets local。需先開啟工作站完成遷移、備妥四項 2025 日線後關閉工作站。該命令記錄已查看區間，會使股票期間不再是未使用樣本。檢查輸出四個商品各 24 組，保留 M07 已解鎖證據不重跑。詳見 VERIFICATION_M08.md。

## M09
tests/test_advanced.py 與 tests/advanced.spec.ts 使用隔離合成資料，搭配既有測試及三個自動參數化策略案例。另在已登記接觸的工程副本執行 python -m scripts.verify_advanced PATH_TO_COPY，標準輸出為 CSV。需要 2024 BTC、ETH 日線與 2025 M08 四檔日線。此離線工具不更新正式接觸表，禁止對未開啟的保留集使用。來源及統計證據見 VERIFICATION_M09.md。

## M09.1
tests/test_guided.py 驗證全範本的實際建構、隔離與版本。tests/simple.spec.ts 使用隔離行情，驗證短區間錯誤、研究稽核、儲存與重載、回測、模式與讀檔。既有頁面從 /?mode=pro 進入。CI 不下載行情。手動驗收依 VERIFICATION_M09_1.md，請在獨立目錄執行。
