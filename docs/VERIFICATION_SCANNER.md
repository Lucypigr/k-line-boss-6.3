# Scanner 1 驗收 · 2026-12-23（台灣）

基準 trading/spot f82dbfa。來源版本以 scan/market 的 commit、對應 GitHub Actions M09.1 與 Build QuantLab Pages、正式站 release.json 三方核對。研究平台維持 0.9.1。未動帳戶或重新執行正式保留驗證。

## 隔離測試

Python 3.12、Node 24。ruff、前端 lint、npm test、npm run build、python -m pytest -q、npm run e2e。pytest 288 項含 34 項新案例，Vitest 5 項。Playwright 桌機與手機各 14 案例。以同 SHA 的 CI 結果為最終依據。

- tests/test_scanner.py 逐一對照既有 27 範本、交叉、連續條件、多週期截斷、配對時間、缺漏、暖機、錯誤、股票收盤及 API。scripts.verify_validation 1 2 唯讀輸出與基準逐位元組相符。
- tests/scanner.spec.ts 用隔離行情測試自訂 EMA 7、觸控、星號、保存、圖表、回測、快取與重跑不重複提醒、429 退避取消。未刻意對交易所觸發限流。
- Pages 建置檢查 27 策略、37 項中繼資料（35 指標、價格行為、市場狀態）、公開程式清單、歷史入口與禁止檔案。發布時不包含任何個人行情、帳本或報表。

## 公開與既有授權資料實測

2026-12-23 UTC。Chromium 390×844 觸控模擬及 1440×960 桌機，網路與 CDN 載入時間隨環境變動。

- Binance Public Data API 實際瀏覽器可跨站取得時間、24h MINI 和 K 線。當次 USDT 範圍 739 個交易對，首輪前 12 檔 1h 約 19.1 秒，快取重掃約 2.6 秒。廣域掃描 3/739 時取消，未據此推定完整市場吞吐量。
- 14:22 UTC 掃描 BTCUSDT、ETHUSDT。4h 收盤 12:00 配合已完成日線，兩者持續符合日線與四小時範本。ETHUSDT MACD 交叉於 08:00 符合，12:00 已失效。另測突破、編輯 EMA 與一鍵事件回測。BTCUSDT 4h 300 根、EMA 7 個案完成 4 筆交易。隔離 FastAPI 讀入 300 根 ETHUSDT 1h，EMA 1518.7520329，RSI 48.315069。
- 台美股於瀏覽器本地匯入既有 2025 年 2330、6488 各 243 根及 IBM 250 根日線，皆判為過期，6488 與 IBM 可回測歷史。沒有驗證新鮮全市場股票行情、完整公司行為或股票即時通知。
- 未驗證 iPhone 實機、鎖屏或關頁背景執行。沒有接入付費服務、通知平台或交易帳戶。資料精度、可用性及限制見 SCANNER.md。
- BTC、ETH 每分鐘實測，前景兩輪 ticker 請求累計 1、2，站內提醒區計數 1、0。模擬 document.hidden 後再等 62 秒，累計仍為 2。此測試未涵蓋 iOS 作業系統。
