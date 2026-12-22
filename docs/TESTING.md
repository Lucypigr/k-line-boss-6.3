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
